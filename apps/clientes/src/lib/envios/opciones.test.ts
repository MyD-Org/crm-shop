import { describe, expect, it } from "vitest";
import { planEnvio } from "../envio-plan";
import { armarTransportePedido, vistaEnvioDePedido } from "../envio-snapshot";
import { CONFIG_ENVIO_DEFAULT, type ConfigEnvio } from "../envio";
import type { ReglaGratis } from "../envio-gratis";
import { metodoDePrueba, puntoDePrueba } from "@/test/envio-metodo";
import { tarifasDePrueba, transportistaDePrueba } from "@/test/envio-transportista";
import { precioConRecargo } from "./opciones";

const DOMICILIO = "correo-argentino:CP:domicilio";
const SUCURSAL = "correo-argentino:CP:sucursal";
const regla = (minimo: number | null = null): ReglaGratis => ({
  id: "r1",
  nombre: "País",
  activo: true,
  orden: 0,
  minimo,
  destinos: [{ tipo: "pais" } as ReglaGratis["destinos"][number]],
});

function plan(a: Partial<Parameters<typeof planEnvio>[0]> = {}, config: Partial<ConfigEnvio> = {}) {
  return planEnvio({
    config: { ...CONFIG_ENVIO_DEFAULT, ...config },
    provincia: "Santa Fe",
    entregaTipo: "envio",
    destino: { provinciaClave: "santafe", localidad: "Rosario", cp: "2000" },
    origen: { sucursal: "mdp", conTraslado: false },
    transportes: [tarifasDePrueba()],
    ...a,
  });
}
const enZona = { provincia: "Buenos Aires", destino: { provinciaClave: "buenosaires", punto: puntoDePrueba("centro") } };
const metodos = [metodoDePrueba({ sucursalOrigen: null, orden: 1 })];

describe("sin transportistas nada cambia", () => {
  it.each([
    ["en zona", enZona, { metodos }],
    ["fuera de zona", {}, { metodos }],
    ["sin métodos", {}, {}],
    ["gratis por regla", {}, { gratisReglas: [regla()] }],
  ])("%s: idéntico con y sin la lista vacía", (_n, a, config) => {
    const { transportes: _t, ...sin } = { transportes: undefined, ...a };
    void _t;
    const con = plan({ ...sin, transportes: [] }, config);
    const viejo = plan({ ...sin, transportes: undefined }, config);
    expect(con.evaluar(10_000)).toEqual(viejo.evaluar(10_000));
    expect(con.evaluar(10_000)).not.toHaveProperty("opciones");
  });

  it("retiro en el local: las tarifas no cuentan", () => {
    expect(plan({ entregaTipo: "retiro" }).costoEnvioPara).toBeUndefined();
  });
});

describe("opciones", () => {
  it("sin elegir rige la más barata del transportista", () => {
    const e = plan().evaluar(10_000);
    expect(e.opciones?.map((o) => [o.id, o.costo])).toEqual([[SUCURSAL, 9_800], [DOMICILIO, 12_000]]);
    expect(e).toMatchObject({ opcionId: SUCURSAL, costo: 9_800, aCoordinar: false, gratis: false });
    expect(plan().costoEnvioPara?.(10_000)).toBe(9_800);
  });

  it("la elegida manda; una que no existe cae a la primera", () => {
    expect(plan({ opcionId: DOMICILIO }).evaluar(10_000)).toMatchObject({ opcionId: DOMICILIO, costo: 12_000 });
    expect(plan({ opcionId: "otro:CP:domicilio" }).evaluar(10_000).opcionId).toBe(SUCURSAL);
  });

  it("«Envío rápido» y transportista conviven, por orden del método", () => {
    const p = plan(enZona, { metodos });
    const e = p.evaluar(10_000);
    expect(e.opciones?.map((o) => o.tipo)).toEqual(["zona", "transportista", "transportista"]);
    expect(e.opcionId).toBe(`zona:${metodos[0].slug}`);
    expect(e.metodo).toBeDefined();
    const t = plan({ ...enZona, opcionId: DOMICILIO }, { metodos }).evaluar(10_000);
    expect(t).toMatchObject({ costo: 12_000 });
    expect(t).not.toHaveProperty("metodo");
  });

  it("dirección sin ubicar: no elige por el comprador, pero un transportista elegido la destraba", () => {
    const a = { provincia: "Buenos Aires", destino: { provinciaClave: "buenosaires", georefId: "9990010" } };
    const p = plan(a, { metodos });
    expect(p.sinUbicar).toBe(true);
    expect(p.evaluar(10_000)).toMatchObject({ opcionId: null, sinUbicar: true });
    expect(p.evaluar(10_000).opciones).toHaveLength(2);
    expect(plan({ ...a, opcionId: DOMICILIO }, { metodos }).sinUbicar).toBe(false);
  });

  it("recargo del comercio, hacia arriba al peso", () => {
    expect(precioConRecargo(9_800, 0, 0)).toBe(9_800);
    expect(precioConRecargo(498.06, 10, 100)).toBe(648);
    expect(precioConRecargo(100, 10, 0)).toBe(110);
  });
});

