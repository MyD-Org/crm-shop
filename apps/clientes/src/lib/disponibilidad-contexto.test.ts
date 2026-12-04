import { describe, expect, it } from "vitest";
import { contextoDisponibilidad, contextoUnion, propiasDelContexto } from "./disponibilidad-contexto";
import type { SucursalDato } from "./sucursales";

const s = (
  slug: string,
  orden: number,
  extra: Partial<SucursalDato> = {},
): SucursalDato => ({
  slug,
  aceptaRetiro: true,
  aceptaEnvio: true,
  envioCiudades: [],
  orden,
  activa: true,
  predeterminada: false,
  ...extra,
});
const sucursales = [
  s("sede-b", 1, { predeterminada: true }),
  s("sede-a", 0),
  s("sede-c", 2, { activa: false }),
];

describe("contextoDisponibilidad", () => {
  it("envío: cuenta el stock de todas las activas, por orden", () => {
    const c = contextoDisponibilidad({ zona: "sede-b", sucursales });
    expect(c).toEqual({
      zona: "sede-b",
      activas: ["sede-a", "sede-b"],
      contarEn: ["sede-a", "sede-b"],
      stockHeredado: "sede-a",
    });
  });
  it("envío sin respaldo: sólo la sucursal de la zona", () => {
    const c = contextoDisponibilidad({
      zona: "sede-b",
      sucursales,
      reglas: { trasladoDias: 7, respaldoEnvio: false },
    });
    expect(c?.contarEn).toEqual(["sede-b"]);
  });
  it("retiro: sólo el local elegido", () => {
    const c = contextoDisponibilidad({
      zona: "sede-b",
      sucursales,
      modalidad: "retiro",
      local: "sede-a",
    });
    expect(c?.contarEn).toEqual(["sede-a"]);
    expect(c?.local).toBe("sede-a");
  });
  it("retiro sin local válido cuenta como el envío", () => {
    const c = contextoDisponibilidad({
      zona: "sede-b",
      sucursales,
      modalidad: "retiro",
      local: "sede-c",
    });
    expect(c?.contarEn).toEqual(["sede-a", "sede-b"]);
    expect(c?.local).toBeUndefined();
  });
  it("zona desconocida o inactiva cae en la predeterminada", () => {
    expect(contextoDisponibilidad({ zona: "sede-c", sucursales })?.zona).toBe(
      "sede-b",
    );
    expect(contextoDisponibilidad({ zona: null, sucursales })?.zona).toBe(
      "sede-b",
    );
  });
  it("sin sucursales activas no hay contexto", () => {
    expect(
      contextoDisponibilidad({
        zona: "x",
        sucursales: [s("sede-c", 0, { activa: false })],
      }),
    ).toBeNull();
    expect(contextoDisponibilidad({ zona: "x", sucursales: [] })).toBeNull();
  });
});

describe("contextoDisponibilidad: traslado (venta sin stock)", () => {
  const retiro = (reglas?: { trasladoDias: number; retiroSinStock?: "bloquear" | "ofrecer" }) =>
    contextoDisponibilidad({ zona: "sede-b", sucursales, modalidad: "retiro", local: "sede-a", reglas });
  it("retiro con `ofrecer` (o sin regla): otra sucursal puede traerlo", () => {
    expect(retiro({ trasladoDias: 2, retiroSinStock: "ofrecer" })?.traslado).toBe(true);
    expect(retiro()?.traslado).toBe(true);
  });
  it("retiro con `bloquear`: sin traslado (y sin la clave)", () => {
    const c = retiro({ trasladoDias: 2, retiroSinStock: "bloquear" });
    expect(c?.contarEn).toEqual(["sede-a"]);
    expect(c && "traslado" in c).toBe(false);
  });
  it("envío: con respaldo ya cuenta todas; sin respaldo no hay traslado", () => {
    expect(contextoDisponibilidad({ zona: "sede-b", sucursales })?.traslado).toBeUndefined();
    expect(
      contextoDisponibilidad({ zona: "sede-b", sucursales, reglas: { trasladoDias: 2, respaldoEnvio: false } })?.traslado,
    ).toBeUndefined();
  });
  it("retiro sin local válido (cuenta como el envío): sin traslado", () => {
    expect(
      contextoDisponibilidad({ zona: "sede-b", sucursales, modalidad: "retiro", local: "sede-c" })?.traslado,
    ).toBeUndefined();
  });
  it("una sola sucursal activa: no hay de dónde traer", () => {
    expect(
      contextoDisponibilidad({ zona: "sede-a", sucursales: [s("sede-a", 0)], modalidad: "retiro", local: "sede-a" })
        ?.traslado,
    ).toBeUndefined();
  });
  it("contextoUnion no lo lleva (ya cuenta todas)", () => {
    const c = retiro();
    expect(c && "traslado" in contextoUnion(c)).toBe(false);
  });
});

describe("sucursales propias (orden con stock propio primero)", () => {
  it("lleva las propias activas, en el orden de las activas, y contextoUnion las conserva", () => {
    const c = contextoDisponibilidad({ zona: null, sucursales, propias: ["sede-c", "sede-b"] });
    expect(c?.propias).toEqual(["sede-b"]);
    expect(contextoUnion(c!).propias).toEqual(["sede-b"]);
  });
  it("sin propias, ninguna activa o todas las activas: sin el campo (el orden de siempre)", () => {
    expect(contextoDisponibilidad({ zona: null, sucursales })).not.toHaveProperty("propias");
    expect(contextoDisponibilidad({ zona: null, sucursales, propias: [] })).not.toHaveProperty("propias");
    expect(contextoDisponibilidad({ zona: null, sucursales, propias: ["sede-c"] })).not.toHaveProperty("propias");
    expect(contextoDisponibilidad({ zona: null, sucursales, propias: ["sede-b", "sede-a"] })).not.toHaveProperty("propias");
    expect(contextoUnion(contextoDisponibilidad({ zona: null, sucursales })!)).not.toHaveProperty("propias");
  });
  it("retiro: las propias quedan en el contexto aunque el local sea de otra cuenta", () => {
    const c = contextoDisponibilidad({ zona: null, sucursales, modalidad: "retiro", local: "sede-a", propias: ["sede-b"] });
    expect(c).toMatchObject({ contarEn: ["sede-a"], propias: ["sede-b"] });
  });
  it("propiasDelContexto: la misma clave sin importar el orden de lectura", () => {
    expect(propiasDelContexto(["a", "b", "c"], ["c", "a"])).toEqual(["a", "c"]);
    expect(propiasDelContexto(["a", "b"], undefined)).toBeUndefined();
  });
});
