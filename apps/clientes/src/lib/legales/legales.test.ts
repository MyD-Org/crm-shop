import { describe, expect, it } from "vitest";
import { reglaLegada } from "../envio-gratis";
import type { DatosLegales } from "@/data/home-defaults";
import { CONFIG_ENVIO_DEFAULT, type ConfigEnvio } from "@/lib/envio";
import { URL_DEFENSA_CONSUMIDOR, identificacionComercio, type Bloque } from "./comun";
import { bloquesTerminos } from "./terminos";
import { bloquesPrivacidad } from "./privacidad";
import { bloquesEnviosYPagos } from "./envios-y-pagos";
import type { MedioPago } from "../medios-pago";
import { columnasFooter, linksContacto } from "./footer";
import { DEFAULTS_FOOTER } from "@/data/footer";
import { bloquesArrepentimiento } from "./arrepentimiento";
import { metodoDePrueba } from "@/test/envio-metodo";

/** Todo el texto visible de una lista de bloques, en un solo string. */
function texto(bloques: Bloque[]): string {
  return bloques
    .flatMap((b) => [b.titulo, ...b.parrafos, ...(b.enlaces ?? []).map((e) => `${e.label} ${e.href}`)])
    .join("\n");
}

const medio = (slug: string, nombre: string, extra: Partial<MedioPago> = {}): MedioPago => ({
  slug,
  nombre,
  instrucciones: "",
  activo: true,
  aplicaRetiro: true,
  aplicaEnvio: true,
  cobroOnline: slug === "mercadopago",
  orden: 0,
  idListaPrecios: null,
  destacarEnCatalogo: false,
  mostrarEnFicha: false,
  ...extra,
});

const COMPLETOS: DatosLegales = {
  razonSocial: "Comercio Ejemplo SA",
  cuit: "20-12345678-6",
  domicilio: "Calle Falsa 123, Ciudad Ejemplo",
  email: "legales@cliente.example",
};

describe("identificacionComercio", () => {
  it("solo las líneas con dato", () => {
    expect(identificacionComercio({})).toEqual([]);
    expect(identificacionComercio({ razonSocial: "Comercio Ejemplo SA", email: "legales@cliente.example" })).toEqual([
      "Razón social: Comercio Ejemplo SA",
      "Correo electrónico: legales@cliente.example",
    ]);
    expect(identificacionComercio(COMPLETOS)).toHaveLength(4);
  });
});

describe("términos y condiciones", () => {
  it("sin datos legales: sin etiquetas ni placeholders, con el resto del texto", () => {
    const t = texto(bloquesTerminos({}, { cuotas: false }));
    for (const prohibido of ["CUIT", "Razón social", "Domicilio", "[completar]", "@"]) {
      expect(t).not.toContain(prohibido);
    }
    expect(t).toContain("pesos argentinos");
  });

  it("con datos: identifica al comercio", () => {
    const t = texto(bloquesTerminos(COMPLETOS, { cuotas: false }));
    expect(t).toContain("Razón social: Comercio Ejemplo SA");
    expect(t).toContain("CUIT: 20-12345678-6");
  });

  it("plazos exactos: 6 meses de garantía y 10 días corridos de revocación, ningún otro", () => {
    const t = texto(bloquesTerminos(COMPLETOS, { cuotas: true }));
    expect(t).toMatch(/garantía[^\n]*6 meses/i);
    expect(t).toMatch(/10 días corridos/);
    expect(t).toContain("art. 11 de la Ley 24.240");
    expect(t).not.toMatch(/\b(?!6\b)\d+ meses/);
    expect(t).not.toMatch(/\b(?!10\b)\d+ días/);
    expect(t).not.toMatch(/30 días|12 meses/);
  });

  it("revocación sin costo, excepciones del art. 1116 y solo consumidor final", () => {
    const t = texto(bloquesTerminos({}, { cuotas: false }));
    expect(t).toContain("1115");
    expect(t).toMatch(/gastos de devolución son a cargo del comercio/);
    expect(t).toContain("1116");
    expect(t).toContain("consumidor final");
    expect(t).toContain("/arrepentimiento");
  });

  it("el Botón de arrepentimiento es un enlace interno, no la ruta como texto", () => {
    const bloques = bloquesTerminos({}, { cuotas: false });
    const enlaces = bloques.flatMap((b) => b.enlaces ?? []);
    expect(enlaces).toContainEqual({ label: "Botón de arrepentimiento", href: "/arrepentimiento" });
    expect(bloques.flatMap((b) => b.parrafos).join("\n")).not.toContain("/arrepentimiento");
  });

  it("aviso de cuotas solo con el flag; link a Defensa del Consumidor", () => {
    expect(texto(bloquesTerminos({}, { cuotas: false }))).not.toContain("cuotas sin interés");
    expect(texto(bloquesTerminos({}, { cuotas: true }))).toContain("cuotas sin interés");
    const enlaces = bloquesTerminos({}, { cuotas: false }).flatMap((b) => b.enlaces ?? []);
    expect(enlaces).toContainEqual(expect.objectContaining({ href: URL_DEFENSA_CONSUMIDOR, external: true }));
  });
});

