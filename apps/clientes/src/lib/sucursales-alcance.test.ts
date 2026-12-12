import { describe, expect, it } from "vitest";
import casos from "./__fixtures__/sucursales-alcance-casos.json";
import {
  asignarSucursal,
  recortarATienda,
  resolverZona,
  type AlcanceTienda,
  type SucursalDato,
  type ZonaDato,
} from "./sucursales";

type Dataset = { sucursales: SucursalDato[]; zonas: ZonaDato[] };
const datasets = casos.datasets as Record<string, Dataset>;

interface Caso {
  caso: string;
  dataset: string;
  alcance: AlcanceTienda | null;
  identidad?: boolean;
  esperado?: { sucursales: Record<string, { activa: boolean; predeterminada: boolean }>; zonas: ZonaDato[] };
}

describe("recortarATienda (fixture)", () => {
  for (const c of casos.casos as Caso[]) {
    it(c.caso, () => {
      const d = datasets[c.dataset];
      const r = recortarATienda(d, c.alcance);
      if (c.identidad) {
        expect(r).toEqual(d);
        return;
      }
      const estado = Object.fromEntries(
        r.sucursales.map((s) => [s.slug, { activa: s.activa, predeterminada: s.predeterminada }]),
      );
      expect(estado).toEqual(c.esperado!.sucursales);
      expect(r.zonas).toEqual(c.esperado!.zonas);
    });
  }
});

describe("recortarATienda: invariantes", () => {
  const d = datasets.dos_tiendas;

  it("no elimina sucursales ni pisa el resto de sus campos (pedidos viejos conservan nombre y local)", () => {
    const conNombre = { ...d, sucursales: d.sucursales.map((s) => ({ ...s, nombre: `Local ${s.slug}` })) };
    const r = recortarATienda(conNombre, { activo: true, propias: ["sede-b"] });
    expect(r.sucursales.map((s) => s.slug)).toEqual(["sede-a", "sede-b"]);
    expect(r.sucursales[0]).toMatchObject({ nombre: "Local sede-a", aceptaRetiro: true, orden: 1 });
  });

  it("no muta la entrada", () => {
    const copia = structuredClone(d);
    recortarATienda(d, { activo: true, propias: ["sede-b"] });
    expect(d).toEqual(copia);
  });

  it("con el recorte, Misiones (zona de la otra tienda) cae en la predeterminada propia, sin factura ajena", () => {
    const r = recortarATienda(d, { activo: true, propias: ["sede-b"] });
    expect(resolverZona("Misiones", r.zonas, r.sucursales)).toEqual({
      sucursal: "sede-b",
      zonaId: null,
      motivo: "predeterminada",
      regla: "zona:default",
    });
    const asig = asignarSucursal({ entregaTipo: "envio", provincia: "Buenos Aires", ciudad: "Mar del Plata" }, r);
    expect(asig).toMatchObject({ sucursal: "sede-b", regla: { facturaSucursal: null, motivo: "zona" } });
  });

  it("el retiro en un local de la otra tienda deja de estar disponible", () => {
    const r = recortarATienda(d, { activo: true, propias: ["sede-b"] });
    expect(asignarSucursal({ entregaTipo: "retiro", sucursalRetiro: "sede-a" }, r)).toEqual({ error: "sin_retiro" });
  });

  it("el respaldo por stock no cruza a la otra tienda", () => {
    const r = recortarATienda(d, { activo: true, propias: ["sede-b"] });
    const stock = (suc: string) => (suc === "sede-a" ? 10 : 0);
    const asig = asignarSucursal(
      { entregaTipo: "envio", provincia: "Buenos Aires", ciudad: "Mar del Plata", lineas: [{ id: "p1", qty: 1, ocultoEn: [] }] },
      r,
      stock,
    );
    expect(asig).toEqual({ error: "sin_stock", ids: ["p1"] });
  });
});
