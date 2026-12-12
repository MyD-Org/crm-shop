import { describe, expect, it } from "vitest";
import { REGISTRO, infracciones } from "@/test/registro-usted";
import { armarMailArrepentimientoCliente, armarMailArrepentimientoComercio } from "./arrepentimiento-mail";

const cliente = armarMailArrepentimientoCliente({
  registro: "usted",
  codigo: "ARR-000042",
  nombre: "Ana Pérez",
  pedido: "PED-00001000",
  motivo: "No era lo que esperaba",
  comercio: "Tienda Ejemplo",
  logoUrl: null,
});

const comercio = armarMailArrepentimientoComercio({
  codigo: "ARR-000042",
  nombre: "Ana Pérez",
  email: "ana@cliente.example",
  telefono: "3757 400000",
  pedido: "PED-00001000",
  motivo: "No era lo que esperaba",
  fecha: new Date("2026-09-25T15:30:00Z"),
});

describe("mail al cliente", () => {
  it("asunto con el código; el código, los datos y los próximos pasos en html y texto", () => {
    expect(cliente.subject).toBe("Tienda Ejemplo — Recibimos su solicitud de arrepentimiento ARR-000042");
    for (const parte of [cliente.html, cliente.text]) {
      expect(parte).toContain("ARR-000042");
      expect(parte).toContain("PED-00001000");
      expect(parte).toContain("No era lo que esperaba");
      expect(parte).toContain("se comunicará con usted");
    }
    expect(cliente.html).toContain("Tienda Ejemplo");
  });

  it("sin pedido ni motivo no muestra etiquetas vacías", () => {
    const m = armarMailArrepentimientoCliente({ registro: "usted", codigo: "ARR-000001", nombre: "Ana" });
    expect(m.text).not.toContain("Pedido:");
    expect(m.text).not.toContain("Motivo:");
    expect(m.html).not.toContain("Pedido");
  });
});

describe("aviso al comercio", () => {
  it("asunto con el código y todos los datos de contacto", () => {
    expect(comercio.subject).toBe("Nueva solicitud de arrepentimiento ARR-000042");
    for (const parte of [comercio.html, comercio.text]) {
      for (const dato of ["ARR-000042", "Ana Pérez", "ana@cliente.example", "3757 400000", "PED-00001000", "No era lo que esperaba"]) {
        expect(parte).toContain(dato);
      }
    }
    // Hora argentina, no la del servidor (UTC).
    expect(comercio.text).toContain("25/09/2026");
    expect(comercio.text).toContain("12:30");
  });
});

describe("ambos mails", () => {
  it("escapan el HTML que tipea la persona", () => {
    const motivo = '<script>alert("x")</script>';
    const c = armarMailArrepentimientoCliente({ registro: "usted", codigo: "ARR-000001", nombre: "<b>Ana</b>", motivo });
    const k = armarMailArrepentimientoComercio({
      codigo: "ARR-000001",
      nombre: "<b>Ana</b>",
      email: "ana@cliente.example",
      telefono: "1",
      motivo,
      fecha: new Date(),
    });
    for (const html of [c.html, k.html]) {
      expect(html).not.toContain("<script>");
      expect(html).not.toContain("<b>Ana</b>");
      expect(html).toContain("&lt;script&gt;");
    }
  });

  it("en usted: sin voseo ni tuteo", () => {
    for (const parte of [cliente.subject, cliente.html, cliente.text, comercio.subject, comercio.html, comercio.text]) {
      expect(infracciones(parte, REGISTRO)).toEqual([]);
    }
  });

  it("pie común: comercio y aviso de mensaje automático; con sitio, además el link", () => {
    for (const m of [cliente, comercio]) {
      expect(m.html).toContain("Este es un mensaje automático.");
      expect(m.text).toContain("Este es un mensaje automático.");
    }

    const conSitio = armarMailArrepentimientoCliente({
      registro: "usted",
      codigo: "ARR-000042",
      nombre: "Ana Pérez",
      comercio: "Tienda Ejemplo",
      sitioUrl: "https://tienda.cliente.example",
    });
    expect(conSitio.html).toContain('href="https://tienda.cliente.example"');
    expect(conSitio.text).toContain("Tienda Ejemplo · https://tienda.cliente.example");
  });

  it("documento HTML completo (layout común)", () => {
    for (const m of [cliente, comercio]) {
      expect(m.html).toContain("<!DOCTYPE html>");
      expect(m.html).toContain('<meta charset="utf-8">');
      expect(m.html).toContain('<meta name="color-scheme" content="light">');
    }
  });
});

describe("copia al cliente en una tienda que trata de vos", () => {
  const vos = armarMailArrepentimientoCliente({
    registro: "vos",
    codigo: "ARR-000042",
    nombre: "Ana Pérez",
    comercio: "Tienda Ejemplo",
    logoUrl: null,
  });

  it("asunto, título, bajada y pie en vos", () => {
    expect(vos.subject).toBe("Tienda Ejemplo — Recibimos tu solicitud de arrepentimiento ARR-000042");
    expect(vos.html).toContain("Recibimos tu solicitud");
    expect(vos.text).toContain("Registramos tu solicitud de revocación de compra con el código ARR-000042. Guardalo para cualquier consulta.");
    expect(vos.text).toContain("El comercio te va a contactar para coordinar la devolución del producto.");
    expect(`${vos.subject}${vos.html}${vos.text}`).not.toMatch(/\b(su|usted)\b|Guárdelo|responda/i);
  });

  it("el aviso al comercio no cambia: es interno, en usted", () => {
    expect(comercio.subject).not.toMatch(/\btu\b/i);
  });
});
