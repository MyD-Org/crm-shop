import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MENSAJE_SIN_ENVIO,
  MENSAJE_SIN_RETIRO,
  MENSAJE_SIN_RETIRO_PRODUCTOS,
  MENSAJE_SIN_STOCK,
  decidirSucursalDePedido,
  localDeRetiro,
  mensajeNoServible,
  mensajeSucursalPedido,
  SucursalPedidoError,
} from "./sucursales-pedido";
import { textosDe } from "./registro";
import type { DatosSucursales, SucursalVista } from "./sucursales-repo";
import { recortarATienda } from "./sucursales";

const suc = (
  slug: string,
  extra: Partial<SucursalVista> = {},
): SucursalVista => ({
  slug,
  nombre: slug,
  ciudad: "Ciudad Ejemplo",
  provincia: "Provincia Ejemplo",
  direccion: "Calle Ejemplo 123",
  horario: "Lunes a viernes de 9 a 18",
  aceptaRetiro: true,
  aceptaEnvio: true,
  envioCiudades: [],
  orden: 1,
  activa: true,
  predeterminada: false,
  ...extra,
});

const datos: DatosSucursales = {
  sucursales: [
    suc("sede-a", { envioCiudades: ["Puerto Iguazú"] }),
    suc("sede-b", { orden: 2, predeterminada: true }),
  ],
  zonas: [
    {
      id: "z1",
      provinciaClave: "misiones",
      sucursal: "sede-a",
      facturaSucursal: null,
    },
  ],
};

afterEach(() => vi.restoreAllMocks());

describe("decidirSucursalDePedido", () => {
  it("envío a Misiones: sede-a con la regla congelada", () => {
    const r = decidirSucursalDePedido(
      { entregaTipo: "envio", provincia: "misiones", ciudad: "Puerto Iguazú" },
      datos,
    );
    expect(r?.sucursal).toBe("sede-a");
    expect(r?.regla).toMatchObject({
      v: 1,
      regla: "zona:misiones",
      motivo: "zona",
      zonaId: "z1",
    });
  });

  it("provincia sin zona: la predeterminada", () => {
    const r = decidirSucursalDePedido(
      { entregaTipo: "envio", provincia: "cordoba", ciudad: "Córdoba" },
      datos,
    );
    expect(r?.sucursal).toBe("sede-b");
    expect(r?.regla.regla).toBe("zona:default");
  });

  it("envío a una ciudad fuera de la lista de la sucursal: error sin_envio", () => {
    expect(() =>
      decidirSucursalDePedido(
        { entregaTipo: "envio", provincia: "misiones", ciudad: "Posadas" },
        datos,
      ),
    ).toThrow(SucursalPedidoError);
  });

  it("retiro en un local elegido: ignora la zona", () => {
    const r = decidirSucursalDePedido(
      {
        entregaTipo: "retiro",
        provincia: "misiones",
        sucursalRetiro: "sede-b",
      },
      datos,
    );
    expect(r?.sucursal).toBe("sede-b");
    expect(r?.regla.regla).toBe("retiro:sede-b");
  });

  it("retiro en un local que no admite retiro: error sin_retiro", () => {
    const sinRetiro: DatosSucursales = {
      ...datos,
      sucursales: [
        suc("sede-a", { aceptaRetiro: false }),
        suc("sede-b", { orden: 2, predeterminada: true }),
      ],
    };
    try {
      decidirSucursalDePedido(
        { entregaTipo: "retiro", sucursalRetiro: "sede-a" },
        sinRetiro,
      );
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(SucursalPedidoError);
      expect((e as SucursalPedidoError).codigo).toBe("sin_retiro");
    }
  });

  it("retiro sin local elegido: la sucursal de la zona si admite retiro, si no la predeterminada", () => {
    expect(
      decidirSucursalDePedido(
        { entregaTipo: "retiro", provincia: "misiones" },
        datos,
      )?.sucursal,
    ).toBe("sede-a");
    const zonaSinRetiro: DatosSucursales = {
      ...datos,
      sucursales: [
        suc("sede-a", { aceptaRetiro: false }),
        suc("sede-b", { orden: 2, predeterminada: true }),
      ],
    };
    expect(
      decidirSucursalDePedido(
        { entregaTipo: "retiro", provincia: "misiones" },
        zonaSinRetiro,
      )?.sucursal,
    ).toBe("sede-b");
  });

  it("sin sucursales cargadas: null y no falla", () => {
    expect(
      decidirSucursalDePedido(
        { entregaTipo: "envio", provincia: "misiones" },
        { sucursales: [], zonas: [] },
      ),
    ).toBeNull();
    expect(
      decidirSucursalDePedido(
        { entregaTipo: "retiro" },
        { sucursales: [], zonas: [] },
      ),
    ).toBeNull();
  });

  it("todas inactivas: null (avisa en el log), no frena la venta", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const inactivas: DatosSucursales = {
      ...datos,
      sucursales: datos.sucursales.map((s) => ({ ...s, activa: false })),
    };
    expect(
      decidirSucursalDePedido(
        {
          entregaTipo: "envio",
          provincia: "misiones",
          ciudad: "Puerto Iguazú",
        },
        inactivas,
      ),
    ).toBeNull();
    expect(log).toHaveBeenCalled();
  });

  it("es determinista", () => {
    const e = {
      entregaTipo: "envio" as const,
      provincia: "misiones",
      ciudad: "Puerto Iguazú",
    };
    expect(decidirSucursalDePedido(e, datos)).toEqual(
      decidirSucursalDePedido(e, datos),
    );
  });
});

