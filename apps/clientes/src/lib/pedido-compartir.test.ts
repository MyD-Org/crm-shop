import { describe, expect, it } from "vitest";
import { MAX_LINEAS } from "./carrito-cliente";
import { parsearCompartido } from "./carrito-compartido";
import { AVISO_PEDIDO_RECORTADO, pedidoCompartible } from "./pedido-compartir";

const linea = (n: number) => ({ id: String(1000 + n), qty: (n % 5) + 1 });

describe("pedidoCompartible", () => {
  it("arma id:qty en orden", () => {
    const r = pedidoCompartible([
      { id: "12", qty: 3 },
      { id: "5", qty: 1 },
    ]);
    expect(r.href).toBe("/carrito/compartido?i=12:3,5:1");
    expect(r).toMatchObject({ lineas: 2, recortado: false });
  });

  it("el link no lleva nada del pedido (sólo ids y cantidades)", () => {
    const { href } = pedidoCompartible([
      { id: "12", qty: 3, name: "X", price: 999, total: 2997, numero: 4521 } as never,
    ]);
    expect(href).toBe("/carrito/compartido?i=12:3");
    expect(href).not.toMatch(/4521|999|2997/);
  });

  it("más líneas que el tope: el link trae las primeras y avisa", () => {
    const items = Array.from({ length: MAX_LINEAS + 15 }, (_, n) => linea(n));
    const r = pedidoCompartible(items);
    expect(r.recortado).toBe(true);
    expect(r.lineas).toBe(MAX_LINEAS);
    expect(parsearCompartido(new URL(r.href, "https://x.example").searchParams.get("i"))).toHaveLength(MAX_LINEAS);
    expect(AVISO_PEDIDO_RECORTADO).toContain(String(MAX_LINEAS));
  });

  it("exactamente el tope no avisa", () => {
    const r = pedidoCompartible(Array.from({ length: MAX_LINEAS }, (_, n) => linea(n)));
    expect(r.recortado).toBe(false);
  });

  it("ida y vuelta con ids numéricos y de cuenta secundaria", () => {
    const items = [
      { id: "4521", qty: 2 },
      { id: "mdp:12", qty: 3 },
    ];
    const r = pedidoCompartible(items);
    expect(r.href).toBe("/carrito/compartido?i=4521:2,mdp:12:3");
    expect(parsearCompartido(new URL(r.href, "https://x.example").searchParams.get("i"))).toEqual(items);
  });

  it("omite ítems sin id válido o cantidad inválida", () => {
    const r = pedidoCompartible([
      { id: "", qty: 1 },
      { id: "abc", qty: 1 },
      { id: "7", qty: 0 },
      { id: "8", qty: 2 },
    ]);
    expect(r.href).toBe("/carrito/compartido?i=8:2");
    expect(r.lineas).toBe(1);
  });
});
