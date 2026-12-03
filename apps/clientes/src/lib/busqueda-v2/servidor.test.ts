import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `planParaPagina` (la página con `ia=1`) NUNCA llama a Jev ni escribe la
 * caché; `planParaBuscar` (`/buscar`) usa Jev si hay key y guarda el plan.
 */
const consultarJev = vi.fn();
const guardarPlan = vi.fn(async () => {});
const leerPlan = vi.fn(async (): Promise<unknown> => null);
const totalesCategorias = vi.fn(async (): Promise<{ label: string; count: number }[]> => []);

vi.mock("../catalog", () => ({
  getArbolCategorias: async () => [
    { id: "i", parentId: null, nombre: "ILUMINACION", orden: 1 },
    { id: "r", parentId: "i", nombre: "Reflectores", orden: 1 },
    { id: "t", parentId: "i", nombre: "Tubos", orden: 2 },
    { id: "e", parentId: null, nombre: "ELECTRICIDAD", orden: 2 },
  ],
  contarCatalogo: async () => 10,
}));
vi.mock("../catalogo-publico", () => ({ categoriasTotalesPublicas: () => totalesCategorias() }));
vi.mock("../catalogo-atributos-disponibles", () => ({ atributosEstructuradosDisponibles: async () => false }));
vi.mock("../busqueda-inteligente/jev", async (original) => ({
  ...(await original<typeof import("../busqueda-inteligente/jev")>()),
  consultarJev: (...args: unknown[]) => consultarJev(...args),
}));
vi.mock("./cache", async (original) => {
  const real = await original<typeof import("./cache")>();
  return { ...real, guardarPlan: (...a: unknown[]) => guardarPlan(...(a as [])), leerPlan: (...a: unknown[]) => leerPlan(...(a as [])), lru: new real.Lru(10, 60_000) };
});

import { createHash } from "node:crypto";
import { hashArbol } from "../busqueda-inteligente/cache";
import { JEV_POR_IP_POR_MINUTO } from "../busqueda-inteligente/limite";
import { clavePlan, planParaBuscar, planParaPagina } from "./servidor";

const opciones = { soloVisibles: false };

beforeEach(() => {
  vi.stubEnv("SHOP_TENANT_ID", "tenant-test");
  vi.stubEnv("JEV_API_KEY", "clave-de-prueba");
  consultarJev.mockReset();
  guardarPlan.mockClear();
  leerPlan.mockReset();
  leerPlan.mockResolvedValue(null);
  totalesCategorias.mockReset();
  totalesCategorias.mockResolvedValue([]);
});

describe("planParaPagina", () => {
  it("sin caché recalcula SIN Jev y no guarda nada", async () => {
    const plan = await planParaPagina("reflector para el patio", opciones);
    expect(plan?.fuente).toBe("deterministico");
    expect(plan?.blandos.categorias).toEqual([{ nombre: "Reflectores", peso: 0.8 }]);
    expect(consultarJev).not.toHaveBeenCalled();
    expect(guardarPlan).not.toHaveBeenCalled();
    expect(leerPlan).toHaveBeenCalledWith("tenant-test", "reflector para el patio", expect.any(String), false);
  });
});

describe("planParaBuscar", () => {
  it("con key consulta a Jev, guarda el plan y la página siguiente lo lee de memoria", async () => {
    consultarJev.mockImplementation(async (_c: string, preguntas: Record<string, unknown>) =>
      "sub" in preguntas
        ? { sub: { choice: "reflectores", confidence: 0.97 } }
        : { intencion: { choice: "producto", confidence: 0.99 }, raiz: { choice: "iluminacion", confidence: 0.99 } },
    );
    const r = await planParaBuscar("Reflector LED", { ...opciones, ip: "1.2.3.4" });
    expect(r?.plan.duros.categorias).toEqual(["Reflectores"]);
    expect(r?.plan.consulta).toBe("Reflector LED");
    expect(consultarJev).toHaveBeenCalledTimes(2);
    expect(guardarPlan).toHaveBeenCalledTimes(1);
    expect(leerPlan).toHaveBeenCalledWith("tenant-test", "reflector led", expect.any(String), true);

    const enPagina = await planParaPagina("reflector led", opciones);
    expect(enPagina?.fuente).toBe("cache");
    expect(enPagina?.duros.categorias).toEqual(["Reflectores"]);
    expect(consultarJev).toHaveBeenCalledTimes(2);
  });

  it("Jev caído: no guarda (se reintenta la próxima)", async () => {
    consultarJev.mockResolvedValue(null);
    const r = await planParaBuscar("colgante para el comedor", { ...opciones, ip: "1.2.3.4" });
    expect(r?.plan.fuente).toBe("deterministico");
    expect(guardarPlan).not.toHaveBeenCalled();
  });
});