describe("política de privacidad", () => {
  it("datos parciales: razón social y email sí, CUIT y domicilio no", () => {
    const t = texto(bloquesPrivacidad({ razonSocial: "Comercio Ejemplo SA", email: "legales@cliente.example" }));
    expect(t).toContain("Comercio Ejemplo SA");
    expect(t).toContain("legales@cliente.example");
    expect(t).not.toContain("CUIT");
    expect(t).not.toContain("Domicilio");
  });

  it("sin email legal: derechos sin email concreto ni placeholder; menciona la AAIP y la Ley 25.326", () => {
    const t = texto(bloquesPrivacidad({}));
    expect(t).not.toContain("@");
    expect(t).not.toContain("[completar]");
    expect(t).toMatch(/rectificación/);
    expect(t).toContain("Agencia de Acceso a la Información Pública");
    expect(t).toContain("25.326");
    expect(t).toMatch(/arrepentimiento/);
    expect(t).not.toMatch(/inscripci[oó]n n/i);
  });

  it("declara la ubicación: permiso del navegador, Georef sin guardar coordenadas y la cookie shop_ubicacion", () => {
    const bloques = bloquesPrivacidad({});
    const ubicacion = bloques.find((b) => b.titulo === "Ubicación");
    expect(ubicacion).toBeDefined();
    const t = texto([ubicacion!]);
    expect(t).toMatch(/permiso/);
    expect(t).toContain("Georef");
    expect(t).toMatch(/No guardamos sus coordenadas/);
    expect(t).toContain("shop_ubicacion");
    expect(t).toMatch(/un año/);
    expect(t).not.toMatch(/\btu\b|\bvos\b/i);
  });

  it("la cookie de ubicación declara el código postal y la dirección o local elegidos, sin coordenadas", () => {
    const ubicacion = bloquesPrivacidad({}).find((b) => b.titulo === "Ubicación");
    const t = texto([ubicacion!]);
    // Regresión: el texto no puede volver a negar el código postal.
    expect(t).not.toMatch(/sin (coordenadas ni )?código postal/i);
    expect(t).not.toMatch(/ni código postal/i);
    expect(t).toMatch(/código postal/i);
    expect(t).toMatch(/dirección guardada/);
    expect(t).toMatch(/local de retiro/);
    expect(t).toMatch(/identificadores/);
    expect(t).toMatch(/nunca coordenadas/);
    expect(t).not.toMatch(/\btu\b|\bvos\b/i);
  });

  it("indica cómo quitar la elección con el rótulo actual del header («Enviar a»)", () => {
    const t = texto([bloquesPrivacidad({}).find((b) => b.titulo === "Ubicación")!]);
    expect(t).not.toContain("Cambiar ubicación");
    expect(t).toContain("«Enviar a»");
    expect(t).toContain("«Quitar ubicación»");
  });

  it("informa las cookies y herramientas de análisis que carga el flag `tracking`", () => {
    const bloques = bloquesPrivacidad({});
    const cookies = bloques.find((b) => b.titulo === "Cookies y herramientas de análisis");
    expect(cookies).toBeDefined();
    const t = texto(bloques);
    for (const proveedor of ["Vercel", "Google Analytics", "Meta", "PostHog"]) expect(t).toContain(proveedor);
    expect(t).toMatch(/fuera de la República Argentina/);
  });
});

