import { describe, expect, it } from "vitest";
import { REGISTRO, infracciones } from "@/test/registro-usted";
import { armarMailCodigoVinculacion, urlLogoMarca } from "./vinculacion-mail";
import { MARCA_POR_DEFECTO, resolverMarca } from "./marca-base";

const mail = armarMailCodigoVinculacion({ registro: "usted", codigo: "123456", vigenciaMin: 10, tienda: "Tienda Ejemplo" });

describe("armarMailCodigoVinculacion", () => {
  it("asunto y texto plano llevan el código entero (autocompletado del celular)", () => {
    expect(mail.subject).toBe("123456 es su código para vincular su cuenta");
    expect(mail.text).toContain("es 123456.");
    expect(mail.text).toContain("Vence en 10 minutos.");
  });

  it("el HTML muestra el código agrupado y el preheader con el vencimiento", () => {
    expect(mail.html).toContain("123 456");
    expect(mail.html).toContain("Su código es 123456. Vence en 10 minutos.");
    expect(mail.html).toContain("Tienda Ejemplo");
  });

  it("tienda que trata de vos (Luz Atlántica): asunto, cuerpo y texto en vos", () => {
    const vos = armarMailCodigoVinculacion({ registro: "vos", codigo: "123456", vigenciaMin: 10, tienda: "Tienda Ejemplo" });
    expect(vos.subject).toBe("123456 es tu código para vincular tu cuenta");
    expect(vos.html).toContain("Vinculá tu cuenta");
    expect(vos.html).toContain("Tu código es 123456. Vence en 10 minutos.");
    expect(vos.html).toContain("Si no lo pediste, ignorá este mensaje");
    expect(vos.text).toContain("Tu código para vincular tu cuenta en la tienda de Tienda Ejemplo es 123456.");
    for (const parte of [vos.subject, vos.html, vos.text]) expect(parte).not.toMatch(/\b(su|sus|usted)\b|ignore|pidió/i);
  });

  it("todo en usted: sin voseo ni tuteo", () => {
    for (const parte of [mail.subject, mail.html, mail.text]) {
      expect(parte).not.toMatch(/\b(tu|tus|te|vos)\b|pediste|ignorá|usá|vinculá/i);
      expect(infracciones(parte, REGISTRO)).toEqual([]);
    }
    expect(mail.html).toContain("Vincule su cuenta");
    expect(mail.html).toContain("cuenta de cliente");
  });

  it("documento completo (layout común) y pie con el comercio, el sitio y el aviso de automático", () => {
    expect(mail.html).toContain("<!DOCTYPE html>");
    expect(mail.html).toContain('<meta charset="utf-8">');
    expect(mail.html).toContain("Este es un mensaje automático.");
    expect(mail.text).toContain("Este es un mensaje automático.");

    const conSitio = armarMailCodigoVinculacion({
      registro: "usted",
      codigo: "123456",
      vigenciaMin: 10,
      tienda: "Tienda Ejemplo",
      sitioUrl: "https://tienda.cliente.example",
    });
    expect(conSitio.html).toContain('href="https://tienda.cliente.example"');
    expect(conSitio.text).toContain("Tienda Ejemplo · https://tienda.cliente.example");
  });

  it("escapa el nombre de la tienda", () => {
    const m = armarMailCodigoVinculacion({ registro: "usted", codigo: "123456", vigenciaMin: 10, tienda: "<b>X</b>" });
    expect(m.html).not.toContain("<b>X</b>");
  });

  it("con logo: imagen con el nombre de la tienda como alt; sin logo, el nombre en texto", () => {
    const conLogo = armarMailCodigoVinculacion({
      registro: "usted",
      codigo: "123456",
      vigenciaMin: 10,
      tienda: "Tienda Ejemplo",
      logoUrl: "https://tienda.cliente.example/images/central-led/logo-mail.png",
    });
    expect(conLogo.html).toContain('<img src="https://tienda.cliente.example/images/central-led/logo-mail.png"');
    expect(conLogo.html).toContain('alt="Tienda Ejemplo"');
    expect(mail.html).not.toContain("<img");
  });
});

describe("urlLogoMarca", () => {
  it("Central: el logo de siempre, URL absoluta desde el sitio; null sin sitio o con uno inválido", () => {
    expect(urlLogoMarca(MARCA_POR_DEFECTO, "https://tienda.cliente.example")).toBe(
      "https://tienda.cliente.example/images/central-led/logo-mail.png",
    );
    expect(urlLogoMarca(MARCA_POR_DEFECTO, "")).toBeNull();
    expect(urlLogoMarca(MARCA_POR_DEFECTO, "no es una url")).toBeNull();
  });

  it("otra marca sobre la base de Central (otro nombre): tampoco el logo de Central", () => {
    expect(urlLogoMarca(resolverMarca({ nombre: "Otra Tienda" }), "https://tienda.cliente.example")).toBeNull();
  });

  it("marca propia con logo de mail: ese logo", () => {
    const marca = resolverMarca({ base: "generica", nombre: "T", logoMailUrl: "https://media.example/m/mail.png" }, undefined, [
      "media.example",
    ]);
    expect(urlLogoMarca(marca, "https://tienda.cliente.example")).toBe("https://media.example/m/mail.png");
  });

  it("marca propia sin logo de mail: sin logo, nunca el de Central", () => {
    expect(urlLogoMarca(resolverMarca({ base: "generica", nombre: "T" }), "https://tienda.cliente.example")).toBeNull();
  });

  it("el mail de otra marca lleva su nombre y nada de Central", () => {
    const mail = armarMailCodigoVinculacion({ registro: "usted", codigo: "123456", vigenciaMin: 15, tienda: "Tienda Uno", logoUrl: null });
    expect(mail.html).toContain("Tienda Uno");
    expect(mail.text).toContain("Tienda Uno");
    expect(`${mail.subject}${mail.html}${mail.text}`).not.toMatch(/central/i);
  });
});