describe("envío gratis", () => {
  it("la regla de la tienda hace gratis sólo la más barata", () => {
    const e = plan({}, { gratisReglas: [regla()] }).evaluar(10_000);
    expect(e.opciones?.map((o) => [o.id, o.costo, o.gratis])).toEqual([[SUCURSAL, 0, true], [DOMICILIO, 12_000, false]]);
    expect(e).toMatchObject({ gratis: true, costo: 0 });
    expect(plan({ opcionId: DOMICILIO }, { gratisReglas: [regla()] }).evaluar(10_000)).toMatchObject({ gratis: false, costo: 12_000 });
  });

  it("por debajo del mínimo se cobra y se informa lo que falta", () => {
    expect(plan({}, { gratisReglas: [regla(50_000)] }).evaluar(10_000)).toMatchObject({ gratis: false, costo: 9_800, faltante: 40_000 });
  });

  it("con el gratis del método apagado se cobra", () => {
    const transportes = [tarifasDePrueba({ transportista: transportistaDePrueba({ gratisAplica: false }) })];
    expect(plan({ transportes }, { gratisReglas: [regla()] }).evaluar(10_000)).toMatchObject({ gratis: false, costo: 9_800 });
  });

  it("el cupón de envío gratis sólo anula la opción más barata", () => {
    expect(plan().envioGratisAplica).toBe(true);
    expect(plan({ opcionId: DOMICILIO }).envioGratisAplica).toBe(false);
    expect(plan().evaluar(10_000, true)).toMatchObject({ gratis: true, costo: 0 });
  });
});

it("el pedido congela la v2 que lee el CRM", () => {
  const sucursal = { codigo: "S0001", nombre: "Centro", direccion: "Calle Ejemplo 1", ciudad: "Rosario", cp: "2000" };
  const t = plan({ transportes: [tarifasDePrueba({ sucursal })] }).evaluar(10_000).transporte!;
  const { columnas, detalle } = armarTransportePedido(t, true);
  expect(columnas).toEqual({ envioMetodo: "correo-argentino-mdp" });
  expect(detalle).toEqual({
    v: 2,
    tipo: "transportista",
    metodoId: "00000000-0000-4000-8000-000000000001",
    slug: "correo-argentino-mdp",
    proveedor: "correo-argentino",
    cuenta: "mdp",
    servicio: "CP",
    entrega: "sucursal",
    nombre: "Correo Argentino Clásico",
    tarifa: 9_800,
    precio: 9_800,
    diasMin: 2,
    diasMax: 5,
    sucursal: { codigo: "S0001", nombre: "Centro", direccion: "Calle Ejemplo 1" },
    bulto: { pesoG: 1200, altoCm: 20, anchoCm: 20, largoCm: 30, estimado: true },
    alegra: { itemId: "55", ivaPct: 21 },
    medioOnline: true,
  });
  expect(vistaEnvioDePedido({ envioMetodo: "x", envioZona: null, envioEntregaEstimada: null, envioEntregaConfirmada: null, envioDetalle: detalle })).toBeNull();
});