const ENVIO_INACTIVO: ConfigEnvio = { domicilioActivo: false, gratisReglas: [] };
const ENVIO_GRATIS: ConfigEnvio = {
  domicilioActivo: true,
  gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["misiones"], minimo: 100_000 }),
};

describe("envíos y pagos", () => {
  it("envío inactivo: solo retiro, sin regla de envío", () => {
    const t = texto(bloquesEnviosYPagos({ envio: ENVIO_INACTIVO, medios: [], cuotas: false }));
    expect(t).toContain("«Retiro en local»");
    expect(t).toContain("no está disponible");
    expect(t).not.toContain("Envío a coordinar");
  });

  it("gratis apagado: envío a domicilio con costo a coordinar", () => {
    const t = texto(bloquesEnviosYPagos({ envio: CONFIG_ENVIO_DEFAULT, medios: [], cuotas: false }));
    expect(t).toContain("El envío a domicilio tiene costo a coordinar.");
  });

  it("envío gratis configurado: provincia y mínimo formateado desde la config", () => {
    const t = texto(bloquesEnviosYPagos({ envio: ENVIO_GRATIS, medios: [], cuotas: false }));
    expect(t).toContain("Misiones");
    expect(t).toContain("100.000");
  });

  it("cambia el mínimo, cambia la página (sin tocar código)", () => {
    const cfg: ConfigEnvio = { ...ENVIO_GRATIS, gratisReglas: [{ ...ENVIO_GRATIS.gratisReglas[0], minimo: 150_000 }] };
    const t = texto(bloquesEnviosYPagos({ envio: cfg, medios: [], cuotas: false }));
    expect(t).toContain("150.000");
    expect(t).not.toContain("100.000");
  });

  it("sin medios aplicables se coordina con un asesor; con medios los lista; cuotas informa las cuotas sin interés", () => {
    expect(texto(bloquesEnviosYPagos({ envio: ENVIO_INACTIVO, medios: [], cuotas: false }))).toContain("A coordinar con un asesor");
    const medios = [medio("transferencia", "Transferencia bancaria"), medio("mercadopago", "Mercado Pago")];
    const prendido = texto(bloquesEnviosYPagos({ envio: ENVIO_GRATIS, medios, cuotas: true }));
    expect(prendido).toContain("Transferencia bancaria");
    expect(prendido).toContain("Mercado Pago");
    expect(prendido).toContain("cuotas sin interés");
    expect(texto(bloquesEnviosYPagos({ envio: ENVIO_GRATIS, medios, cuotas: false }))).not.toContain("cuotas sin interés");
  });

  it("envío por zona: describe cada método activo con sus tarifas y deja el resto a coordinar", () => {
    const cfg: ConfigEnvio = {
      ...CONFIG_ENVIO_DEFAULT,
      metodos: [
        metodoDePrueba({
          nombre: "Envío rápido",
          sucursalOrigen: "local-a",
          promesa: "Pedidos confirmados antes del mediodía se entregan en el día",
          avisoFeriados: "Sin entregas los feriados.",
        }),
      ],
    };
    const t = texto(bloquesEnviosYPagos({ envio: cfg, medios: [], cuotas: false }));
    expect(t).toContain("Envío rápido");
    expect(t).toContain("Pedidos confirmados antes del mediodía se entregan en el día.");
    expect(t).toContain("Sin entregas los feriados.");
    expect(t).toContain("si alguno hay que traerlo de otra sucursal");
    expect(t).toContain("Otros destinos: El envío a domicilio tiene costo a coordinar.");
    // Inactivo: la página de siempre.
    const apagado = texto(
      bloquesEnviosYPagos({ envio: { ...cfg, metodos: [metodoDePrueba({ activo: false })] }, medios: [], cuotas: false }),
    );
    expect(apagado).toContain("Envío a domicilio: El envío a domicilio tiene costo a coordinar.");
    expect(apagado).not.toContain("Otros destinos");
  });

  it("cada modalidad lista los medios que le aplican", () => {
    const medios = [
      medio("efectivo", "Efectivo en el local", { aplicaEnvio: false }),
      medio("transferencia", "Transferencia bancaria", { aplicaRetiro: false }),
    ];
    const t = texto(bloquesEnviosYPagos({ envio: ENVIO_GRATIS, medios, cuotas: false }));
    expect(t).toContain("Con retiro en local: Efectivo en el local.");
    expect(t).toContain("Con envío a domicilio: Transferencia bancaria.");
  });

  it("una modalidad sin medios dice que el pago se coordina con un asesor", () => {
    const medios = [medio("efectivo", "Efectivo en el local", { aplicaEnvio: false })];
    const t = texto(bloquesEnviosYPagos({ envio: ENVIO_GRATIS, medios, cuotas: false }));
    expect(t).toContain("Con retiro en local: Efectivo en el local.");
    expect(t).toContain("Con envío a domicilio: el pago se coordina con un asesor");
  });

  it("sin Mercado Pago en la lista no menciona las cuotas aunque el flag de cuotas esté prendido", () => {
    const t = texto(bloquesEnviosYPagos({ envio: ENVIO_GRATIS, medios: [medio("transferencia", "Transferencia bancaria")], cuotas: true }));
    expect(t).not.toContain("cuotas sin interés");
  });

  it("no ofrece medios inactivos", () => {
    const medios = [medio("viejo", "Medio viejo", { activo: false }), medio("transferencia", "Transferencia bancaria")];
    const t = texto(bloquesEnviosYPagos({ envio: ENVIO_INACTIVO, medios, cuotas: false }));
    expect(t).not.toContain("Medio viejo");
  });
});

