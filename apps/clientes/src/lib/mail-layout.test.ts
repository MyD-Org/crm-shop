import { describe, expect, it } from "vitest";
import { REGISTRO, infracciones } from "@/test/registro-usted";
import { armarMailPedido } from "./pedido-mail";
import { COLORES_MAIL_DEFAULT, coloresMailDeTema, FUENTE_MAIL, pieTexto, tarjetaMail, urlSitioMail } from "./mail-layout";

describe("tarjetaMail", () => {
  const base = {
    preheader: "Preheader de prueba",
    nombreComercio: "Tienda Ejemplo",
    cuerpoHtml: `<tr><td>Cuerpo</td></tr>`,
  };

  it("documento completo: charset, color-scheme, viewport y <title>", () => {
    const html = tarjetaMail(base);
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('<meta name="color-scheme" content="light">');
    expect(html).toContain('<meta name="supported-color-schemes" content="light">');
    expect(html).toContain('<meta name="viewport"');
    expect(html).toContain("<title>Tienda Ejemplo</title>");
  });

  it("preheader oculto y escapado", () => {
    const html = tarjetaMail({ ...base, preheader: '<script>alert("x")</script>' });
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });

  it("sin logo: nombre del comercio en texto; con logo: <img> con alt y ancho fluido", () => {
    const sinLogo = tarjetaMail(base);
    expect(sinLogo).not.toContain("<img");
    expect(sinLogo).toContain("Tienda Ejemplo");

    const conLogo = tarjetaMail({ ...base, logoUrl: "https://tienda.cliente.example/logo.png" });
    expect(conLogo).toContain('<img src="https://tienda.cliente.example/logo.png"');
    expect(conLogo).toContain('alt="Tienda Ejemplo"');
  });

  it("cuerpoHtml se inserta tal cual, sin volver a escaparlo", () => {
    const html = tarjetaMail({ ...base, cuerpoHtml: `<tr><td>${"<b>ya escapado</b>"}</td></tr>` });
    expect(html).toContain("<b>ya escapado</b>");
  });

  it("pie común: comercio, link al sitio si está, y el aviso de mensaje automático", () => {
    const conSitio = tarjetaMail({ ...base, sitioUrl: "https://tienda.cliente.example" });
    expect(conSitio).toContain('href="https://tienda.cliente.example"');
    expect(conSitio).toContain("tienda.cliente.example");
    expect(conSitio).toContain("Tienda Ejemplo");
    expect(conSitio).toContain("Este es un mensaje automático.");

    const sinSitio = tarjetaMail(base);
    expect(sinSitio).not.toContain("<a href");
    expect(sinSitio).toContain("Este es un mensaje automático.");
  });

  it("líneas propias del pie, escapadas y antes del pie común", () => {
    const html = tarjetaMail({ ...base, pie: ["<b>Aviso propio</b>"] });
    expect(html).toContain("&lt;b&gt;Aviso propio&lt;/b&gt;");
    expect(html.indexOf("Aviso propio")).toBeLessThan(html.indexOf("Este es un mensaje automático."));
  });

  it("usa FUENTE_MAIL y respeta un color de franja/fondo propio", () => {
    const html = tarjetaMail({ ...base, colorFranja: "#123456", colorFondo: "#eef1f5" });
    expect(html).toContain("#123456");
    expect(html).toContain("#eef1f5");
    expect(FUENTE_MAIL).toContain("system-ui");
  });

  it("en usted: sin voseo ni tuteo en ninguna parte fija del layout", () => {
    const html = tarjetaMail({ ...base, pie: ["Aviso propio"], sitioUrl: "https://tienda.cliente.example" });
    expect(infracciones(html, REGISTRO)).toEqual([]);
  });
});

