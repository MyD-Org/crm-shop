/**
 * Llamadas del navegador para las cuotas del formulario de pago (rebanada 4 de
 * `cuotas-en-el-formulario`, design D1/D2):
 *
 * - `consultarOpcionesCuotas`: `POST /api/pedidos/[id]/cuotas` (sin efectos) con el BIN de la tarjeta
 *   cargada (Mercado Pago) o su marca (Payway); el servidor junta las sin interés de la tienda con los
 *   planes de Mercado Pago.
 * - `asegurarCuotasDelPedido`: antes de cobrar, si la opción elegida pide otras cuotas que las que el
 *   pedido tiene congeladas (N sin interés, o 1 para el pago único, las con interés, el débito y la
 *   cuenta de Mercado Pago), UN `POST /api/pedidos/[id]/medio` con el total visto. Se omite si ya
 *   coincide. El cobro igual lo revalida el servidor.
 */
import type { OpcionesCuotasPedido } from "@/app/api/pedidos/[id]/cuotas/route";
import { avisoCuotasNoDisponibles, hayQueRecongelar } from "./cuotas-formulario";
import type { TextosCuotas } from "./cuotas-textos";
import type { OpcionCuotasPedido } from "./cuotas-pedido";
import { leerFormaCobro, type OpcionCobro } from "./pagos/opciones-cobro";
import { fetchConToken } from "./invitado-token-cliente";
import type { ElegirTexto } from "./registro";

export type { OpcionesCuotasPedido };

type Fetcher = (url: string, init: RequestInit & { body: string }) => Promise<Response>;

const sinConexion = (r: ElegirTexto) =>
  r("No pudimos conectarnos. Revise su conexión e inténtelo de nuevo.", "No pudimos conectarnos. Revisá tu conexión y probá de nuevo.");
const noSePudo = (r: ElegirTexto) =>
  r("No pudimos actualizar las cuotas de su pedido. Inténtelo de nuevo.", "No pudimos actualizar las cuotas de tu pedido. Probá de nuevo.");

/** Con qué tarjeta se consultan las cuotas: Mercado Pago manda el BIN; Payway, la marca (detectada o elegida). */
export interface ConsultaCuotas {
  bin?: string | null;
  marca?: string | null;
}

export async function consultarOpcionesCuotas(
  pedidoId: string,
  consulta: ConsultaCuotas,
  signal: AbortSignal,
  fetcher: Fetcher = fetchConToken,
): Promise<OpcionesCuotasPedido | null> {
  const res = await fetcher(`/api/pedidos/${encodeURIComponent(pedidoId)}/cuotas`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...(consulta.bin ? { bin: consulta.bin } : {}), ...(consulta.marca ? { marca: consulta.marca } : {}) }),
    signal,
  });
  if (!res.ok) return null;
  const json = (await res.json().catch(() => null)) as OpcionesCuotasPedido | null;
  return json && Array.isArray(json.opciones) ? json : null;
}

export type ResultadoAsegurar =
  | { ok: true; cambio: boolean; cuotas: number | null; total: number; formaCobro?: OpcionCobro | null }
  | { ok: false; error: string };


export async function asegurarCuotasDelPedido(a: {
  pedidoId: string;
  pagoMetodo: string;
  /** Cuotas en las que tiene que quedar el pedido (`pedidoCuotas` de la opción). */
  cuotas: number;
  /**
   * Total que el comprador vio para esa opción (con las opciones de respaldo, el del pedido): si el
   * servidor recotiza otro, no cambia nada (409). Obligatorio: nunca se recotiza a ciegas.
   */
  totalVisto: number;
  actual: { cuotas: number | null; total: number; formaCobro?: OpcionCobro | null };
  /**
   * Forma de pago que se va a cobrar (solo con un pedido que ya tiene forma congelada). Siempre viaja
   * en el POST: sin ella el servidor volvería a la forma por defecto del medio.
   */
  forma?: OpcionCobro | null;
  /** El trato de la marca (`useRegistro()`), para los errores que se arman acá. */
  r: ElegirTexto;
  fetcher?: Fetcher;
}): Promise<ResultadoAsegurar> {
  const forma = a.actual.formaCobro != null ? a.forma : undefined;
  if (!hayQueRecongelar(a.cuotas, a.actual.cuotas, forma, a.actual.formaCobro)) return { ok: true, cambio: false, ...a.actual };
  try {
    const res = await (a.fetcher ?? fetchConToken)(`/api/pedidos/${encodeURIComponent(a.pedidoId)}/medio`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pagoMetodo: a.pagoMetodo,
        cuotas: a.cuotas,
        ...(forma ? { forma } : {}),
        totalVisto: a.totalVisto,
      }),
    });
    const json = (await res.json().catch(() => null)) as {
      cuotas?: unknown;
      total?: unknown;
      formaCobro?: unknown;
      error?: unknown;
    } | null;
    if (!res.ok || !json) return { ok: false, error: typeof json?.error === "string" ? json.error : noSePudo(a.r) };
    return {
      ok: true,
      cambio: true,
      cuotas: typeof json.cuotas === "number" ? json.cuotas : null,
      total: typeof json.total === "number" ? json.total : a.totalVisto,
      ...(json.formaCobro !== undefined ? { formaCobro: leerFormaCobro(json.formaCobro) } : {}),
    };
  } catch {
    return { ok: false, error: sinConexion(a.r) };
  }
}

/**
 * `avisoCuotasNoDisponibles` (`lib/cuotas-formulario.ts`, en usted) con el trato de la marca: la misma
 * decisión de cuándo avisar, el texto de `textosCuotas(useRegistro())`.
 */
export function avisoCuotasNoDisponiblesCon(
  opciones: readonly OpcionCuotasPedido[],
  clave: string | null,
  marca: { id: string | null; nombre?: string } | null,
  t: TextosCuotas,
): string | null {
  if (!clave || !marca || avisoCuotasNoDisponibles(opciones, clave, marca) === null) return null;
  const [tipo, n] = clave.split("-");
  return t.formularioNoDisponible(Number(n), tipo === "sin_interes", marca.nombre ?? null);
}