describe("columnas del footer", () => {
  it("Legales en orden, Defensa del Consumidor externo y nada de /carrito", () => {
    const columnas = columnasFooter({ arrepentimiento: false });
    const legales = columnas.find((c) => c.title === "Legales");
    expect(legales?.links.map((l) => l.href)).toEqual([
      "/terminos",
      "/privacidad",
      "/envios-y-pagos",
      URL_DEFENSA_CONSUMIDOR,
    ]);
    const todos = columnas.flatMap((c) => c.links);
    expect(todos.filter((l) => l.external).map((l) => l.label)).toEqual(["Defensa del Consumidor"]);
    expect(todos.some((l) => l.href === "/carrito")).toBe(false);
    expect(todos.filter((l) => l.label === "Envíos y pagos").map((l) => l.href)).toEqual(["/envios-y-pagos"]);
    expect(columnas.find((c) => c.title === "Contacto")?.links.map((l) => l.label)).toEqual(["Ubicación"]);
  });

  it("con arrepentimiento: el botón va antes de Defensa del Consumidor", () => {
    const legales = columnasFooter({ arrepentimiento: true }).find((c) => c.title === "Legales");
    expect(legales?.links.map((l) => l.href)).toEqual([
      "/terminos",
      "/privacidad",
      "/envios-y-pagos",
      "/arrepentimiento",
      URL_DEFENSA_CONSUMIDOR,
    ]);
  });
});

