import { describe, expect, it } from "vitest";
import { DEFAULTS_HOME, defaultsHomeGenerica, erroresSeccion, ORDEN_HOME, SECCIONES_HOME } from "@/data/home-defaults";
import { TITULOS_SECCION } from "@/lib/home-editor";
import { EDITORES } from "@/components/home/editores";
import { completarOrden } from "@/lib/orden-secciones";
import { motivoVideoInvalido } from "./validar";

const HOSTS = ["media.example"];
const VIDEO = "https://media.example/home/t/video/0b6e1d6c-6f6a-4a5e-9f43-8a3b2c1d0e9f.mp4";
const SECCIONES = ["ofertaSemana", "reels", "combos", "regalos", "puertas"] as const;

describe("vidriera: registro de las secciones", () => {
  it("están en la home, en el orden, con título y editor", () => {
    for (const s of SECCIONES) {
      expect(SECCIONES_HOME).toContain(s);
      expect(ORDEN_HOME).toContain(s);
      expect(TITULOS_SECCION[s]).toBeTruthy();
      expect(EDITORES[s]).toBeTypeOf("function");
    }
  });

  it("una home con orden guardado antes de la vidriera la recibe detrás de su predecesora", () => {
    const viejo = ["hero", "promociones", "promosPago", "marquee", "busquedaAsistida", "ambientes", "destacados", "tiendaOficial", "bannerDeco", "decoGrid", "servicios", "visitenos", "whatsapp"];
    const orden = completarOrden(viejo, ORDEN_HOME);
    expect(orden.slice(0, 3)).toEqual(["hero", "ofertaSemana", "reels"]);
    expect(orden.indexOf("combos")).toBe(orden.indexOf("busquedaAsistida") + 1);
    expect(orden.indexOf("regalos")).toBe(orden.indexOf("destacados") + 1);
  });

  it("los defaults validan; en una tienda genérica nacen ocultos y sin productos de Central", () => {
    const generica = defaultsHomeGenerica({ nombre: "Tienda" });
    for (const s of SECCIONES) {
      expect(erroresSeccion(s, DEFAULTS_HOME[s], HOSTS)).toEqual([]);
      expect(erroresSeccion(s, generica[s], HOSTS)).toEqual([]);
      expect(generica.visibilidad[s]).toBe("nunca");
    }
    expect(generica.ofertaSemana.variantes).toEqual([]);
    expect(generica.combos.items).toEqual([]);
  });
});

describe("vidriera: validación", () => {
  it("video: sólo mp4/webm subido al bucket de medios", () => {
    expect(motivoVideoInvalido(VIDEO, HOSTS)).toBeNull();
    expect(motivoVideoInvalido("/videos/oferta.mp4", HOSTS)).toBeNull();
    expect(motivoVideoInvalido("https://otro.example/v.mp4", HOSTS)).toBe("host");
    expect(motivoVideoInvalido("https://media.example/v.mov", HOSTS)).toBe("formato");
    expect(motivoVideoInvalido("https://www.youtube.com/watch?v=abc", HOSTS)).toBe("formato");
    expect(motivoVideoInvalido("http://media.example/v.mp4", HOSTS)).toBe("formato");
  });

  it("oferta de la semana: hasta 4 variantes sin repetir, fecha con zona horaria", () => {
    const base = { variantes: [{ sku: "A" }], video: VIDEO, hasta: "2026-12-10T23:59:00-03:00" };
    expect(erroresSeccion("ofertaSemana", base, HOSTS)).toEqual([]);
    expect(erroresSeccion("ofertaSemana", { ...base, variantes: [{ sku: "a" }, { sku: "A" }] }, HOSTS).join()).toMatch(/repetirse/);
    expect(erroresSeccion("ofertaSemana", { ...base, variantes: "ABCDE".split("").map((sku) => ({ sku })) }, HOSTS).join()).toMatch(/hasta 4/);
    expect(erroresSeccion("ofertaSemana", { ...base, hasta: "2026-12-10" }, HOSTS).join()).toMatch(/zona horaria/);
  });

  it("videos: cada uno con su video; el producto es opcional", () => {
    expect(erroresSeccion("reels", { items: [{ video: VIDEO }, { video: VIDEO, sku: "A", etiqueta: "Galpón" }] }, HOSTS)).toEqual([]);
    expect(erroresSeccion("reels", { items: [{ sku: "A" }] }, HOSTS).join()).toMatch(/video/);
    expect(erroresSeccion("reels", { items: [{ video: VIDEO, skus: ["A", "B"], enlace: { label: "Ver solares", href: "/catalogo?q=solar" } }] }, HOSTS)).toEqual([]);
    expect(erroresSeccion("reels", { items: [{ video: VIDEO, skus: ["A", ""] }] }, HOSTS).join()).toMatch(/skus/);
    expect(erroresSeccion("reels", { items: [{ video: VIDEO, skus: ["1", "2", "3", "4", "5", "6", "7"] }] }, HOSTS).join()).toMatch(/skus/);
    expect(erroresSeccion("reels", { items: [{ video: VIDEO, enlace: { label: "Ver", href: "javascript:alert(1)" } }] }, HOSTS).join()).toMatch(/enlace/);
    expect(erroresSeccion("reels", { items: [], perfil: { label: "Seguinos", href: "instagram" } }, HOSTS).join()).toMatch(/perfil/);
  });

  it("combos: título, entre 1 y 8 productos, cantidades enteras y sin repetir", () => {
    const ok = { items: [{ titulo: "Kit", lineas: [{ sku: "A", cantidad: 3 }] }] };
    expect(erroresSeccion("combos", ok, HOSTS)).toEqual([]);
    expect(erroresSeccion("combos", { items: [{ titulo: "Kit", lineas: [] }] }, HOSTS).join()).toMatch(/entre 1 y 8/);
    expect(erroresSeccion("combos", { items: [{ titulo: "Kit", lineas: [{ sku: "A", cantidad: 0 }] }] }, HOSTS).join()).toMatch(/cantidad/);
    expect(
      erroresSeccion("combos", { items: [{ titulo: "Kit", lineas: [{ sku: "A", cantidad: 1 }, { sku: "a", cantidad: 2 }] }] }, HOSTS).join(),
    ).toMatch(/sume la cantidad/);
  });

  it("regalos: {dias} exige la fecha; cortes en pesos enteros", () => {
    const ok = { eyebrow: "Faltan {dias} para Navidad", fecha: "2026-12-24", cortes: [30000], skus: ["A"] };
    expect(erroresSeccion("regalos", ok, HOSTS)).toEqual([]);
    expect(erroresSeccion("regalos", { ...ok, fecha: undefined }, HOSTS).join()).toMatch(/\{dias\}/);
    expect(erroresSeccion("regalos", { ...ok, cortes: [30000.5] }, HOSTS).join()).toMatch(/cortes/);
  });

  it("entradas: título, imagen y enlace", () => {
    expect(erroresSeccion("puertas", DEFAULTS_HOME.puertas, HOSTS)).toEqual([]);
    expect(erroresSeccion("puertas", { items: [{ titulo: "Casa", imagen: "/images/a.webp", href: "javascript:alert(1)" }] }, HOSTS).join()).toMatch(/href/);
  });
});
