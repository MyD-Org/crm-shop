import { describe, expect, it } from "vitest";
import { erroresSeccion } from "@/data/home-defaults";
import { ordenarMetas } from "./metas-carrito";
import { metaDeCompra, metasCompraVigentes, type MetaCompra } from "./metas-compra";

const SORTEO: MetaCompra = {
  texto: "Te faltan {monto} para participar del sorteo",
  textoAlcanzado: "Ya participás del sorteo",
  monto: 100000,
  enlace: { label: "Ver bases", href: "/bases-sorteo" },
};

describe("metas de compra: vigencia", () => {
  const ahora = Date.parse("2026-12-10T12:00:00-03:00");

  it("sin fechas, siempre; con ventana, sólo adentro", () => {
    const metas: MetaCompra[] = [
      { ...SORTEO, texto: "siempre" },
      { ...SORTEO, texto: "empezó", desde: "2026-12-09T00:00:00-03:00", hasta: "2026-12-24T00:00:00-03:00" },
      { ...SORTEO, texto: "todavía no", desde: "2026-12-11T00:00:00-03:00" },
      { ...SORTEO, texto: "terminó", hasta: "2026-12-10T11:59:00-03:00" },
    ];
    expect(metasCompraVigentes(metas, ahora).map((m) => m.texto)).toEqual(["siempre", "empezó"]);
  });
});

describe("metas de compra: barra del carrito", () => {
  it("mientras falta: el monto que falta resaltado y el avance", () => {
    const m = metaDeCompra(SORTEO, 77000, 0);
    expect(m).toMatchObject({ id: "compra-0", pct: 77, alcanzada: false, enlace: SORTEO.enlace });
    expect(m?.texto).toMatch(/^Te faltan \$\s?23\.000 para participar del sorteo$/);
    expect(m?.enfasis).toMatch(/23\.000/);
  });

  it("al llegar al monto: el texto de alcanzada y la barra llena", () => {
    expect(metaDeCompra(SORTEO, 100000, 1)).toMatchObject({ id: "compra-1", texto: "Ya participás del sorteo", pct: 100, alcanzada: true });
    expect(metaDeCompra(SORTEO, 250000, 1)?.pct).toBe(100);
  });

  it("sin total todavía (cotizando), no hay barra", () => {
    expect(metaDeCompra(SORTEO, null, 0)).toBeNull();
  });

  it("un texto sin {monto} se muestra tal cual, sin énfasis", () => {
    const m = metaDeCompra({ ...SORTEO, texto: "Llegá a $ 100.000 y participás" }, 10000, 0);
    expect(m?.texto).toBe("Llegá a $ 100.000 y participás");
    expect(m?.enfasis).toBeUndefined();
  });

  it("lleva dónde se ve («sólo computadora / sólo celular» del editor); sin eso, siempre", () => {
    expect(metaDeCompra(SORTEO, 1000, 0, "mobile")?.soloEn).toBe("mobile");
    expect(metaDeCompra(SORTEO, 1000, 0)).not.toHaveProperty("soloEn");
  });

  it("se ordena con las demás: a igual avance, después de envío y cuotas", () => {
    const compra = metaDeCompra(SORTEO, 50000, 0)!;
    const envio = { ...compra, id: "envio" as const };
    expect(ordenarMetas([compra, envio]).map((m) => m.id)).toEqual(["envio", "compra-0"]);
  });
});

describe("metas de compra: validación de lo que guarda el editor", () => {
  it("vacía y con una meta completa, válidas", () => {
    expect(erroresSeccion("metasCompra", { items: [] })).toEqual([]);
    expect(
      erroresSeccion("metasCompra", { items: [{ ...SORTEO, desde: "2026-12-09T00:00:00-03:00", hasta: "2026-12-24T00:00:00-03:00" }] }),
    ).toEqual([]);
  });

  it("rechaza textos vacíos, monto inválido, fechas al revés y enlaces sin destino válido", () => {
    const errores = erroresSeccion("metasCompra", {
      items: [
        {
          texto: "",
          textoAlcanzado: "ok",
          monto: 0,
          desde: "2026-12-24T00:00:00-03:00",
          hasta: "2026-12-09T00:00:00-03:00",
          enlace: { label: "Bases", href: "javascript:alert(1)" },
        },
      ],
    });
    expect(errores.join(" | ")).toMatch(/texto mientras falta/);
    expect(errores.join(" | ")).toMatch(/monto/);
    expect(errores.join(" | ")).toMatch(/antes que/);
    expect(errores.join(" | ")).toMatch(/enlace/);
  });

  it("hasta 3 metas", () => {
    expect(erroresSeccion("metasCompra", { items: [SORTEO, SORTEO, SORTEO, SORTEO] }).join()).toMatch(/Hasta 3/);
  });
});
