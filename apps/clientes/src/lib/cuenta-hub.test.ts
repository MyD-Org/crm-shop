import { describe, expect, it } from "vitest";
import { DEFAULTS_FOOTER, type DatosFooter } from "@/data/footer";
import { ayudaYContacto, misCosas } from "./cuenta-hub";
import { CAPACIDADES_DESPLIEGUE } from "./mi-cuenta-nav";

const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("misCosas", () => {
  it("con Clerk y de contado: pedidos, favoritos, direcciones y datos", () => {
    const r = misCosas({ clerk: true, vinculado: false, esCuentaCorriente: false }, CAPACIDADES_DESPLIEGUE);
    expect(ids(r)).toEqual(["pedidos", "favoritos", "direcciones", "datos"]);
    expect(r[0]).toEqual({ id: "pedidos", label: "Mis pedidos", href: "/mi-cuenta/pedidos", externo: false });
  });

  it("cuenta corriente suma Facturas", () => {
    const r = misCosas({ clerk: true, vinculado: true, esCuentaCorriente: true }, CAPACIDADES_DESPLIEGUE);
    expect(ids(r)).toEqual(["pedidos", "favoritos", "facturas", "direcciones", "datos"]);
  });

  it("sólo la cookie del CRM: sin favoritos ni datos (son de Clerk)", () => {
    const r = misCosas({ clerk: false, vinculado: true, esCuentaCorriente: true }, CAPACIDADES_DESPLIEGUE);
    expect(ids(r)).toEqual(["pedidos", "facturas", "direcciones"]);
  });

  it("sin envío a domicilio no ofrece Direcciones; sin favoritos desplegados, tampoco Favoritos", () => {
    const r = misCosas(
      { clerk: true, vinculado: false, esCuentaCorriente: false },
      { ...CAPACIDADES_DESPLIEGUE, direcciones: false, favoritos: false },
    );
    expect(ids(r)).toEqual(["pedidos", "datos"]);
  });
});

describe("ayudaYContacto", () => {
  const footer: DatosFooter = {
    ...DEFAULTS_FOOTER,
    whatsapp: "5490000000000",
    locales: [{ nombre: "Local centro", direccion: "Calle Falsa 123", mapsUrl: "", horario: "" }],
    enlaces: [{ label: "Preguntas frecuentes", href: "/ayuda" }],
    redes: [
      { nombre: "Centro", usuario: "tienda.example" },
      { nombre: "", usuario: "otra_cuenta" },
    ],
  };

  it("contacto, redes, páginas y legales, con Envíos y pagos antes que el resto de Legales", () => {
    const r = ayudaYContacto({ footer, paginas: [{ label: "Garantía", href: "/garantia" }] });
    expect(r.map((e) => e.label)).toEqual([
      "WhatsApp",
      expect.stringContaining("Calle Falsa 123"),
      "Preguntas frecuentes",
      "Instagram @tienda.example",
      "Instagram @otra_cuenta",
      "Garantía",
      "Envíos y pagos",
      "Términos y condiciones",
      "Política de privacidad",
      "Botón de arrepentimiento",
      "Defensa del Consumidor",
    ]);
  });

  it("marca como externos los enlaces de afuera", () => {
    const r = ayudaYContacto({ footer });
    const externos = r.filter((e) => e.externo).map((e) => e.label);
    expect(externos).toContain("WhatsApp");
    expect(externos).toContain("Instagram @tienda.example");
    expect(externos).toContain("Defensa del Consumidor");
    expect(externos).not.toContain("Envíos y pagos");
    expect(externos).not.toContain("Preguntas frecuentes");
  });

  it("los ids no se repiten (sirven de key)", () => {
    const r = ayudaYContacto({ footer, paginas: [{ label: "Garantía", href: "/garantia" }] });
    expect(new Set(ids(r)).size).toBe(r.length);
  });

  it("sin WhatsApp, locales ni redes quedan sólo los legales", () => {
    const vacio: DatosFooter = { ...footer, whatsapp: "", locales: [], enlaces: [], redes: [] };
    expect(ayudaYContacto({ footer: vacio }).map((e) => e.href)).toEqual([
      "/envios-y-pagos",
      "/terminos",
      "/privacidad",
      "/arrepentimiento",
      expect.stringMatching(/^https:\/\//),
    ]);
  });
});