describe("clave y cupo de la caché", () => {
  it("la clave cambia con el flag catalogo-solo-visibles (lo único que cambia el conteo)", async () => {
    const arbol = [{ id: "i", parentId: null, nombre: "ILUMINACION", orden: 1 }];
    expect(clavePlan(true)).not.toBe(clavePlan(false));
    expect(clavePlan(false)).toHaveLength(32);
    // El flag variantes-selector cuenta un producto por modelo: otro conjunto, otra clave. Apagado
    // (o ausente) la clave es la de siempre, así los planes guardados siguen valiendo.
    expect(clavePlan(false, true)).not.toBe(clavePlan(false));
    expect(clavePlan(true, true)).not.toBe(clavePlan(true));
    expect(clavePlan(false, false)).toBe(clavePlan(false));
    expect(clavePlan(false, true)).toHaveLength(32);
    // Los planes guardados con la clave anterior (que incluía el árbol) no se vuelven a leer.
    const antes = createHash("sha256").update(`${hashArbol(arbol)}:0`).digest("hex").slice(0, 32);
    expect(clavePlan(false)).not.toBe(antes);
    await planParaPagina("velador", { soloVisibles: true });
    await planParaPagina("velador", { soloVisibles: false });
    const hashes = leerPlan.mock.calls.map((c) => (c as unknown[])[2]);
    expect(new Set(hashes).size).toBe(2);
  });

  it("sin JEV_API_KEY las escrituras en la base tienen el mismo tope por IP que Jev", async () => {
    vi.stubEnv("JEV_API_KEY", "");
    const total = JEV_POR_IP_POR_MINUTO + 5;
    for (let i = 0; i < total; i++) {
      const r = await planParaBuscar(`colgante modelo ${"x".repeat(i + 1)}`, { ...opciones, ip: "198.51.100.9" });
      expect(r?.plan).toBeTruthy();
    }
    expect(consultarJev).not.toHaveBeenCalled();
    expect(guardarPlan).toHaveBeenCalledTimes(JEV_POR_IP_POR_MINUTO);
  });
});

/** Un plan como lo guarda la caché, con una categoría blanda. */
function guardadoCon(consulta: string, categoria: string) {
  return {
    version: 1,
    consulta,
    intencion: "producto",
    duros: { categorias: [], atributos: [] },
    blandos: { categorias: [{ nombre: categoria, peso: 0.8 }], atributos: [], terminos: [{ texto: consulta, peso: 1 }] },
    fuente: "cache",
  };
}

describe("categorías chicas y árbol de hoy", () => {
  it("una categoría blanda que casi no tiene productos deja de recuperar (también en un plan de la caché)", async () => {
    leerPlan.mockResolvedValue(guardadoCon("tubo generico", "Tubos"));
    totalesCategorias.mockResolvedValue([{ label: "Tubos", count: 1 }, { label: "ILUMINACION", count: 300 }]);
    const plan = await planParaPagina("tubo generico", opciones);
    expect(plan?.fuente).toBe("cache");
    expect(plan?.blandos.categorias).toEqual([{ nombre: "Tubos", peso: 0.3 }]);
  });

  it("con productos suficientes la deja como estaba", async () => {
    leerPlan.mockResolvedValue(guardadoCon("tubo generico", "Tubos"));
    totalesCategorias.mockResolvedValue([{ label: "Tubos", count: 40 }]);
    expect((await planParaPagina("tubo generico", opciones))?.blandos.categorias).toEqual([{ nombre: "Tubos", peso: 0.8 }]);
  });

  it("sin los totales (falla la lectura) el plan sigue igual", async () => {
    leerPlan.mockResolvedValue(guardadoCon("tubo generico", "Tubos"));
    totalesCategorias.mockRejectedValue(new Error("caída"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await planParaPagina("tubo generico", opciones))?.blandos.categorias).toEqual([{ nombre: "Tubos", peso: 0.8 }]);
  });

  it("un plan guardado que nombra una categoría que ya no existe no se usa: se rehace", async () => {
    leerPlan.mockResolvedValue(guardadoCon("reflector para el patio", "Categoria borrada"));
    const plan = await planParaPagina("reflector para el patio", opciones);
    expect(plan?.fuente).toBe("deterministico");
    expect(plan?.blandos.categorias.map((c) => c.nombre)).not.toContain("Categoria borrada");
  });

  it("reorganizar el árbol no cambia la clave: los planes que siguen valiendo se leen", async () => {
    leerPlan.mockResolvedValue(guardadoCon("reflector para el patio", "Reflectores"));
    const plan = await planParaPagina("reflector para el patio", opciones);
    expect(plan?.fuente).toBe("cache");
    expect(leerPlan).toHaveBeenCalledWith("tenant-test", "reflector para el patio", clavePlan(false), false);
  });
});