describe("botón de arrepentimiento", () => {
  it("solo el mínimo legal: 10 días corridos, sin costo, art. 1116 y consumidor final", () => {
    const t = texto(bloquesArrepentimiento({}));
    expect(t).toContain("10 días corridos");
    expect(t).toContain("art. 34 de la Ley 24.240");
    expect(t).toContain("1115");
    expect(t).toMatch(/no tiene costo/);
    expect(t).toContain("1116");
    expect(t).toContain("consumidor final");
    expect(t).not.toMatch(/\b(?!10\b)\d+ días/);
    expect(t).not.toMatch(/\d+ meses/);
  });

  it("explica cómo sigue el trámite: código en pantalla, copia por correo y contacto del comercio", () => {
    const t = texto(bloquesArrepentimiento({}));
    expect(t).toContain("código");
    expect(t).toMatch(/copia/);
    expect(t).toMatch(/se comunicará con el cliente/);
  });

  it("identificación del comercio solo con datos", () => {
    expect(texto(bloquesArrepentimiento({}))).not.toMatch(/CUIT|Razón social|Domicilio/);
    const t = texto(bloquesArrepentimiento(COMPLETOS));
    expect(t).toContain("Razón social: Comercio Ejemplo SA");
    expect(t).toContain("legales@cliente.example");
  });
});

describe("columna Contacto editable", () => {
  it("sin datos del editor = los defaults de siempre", () => {
    expect(columnasFooter({ arrepentimiento: true })).toEqual(
      columnasFooter({ arrepentimiento: true, footer: DEFAULTS_FOOTER }),
    );
    // El default no trae número de WhatsApp (repo público): el real se carga
    // en el editor del footer. Sin número, no hay link de WhatsApp.
    expect(linksContacto(DEFAULTS_FOOTER).map((l) => l.href)).toEqual([
      DEFAULTS_FOOTER.locales[0].mapsUrl,
    ]);
  });

  it("dos locales y enlaces extra: externos en otra pestaña, internos por renderLink", () => {
    const links = linksContacto({
      ...DEFAULTS_FOOTER,
      whatsapp: "5491112345678",
      locales: [
        { nombre: "Local centro", direccion: "Calle Falsa 123", mapsUrl: "", horario: "" },
        { nombre: "Local 2", direccion: "Calle Ejemplo 456", mapsUrl: "https://maps.cliente.example/2", horario: "Lun a Vie" },
      ],
      enlaces: [
        { label: "Instagram", href: "https://red.cliente.example/tienda" },
        { label: "Preguntas", href: "/preguntas" },
      ],
    });
    expect(links).toEqual([
      { label: "WhatsApp", href: "https://wa.me/5491112345678" },
      { label: "Local centro: Calle Falsa 123", href: "https://www.google.com/maps/search/?api=1&query=Calle%20Falsa%20123" },
      { label: "Local 2: Calle Ejemplo 456 · Lun a Vie", href: "https://maps.cliente.example/2" },
      { label: "Instagram", href: "https://red.cliente.example/tienda", external: true },
      { label: "Preguntas", href: "/preguntas" },
    ]);
  });

  it("sin WhatsApp, locales ni enlaces: no hay columna Contacto, Legales sigue", () => {
    const columnas = columnasFooter({
      arrepentimiento: false,
      footer: { ...DEFAULTS_FOOTER, whatsapp: "", locales: [], enlaces: [] },
    });
    expect(columnas.map((c) => c.title)).toEqual(["Mi cuenta", "Legales"]);
  });
});

describe("registro de los textos legales", () => {
  // Impersonales, en tercera persona (CLAUDE.md, «Registro por marca»): sirven igual a la tienda
  // de vos y a la de usted sin duplicar párrafos.
  it("sin trato de usted ni de vos: «el cliente», «quien compra»", () => {
    const t = [
      texto(bloquesTerminos(COMPLETOS, { cuotas: true })),
      texto(bloquesPrivacidad(COMPLETOS)),
      texto(bloquesArrepentimiento(COMPLETOS)),
      texto(bloquesEnviosYPagos({ envio: CONFIG_ENVIO_DEFAULT, medios: [], cuotas: true })),
    ].join("\n");
    expect(t).not.toMatch(/\b(?:usted|ustedes|le|tu|tus|vos)\b/i);
    expect(t).not.toMatch(/\b(?:comuníquese|utilice|complete|Ingrese)\b/);
  });
});
