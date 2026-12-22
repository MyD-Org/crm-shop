import type { TarifasTransportista } from "@/lib/envios/tarifas";
import type { TransportistaTienda } from "@/lib/envios/repo";
import type { Tarifa } from "@/lib/envios/tipos";

/** Transportista de prueba (valores inventados). */
export const transportistaDePrueba = (extra: Partial<TransportistaTienda> = {}): TransportistaTienda => ({
  metodoId: "00000000-0000-4000-8000-000000000001",
  slug: "correo-argentino-mdp",
  nombre: "Correo Argentino",
  proveedor: "correo-argentino",
  cuenta: "mdp",
  cpOrigen: "7600",
  orden: 10,
  gratisAplica: true,
  servicios: ["CP"],
  entregas: ["domicilio", "sucursal"],
  recargoPct: 0,
  recargoFijo: 0,
  alegra: { itemId: "55", ivaPct: 21 },
  ...extra,
});

const tarifa = (entrega: Tarifa["entrega"], precio: number): Tarifa => ({
  servicio: "CP",
  entrega,
  nombre: "Correo Argentino Clásico",
  precio,
  diasMin: 2,
  diasMax: 5,
  validoHasta: null,
});

/** Domicilio $ 12.000 y sucursal $ 9.800. */
export const tarifasDePrueba = (extra: Partial<TarifasTransportista> = {}): TarifasTransportista => ({
  transportista: transportistaDePrueba(),
  bulto: { pesoG: 1200, altoCm: 20, anchoCm: 20, largoCm: 30, estimado: true },
  tarifas: [tarifa("domicilio", 12_000), tarifa("sucursal", 9_800)],
  sucursal: null,
  ...extra,
});
