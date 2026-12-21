import { describe, expect, it } from "vitest";
import { mezclarRelacionados, origenesDelCarrito } from "./relacionados-carrito";

const p = (id: string) => ({ id });

describe("origenesDelCarrito", () => {
  it("toma los últimos 3 agregados, el más reciente primero", () => {
    expect(origenesDelCarrito(["a", "b", "c", "d"])).toEqual(["d", "c", "b"]);
  });
  it("con menos de 3, todos", () => {
    expect(origenesDelCarrito(["a"])).toEqual(["a"]);
  });
});

describe("mezclarRelacionados", () => {
  it("alterna entre listas, sin repetidos ni productos del carrito", () => {
    const r = mezclarRelacionados([[p("x"), p("y"), p("z")], [p("y"), p("w")]], new Set(["z"]), 8);
    expect(r.map((q) => q.id)).toEqual(["x", "y", "w"]);
  });
  it("corta en la cantidad pedida", () => {
    const r = mezclarRelacionados([[p("a"), p("b")], [p("c"), p("d")]], new Set(), 3);
    expect(r.map((q) => q.id)).toEqual(["a", "c", "b"]);
  });
  it("sin listas, vacío", () => {
    expect(mezclarRelacionados([], new Set(), 8)).toEqual([]);
  });
});
