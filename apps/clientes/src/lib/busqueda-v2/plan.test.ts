import { describe, expect, it } from "vitest";
import {
  MINIMO_PRODUCTOS_CATEGORIA,
  PESO_CATEGORIA_CHICA,
  PESO_MINIMO_RECUPERAR,
  atenuarCategoriasChicas,
  categoriasDelPlan,
  planVacio,
  planVigenteEnArbol,
  type PlanBusqueda,
} from "./plan";

function plan(categorias: { nombre: string; peso: number }[], duras: string[] = []): PlanBusqueda {
  const p = planVacio("herramienta generica");
  return { ...p, duros: { categorias: duras, atributos: [] }, blandos: { ...p.blandos, categorias, terminos: [{ texto: "herramienta", peso: 1 }] } };
}

describe("atenuarCategoriasChicas", () => {
  const conteos: Record<string, number> = { "Casi vacia": 1, Grande: 132, Justa: MINIMO_PRODUCTOS_CATEGORIA };
  const productos = (n: string) => conteos[n];

  it("una categoría blanda con menos del mínimo deja de recuperar (y sigue ordenando)", () => {
    const r = atenuarCategoriasChicas(plan([{ nombre: "Casi vacia", peso: 0.76 }]), productos);
    expect(r.blandos.categorias).toEqual([{ nombre: "Casi vacia", peso: PESO_CATEGORIA_CHICA }]);
    expect(PESO_CATEGORIA_CHICA).toBeLessThan(PESO_MINIMO_RECUPERAR);
  });

  it("las que llegan al mínimo, las que no se conocen y las que ya no recuperaban quedan igual (mismo objeto)", () => {
    const p = plan([
      { nombre: "Grande", peso: 0.8 },
      { nombre: "Justa", peso: 0.7 },
      { nombre: "Desconocida", peso: 0.9 },
      { nombre: "Casi vacia", peso: 0.4 },
    ]);
    expect(atenuarCategoriasChicas(p, productos)).toBe(p);
  });

  it("no toca los términos ni las duras", () => {
    const r = atenuarCategoriasChicas(plan([{ nombre: "Casi vacia", peso: 0.9 }], ["Grande"]), productos);
    expect(r.duros.categorias).toEqual(["Grande"]);
    expect(r.blandos.terminos).toEqual([{ texto: "herramienta", peso: 1 }]);
  });
});

describe("planVigenteEnArbol", () => {
  const arbol = new Set(["Herramientas", "Electricas", "Destornilladores y puntas"]);

  it("sirve si cada categoría que nombra existe hoy", () => {
    expect(planVigenteEnArbol(plan([{ nombre: "Electricas", peso: 0.8 }], ["Herramientas"]), arbol)).toBe(true);
    expect(planVigenteEnArbol(plan([]), arbol)).toBe(true);
  });

  it("no sirve si nombra una categoría renombrada o borrada (blanda o dura)", () => {
    expect(planVigenteEnArbol(plan([{ nombre: "Manuales viejas", peso: 0.8 }]), arbol)).toBe(false);
    expect(planVigenteEnArbol(plan([], ["Borrada"]), arbol)).toBe(false);
  });

  it("sin árbol (no se pudo leer) no descarta nada", () => {
    expect(planVigenteEnArbol(plan([{ nombre: "Cualquiera", peso: 0.8 }]), new Set())).toBe(true);
  });

  it("categoriasDelPlan junta duras y blandas sin repetir", () => {
    expect(categoriasDelPlan(plan([{ nombre: "Electricas", peso: 0.8 }], ["Electricas", "Herramientas"]))).toEqual(["Electricas", "Herramientas"]);
  });
});
