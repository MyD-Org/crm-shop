/**
 * Las opciones de envío de un carrito y cuál rige. Puro.
 *
 * `evaluarEnvio` resuelve, como siempre, «Envío rápido» y la regla de envío gratis; acá se le suman las tarifas de
 * los transportistas. Sin tarifas la evaluación vuelve INTACTA: con sólo «Envío rápido» nada cambia.
 */
import type { EnvioEvaluado } from "../envio";
import type { TarifasTransportista } from "./tarifas";
import type { Bulto, EntregaTransportista, SucursalTransportista } from "./tipos";

/** Una opción tal como la ve el comprador. No lleva cuenta, recargo ni ítem de Alegra. */
export interface OpcionEnvio {
  /** Estable: `zona:<slug>` o `<proveedor>:<servicio>:<entrega>`. */
  id: string;
  tipo: "zona" | "transportista";
  /** Id del transportista, para pedir sus sucursales; ausente en una opción por zona. */
  proveedor?: string;
  nombre: string;
  entrega: EntregaTransportista;
  /** Lo que paga (0 = gratis). */
  costo: number;
  /** Lo que sale sin el envío gratis. */
  precio: number;
  gratis: boolean;
  diasMin: number | null;
  diasMax: number | null;
}

/** El transportista elegido, con todo lo que congela el pedido. No sale del servidor. */
export interface TransporteElegido {
  metodoId: string;
  slug: string;
  proveedor: string;
  cuenta: string;
  servicio: string;
  entrega: EntregaTransportista;
  nombre: string;
  tarifa: number;
  precio: number;
  diasMin: number | null;
  diasMax: number | null;
  sucursal: SucursalTransportista | null;
  bulto: Bulto;
  alegra: { itemId: string | null; ivaPct: number };
}

export interface EnvioConOpciones extends EnvioEvaluado {
  opciones?: OpcionEnvio[];
  /** La que rige (`costo`, `gratis`). null = ninguna todavía: falta ubicar la dirección o elegir. */
  opcionId?: string | null;
  transporte?: TransporteElegido;
}

/** Tarifa + recargo del comercio, redondeado hacia arriba al peso. */
export function precioConRecargo(tarifa: number, recargoPct: number, recargoFijo: number): number {
  return Math.ceil(Number((tarifa * (1 + recargoPct / 100) + recargoFijo).toFixed(2)));
}

interface Candidata {
  orden: number;
  opcion: OpcionEnvio;
  transporte?: TransporteElegido;
  gratisAplica: boolean;
}

export function conOpciones(
  base: EnvioEvaluado,
  a: {
    transportes: readonly TarifasTransportista[];
    opcionId: string | null;
    /** Orden del método por zona que resolvió `base`. */
    ordenZona: number;
    /** La regla de envío gratis de la tienda sola, sin métodos, y si la dio una regla por localidad. */
    gratisTienda: boolean;
    gratisPorLocalidad: boolean;
    gratisCupon: boolean;
  },
): EnvioConOpciones {
  if (!base.disponible || a.transportes.length === 0) return base;

  const deTransportistas: Candidata[] = a.transportes.flatMap(({ transportista: t, tarifas, sucursal, bulto }) =>
    tarifas
      .map((x): Candidata => {
        const precio = precioConRecargo(x.precio, t.recargoPct, t.recargoFijo);
        const comun = { nombre: x.nombre, entrega: x.entrega, precio, diasMin: x.diasMin, diasMax: x.diasMax };
        return {
          orden: t.orden,
          gratisAplica: t.gratisAplica,
          opcion: { id: `${t.proveedor}:${x.servicio}:${x.entrega}`, tipo: "transportista", proveedor: t.proveedor, ...comun, costo: precio, gratis: false },
          transporte: {
            ...comun,
            metodoId: t.metodoId,
            slug: t.slug,
            proveedor: t.proveedor,
            cuenta: t.cuenta,
            servicio: x.servicio,
            tarifa: x.precio,
            sucursal: x.entrega === "sucursal" ? sucursal : null,
            bulto,
            alegra: t.alegra,
          },
        };
      })
      .sort((x, y) => x.opcion.precio - y.opcion.precio),
  );
  // Envío gratis: sólo la más barata de los transportistas sale sin cargo; las demás se cobran enteras. Una regla
  // por localidad cumplida vale aunque el método tenga el gratis apagado (igual que en «Envío rápido»).
  const conGratis = deTransportistas.filter((c) => a.gratisPorLocalidad || (c.gratisAplica && (a.gratisTienda || a.gratisCupon)));
  if (conGratis.length > 0) {
    const barata = conGratis.reduce((m, c) => (c.opcion.precio < m.opcion.precio ? c : m));
    barata.opcion = { ...barata.opcion, gratis: true, costo: 0 };
  }

  const m = base.metodo;
  const deZona: Candidata[] = m
    ? [
        {
          orden: a.ordenZona,
          gratisAplica: true,
          opcion: { id: `zona:${m.slug}`, tipo: "zona", nombre: m.nombre, entrega: "domicilio", costo: base.costo ?? 0, precio: m.precio, gratis: base.gratis, diasMin: null, diasMax: null },
        },
      ]
    : [];
  // `sort` es estable: a igual orden, la zona primero y cada transportista de menor a mayor precio.
  const todas = [...deZona, ...deTransportistas].sort((x, y) => x.orden - y.orden);
  const opciones = todas.map((c) => c.opcion);
  const pedida = todas.find((c) => c.opcion.id === a.opcionId);

  // La localidad tiene «Envío rápido» y falta ubicar la dirección: no se elige por el comprador.
  if (base.sinUbicar && !pedida) return { ...base, opciones, opcionId: null };

  const elegida = pedida ?? todas[0];
  if (!elegida.transporte) return { ...base, opciones, opcionId: elegida.opcion.id };
  const { metodo: _metodo, sinUbicar: _sinUbicar, ...resto } = base;
  void _metodo;
  void _sinUbicar;
  return {
    ...resto,
    gratis: elegida.opcion.gratis,
    aCoordinar: false,
    motivo: null,
    costo: elegida.opcion.costo,
    opciones,
    opcionId: elegida.opcion.id,
    transporte: elegida.transporte,
  };
}