describe("pieTexto", () => {
  it("comercio + link al sitio si está, y el aviso de mensaje automático", () => {
    expect(pieTexto("Tienda Ejemplo", "https://tienda.cliente.example")).toEqual([
      "Tienda Ejemplo · https://tienda.cliente.example",
      "Este es un mensaje automático.",
    ]);
    expect(pieTexto("Tienda Ejemplo", null)).toEqual(["Tienda Ejemplo", "Este es un mensaje automático."]);
  });

  it("antepone las líneas propias del mail", () => {
    expect(pieTexto("Tienda Ejemplo", null, ["Aviso propio"])).toEqual([
      "Aviso propio",
      "Tienda Ejemplo",
      "Este es un mensaje automático.",
    ]);
  });
});

describe("urlSitioMail", () => {
  it("arma la URL absoluta a la raíz, sin barra final, o null sin sitio o con uno inválido", () => {
    expect(urlSitioMail("https://tienda.cliente.example")).toBe("https://tienda.cliente.example");
    expect(urlSitioMail("https://tienda.cliente.example/")).toBe("https://tienda.cliente.example");
    expect(urlSitioMail("")).toBeNull();
    expect(urlSitioMail("no es una url")).toBeNull();
  });
});

describe("logo y colores de marca en el mail", () => {
  const base = { preheader: "p", nombreComercio: "Tienda B", cuerpoHtml: "" };

  it("el logo de Central conserva su tamaño fijo; otro logo va con alto fijo y ancho proporcional", () => {
    const central = tarjetaMail({ ...base, logoUrl: "https://cliente.example/images/central-led/logo-mail.png" });
    expect(central).toContain('width="194" height="36"');
    const otro = tarjetaMail({ ...base, logoUrl: "https://media.example/marca/b/logo-mail.png" });
    expect(otro).not.toContain('width="194"');
    expect(otro).toContain("height:36px;width:auto");
  });

  it("sin paleta propia, los colores de siempre; con paleta, los suyos", () => {
    expect(coloresMailDeTema(null)).toBe(COLORES_MAIL_DEFAULT);
    const c = coloresMailDeTema({ primary: "#0f1e2e", onPrimary: "#ffffff", bg: "#eceff0", text: "#0f1e2e" });
    expect(c).toMatchObject({ marca: "#0f1e2e", sobreMarca: "#ffffff", cajaFondo: "#eceff0", cajaTexto: "#0f1e2e" });
    expect(c.cajaBorde).toMatch(/^#[0-9a-f]{6}$/);
    expect(coloresMailDeTema({ primary: "red", onPrimary: "#ffffff", bg: "#eceff0", text: "#0f1e2e" })).toBe(COLORES_MAIL_DEFAULT);
  });

  it("un mail de pedido con colores propios no lleva el azul de Central", () => {
    const datos = { aviso: "recibido" as const, registro: "usted" as const, numero: "PED-00000001", contactoNombre: "Ana", comercio: "Tienda B", pedidosUrl: "https://tienda-b.example/cuenta/pedidos" };
    expect(armarMailPedido(datos).html).toContain("#1e5aa8");
    const propio = armarMailPedido({ ...datos, colores: coloresMailDeTema({ primary: "#0f1e2e", onPrimary: "#ffffff", bg: "#eceff0", text: "#0f1e2e" }) }).html;
    expect(propio).not.toContain("#1e5aa8");
    expect(propio).toContain("border-top:3px solid #0f1e2e");
    expect(propio).toContain("background:#0f1e2e;color:#ffffff");
  });
});

describe("franja de los mails", () => {
  it("colorMail cambia sólo la franja: botones y nombre siguen en el color de marca", () => {
    const tema = { primary: "#0f1e2e", onPrimary: "#ffffff", bg: "#eceff0", text: "#0f1e2e" };
    const c = coloresMailDeTema(tema, "#ffb547");
    expect(c).toMatchObject({ franja: "#ffb547", marca: "#0f1e2e" });
    expect(coloresMailDeTema(tema, "amarillo").franja).toBe("#0f1e2e");
    const html = tarjetaMail({ preheader: "p", nombreComercio: "Tienda B", cuerpoHtml: "", colores: c });
    expect(html).toContain("border-top:3px solid #ffb547");
    expect(html).toContain("text-transform:uppercase;color:#0f1e2e");
  });
});