describe("localDeRetiro", () => {
  it("el local elegido manda; sin él, el de la zona si admite retiro, si no la predeterminada", () => {
    expect(localDeRetiro({ entregaTipo: "retiro", sucursalRetiro: "sede-b", provincia: "misiones" }, datos)).toBe("sede-b");
    expect(localDeRetiro({ entregaTipo: "retiro", provincia: "misiones" }, datos)).toBe("sede-a");
    expect(localDeRetiro({ entregaTipo: "retiro" }, datos)).toBe("sede-b");
    const zonaSinRetiro: DatosSucursales = {
      ...datos,
      sucursales: [suc("sede-a", { aceptaRetiro: false }), suc("sede-b", { orden: 2, predeterminada: true })],
    };
    expect(localDeRetiro({ entregaTipo: "retiro", provincia: "misiones" }, zonaSinRetiro)).toBe("sede-b");
  });

  it("envío, o ningún local que admita retiro: null", () => {
    expect(localDeRetiro({ entregaTipo: "envio", provincia: "misiones" }, datos)).toBeNull();
    expect(localDeRetiro({ entregaTipo: "retiro" }, { sucursales: [], zonas: [] })).toBeNull();
    const sinRetiro: DatosSucursales = {
      ...datos,
      sucursales: datos.sucursales.map((s) => ({ ...s, aceptaRetiro: false })),
    };
    expect(localDeRetiro({ entregaTipo: "retiro", provincia: "misiones" }, sinRetiro)).toBeNull();
  });
});

describe("mensajeSucursalPedido: trato de la marca", () => {
  const mensajes = [MENSAJE_SIN_RETIRO, MENSAJE_SIN_ENVIO, MENSAJE_SIN_RETIRO_PRODUCTOS, MENSAJE_SIN_STOCK, mensajeNoServible(1), mensajeNoServible(3)];

  it("usted: el mismo mensaje", () => {
    for (const m of mensajes) expect(mensajeSucursalPedido(m, textosDe("usted"))).toBe(m);
  });

  it("vos: sin marcas de usted", () => {
    const vos = mensajes.map((m) => mensajeSucursalPedido(m, textosDe("vos")));
    expect(vos.filter((t) => /\b(?:Seleccione|Revise|Quítelos|su|sus)\b/.test(t))).toEqual([]);
    expect(vos[3]).toBe("No hay disponibilidad de algunos productos para la sucursal que atiende tu pedido. Revisá el carrito.");
  });
});

describe("decidirSucursalDePedido con la tienda recortada (stock_solo_propio)", () => {
  const conFactura: DatosSucursales = {
    ...datos,
    zonas: [
      { id: "z1", provinciaClave: "misiones", sucursal: "sede-a", facturaSucursal: "sede-a" },
      { id: "z2", provinciaClave: "tucuman", sucursal: "sede-b", facturaSucursal: "sede-a" },
    ],
  };

  it("tienda de sede-b: envío a Misiones (zona de sede-a) sale de sede-b, sin factura ajena", () => {
    const r = decidirSucursalDePedido(
      { entregaTipo: "envio", provincia: "misiones", ciudad: "Puerto Iguazú" },
      recortarATienda(conFactura, { activo: true, propias: ["sede-b"] }),
    );
    expect(r?.sucursal).toBe("sede-b");
    expect(r?.regla).toMatchObject({ motivo: "predeterminada", regla: "zona:default", facturaSucursal: null });
  });

  it("tienda de sede-b: zona propia con factura de la otra tienda factura null", () => {
    const r = decidirSucursalDePedido(
      { entregaTipo: "envio", provincia: "tucuman", ciudad: "San Miguel" },
      recortarATienda(conFactura, { activo: true, propias: ["sede-b"] }),
    );
    expect(r?.regla).toMatchObject({ motivo: "zona", sucursalZona: "sede-b", facturaSucursal: null });
  });

  it("tienda de sede-a: su zona y su factura se respetan", () => {
    const r = decidirSucursalDePedido(
      { entregaTipo: "envio", provincia: "misiones", ciudad: "Puerto Iguazú" },
      recortarATienda(conFactura, { activo: true, propias: ["sede-a"] }),
    );
    expect(r?.sucursal).toBe("sede-a");
    expect(r?.regla).toMatchObject({ motivo: "zona", facturaSucursal: "sede-a" });
  });
});
