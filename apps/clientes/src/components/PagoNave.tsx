"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, RadioGroup } from "@myd-org/ui";
import { fetchConToken } from "@/lib/invitado-token-cliente";
import { fmtPrecio } from "@/lib/format";
import { useMarca } from "@/components/MarcaProvider";
import { textosDe } from "@/lib/registro";
import { asegurarCuotasDelPedido } from "@/lib/checkout-cuotas-cliente";
import { opcionesDeRespaldo, type EleccionCuotas } from "@/lib/cuotas-formulario";
import type { OpcionCuotasPedido } from "@/lib/cuotas-pedido";
import type { FormaPrecio } from "@/lib/pagos/opciones-cobro";
import { useOpcionesCuotas } from "@/components/checkout/useOpcionesCuotas";
import { PagoEnConfirmacion } from "@/components/PagoEnConfirmacion";
import { NaveEmbebido, type DatosNaveEmbebido } from "./NaveEmbebido";

/**
 * Pago con Nave (Banco Galicia / Naranja X), cobro por REDIRECCIÓN (change `cobro-nave`, rebanada R3).
 *
 * El comprador elige acá el plan, que fija el precio del pedido: «1 pago» (lista de pago único del medio)
 * o las cuotas sin interés con Galicia que tenga el medio (lista de cuotas, respetando el monto mínimo: el
 * servidor sólo devuelve las que alcanzan). Antes de ir, el pedido queda en esas cuotas con el total visto
 * (`asegurarCuotasDelPedido`, el mismo `POST /medio` que Payway); después `POST /api/pagos/nave` abre la
 * intención de pago y el navegador va a Nave con navegación de nivel superior (sin iframe ni SDK). En Nave
 * se elige de nuevo el plan: si no coincide con el elegido acá, el pago se toma igual y el comercio lo revisa.
 *
 * La card elegida en el paso Pago (`orders.forma_cobro`) acota los planes, porque cada forma se cobra en
 * otro punto de venta de Nave: débito y crédito en 1 pago, sólo «1 pago» (sin consultar cuotas: se abre
 * solo); crédito en cuotas, sólo las cuotas sin interés (sin ellas, un aviso para volver a elegir). Sin
 * forma (pedido anterior), 1 pago y cuotas como antes.
 *
 * Con llave pública en la cuenta, el servidor devuelve además `embebido` y el cobro se hace en la página
 * con el SDK de Nave (`NaveEmbebido`); la redirección queda como alternativa si el SDK no funciona.
 *
 * Al volver (`/checkout?pedido=<id>&pago=nave`) el estado sale del sondeo, que consulta a Nave por la
 * intención del pedido: nunca de parámetros de la URL.
 *
 * Textos neutros (sin trato) salvo los que vienen de los helpers compartidos, que ya usan el de la marca.
 */

/** ¿La forma del pedido se cobra en 1 pago (débito, crédito en 1 pago)? Entonces no hay cuotas que consultar. */
export function formaDeUnPagoNave(forma: FormaPrecio | null | undefined): boolean {
  return forma === "debito" || forma === "credito_1pago";
}

/**
 * Planes que se ofrecen para Nave: 1 pago y las sin interés (Nave no informa cuotas con interés al elegir),
 * acotados por la forma del pedido: crédito en cuotas, sólo 2 o más cuotas; débito y crédito en 1 pago,
 * sólo 1 pago. Sin forma, todos.
 */
export function planesNave(opciones: readonly OpcionCuotasPedido[], forma: FormaPrecio | null = null): OpcionCuotasPedido[] {
  return opciones
    .filter((o) => o.tipo === "un_pago" || o.tipo === "sin_interes")
    .filter((o) => (forma === "credito" ? o.cuotas >= 2 : formaDeUnPagoNave(forma) ? o.cuotas === 1 : true))
    .sort((a, b) => a.cuotas - b.cuotas);
}

/**
 * Planes de respaldo (sin respuesta del servidor, o sin consultar): lo que el pedido ya tiene congelado,
 * que el cobro acepta tal cual, si corresponde a la forma. Débito y crédito en 1 pago: siempre 1 pago por
 * el total. Crédito en cuotas congelado en 1 pago: ninguno (no hay qué cobrar en el punto de venta de cuotas).
 */
export function planesDeRespaldoNave(
  actual: { cuotas: number | null; total: number },
  forma: FormaPrecio | null = null,
): OpcionCuotasPedido[] {
  if (formaDeUnPagoNave(forma)) return opcionesDeRespaldo({ cuotas: 1, total: actual.total });
  return planesNave(opcionesDeRespaldo(actual), forma);
}

/** Aviso de crédito en cuotas sin cuotas para el total (neutro): el 1 pago es otra card. */
export const AVISO_SIN_CUOTAS_NAVE =
  "No hay cuotas sin interés para este total. Para pagar en 1 pago, usar «Cambiar medio de pago» y elegir «Crédito en 1 pago».";

/** El plan con el que arranca la elección: el congelado en el pedido; si ya no se ofrece, el primero. */
export function planInicialNave(planes: readonly OpcionCuotasPedido[], cuotasPedido: number | null): OpcionCuotasPedido | null {
  const n = cuotasPedido ?? 1;
  return planes.find((o) => o.pedidoCuotas === n) ?? planes[0] ?? null;
}

/** Título y detalle de un plan (neutros). */
export function textoPlanNave(o: OpcionCuotasPedido): { label: string; description: string } {
  if (o.cuotas <= 1) return { label: "1 pago", description: fmtPrecio(o.total) };
  return {
    label: `${o.cuotas} cuotas sin interés con Galicia`,
    description: `${o.cuotas} cuotas de ${fmtPrecio(o.montoCuota)} · Total ${fmtPrecio(o.total)}`,
  };
}

const ACLARACION_GALICIA =
  "Cuotas sin interés solo con tarjetas de crédito del Banco Galicia. Con otra tarjeta, el pago se toma igual y el comercio lo revisa.";

/** Presentación: la elección del plan y el botón. Sin efectos (se prueba con HTML estático). */
export function PlanesNave({
  planes,
  clave,
  onElegir,
  onIr,
  yendo,
  error,
}: {
  planes: readonly OpcionCuotasPedido[];
  clave: string | null;
  onElegir: (clave: string) => void;
  onIr: () => void;
  yendo: boolean;
  error: string | null;
}) {
  const conCuotas = planes.some((o) => o.cuotas > 1);
  if (planes.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="warning">{AVISO_SIN_CUOTAS_NAVE}</Alert>
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <RadioGroup
        legend="Plan de pago"
        options={planes.map((o) => ({ value: o.clave, ...textoPlanNave(o), disabled: yendo }))}
        value={clave ?? undefined}
        onValueChange={onElegir}
        disabled={yendo}
      />
      {conCuotas && <p className="text-sm text-muted">{ACLARACION_GALICIA}</p>}
      <p className="text-sm text-muted">
        El pago se hace con Nave (tarjeta, QR o MODO).
        {conCuotas && " En Nave se eligen de nuevo las cuotas: deben ser las mismas que las elegidas acá."}
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button onClick={onIr} loading={yendo} disabled={yendo || !clave}>
        {yendo ? "Abriendo el pago…" : "Continuar al pago"}
      </Button>
    </div>
  );
}

type Fase =
  | { fase: "eligiendo"; error?: string }
  | { fase: "yendo" }
  | { fase: "embebido"; datos: DatosNaveEmbebido; redireccion: string | null }
  | { fase: "pendiente" }
  | { fase: "pagado" };

/** `embebido` de la respuesta de `POST /api/pagos/nave`, o null si no viene completo. */
export function embebidoDeRespuesta(v: unknown): DatosNaveEmbebido | null {
  const e = v as Partial<DatosNaveEmbebido> | null | undefined;
  if (!e || typeof e.paymentRequestId !== "string" || typeof e.publicKey !== "string") return null;
  if (e.entorno !== "sandbox" && e.entorno !== "produccion") return null;
  return { paymentRequestId: e.paymentRequestId, publicKey: e.publicKey, entorno: e.entorno };
}

export function PagoNave({
  pedidoId,
  numero,
  monto,
  pagoMetodo,
  cuotasPedido,
  formaCobroPedido = null,
  onEleccionCuotas,
  onPedidoActualizado,
  onPagado,
  onRechazado,
  onConfirmacionAgotada,
  iniciarEnConfirmacion = false,
}: {
  pedidoId: string;
  numero: string;
  /** Total congelado del pedido. */
  monto: number;
  /** Medio del pedido (slug): va en el `POST /medio` que re-congela las cuotas. */
  pagoMetodo: string;
  cuotasPedido: number | null;
  /** Forma congelada en el pedido (la card del paso Pago): acota los planes. null = pedido sin forma. */
  formaCobroPedido?: FormaPrecio | null;
  /** Lo elegido, para el resumen lateral (null al salir). */
  onEleccionCuotas?: (e: EleccionCuotas | null) => void;
  onPedidoActualizado?: (p: { cuotas: number | null; total: number }) => void;
  onPagado: () => void;
  onRechazado?: () => void;
  onConfirmacionAgotada?: () => void;
  /** Vuelve de Nave con el cobro sin resolver: arranca en «Estamos confirmando su pago» (sondeo). */
  iniciarEnConfirmacion?: boolean;
}) {
  const r = textosDe(useMarca().registro);
  const [estado, setEstado] = useState<Fase>(iniciarEnConfirmacion ? { fase: "pendiente" } : { fase: "eligiendo" });
  const forma = formaCobroPedido ?? null;
  // Débito y crédito en 1 pago no tienen cuotas (el servidor respondería 400): no se consultan.
  const consultar = (estado.fase === "eligiendo" || estado.fase === "yendo") && !formaDeUnPagoNave(forma);
  // Sin tarjeta: Nave no sabe la marca hasta que el comprador paga. Las sin interés salen sin restricción.
  const cuotas = useOpcionesCuotas(pedidoId, {}, consultar);
  const precioUnPago = cuotas.datos?.precioUnPago ?? monto;
  const planes = useMemo(() => {
    const desdeServidor = cuotas.datos && !formaDeUnPagoNave(forma) ? planesNave(cuotas.datos.opciones, forma) : [];
    // Sin respuesta del servidor queda lo que el pedido ya tiene congelado, que el cobro acepta tal cual.
    return desdeServidor.length > 0 ? desdeServidor : planesDeRespaldoNave({ cuotas: cuotasPedido, total: monto }, forma);
  }, [cuotas.datos, cuotasPedido, monto, forma]);
  const [clave, setClave] = useState<string | null>(null);
  const elegida = planes.find((o) => o.clave === clave) ?? planInicialNave(planes, cuotasPedido);

  useEffect(() => {
    onEleccionCuotas?.(elegida ? { opcion: elegida, precioUnPago } : null);
  }, [elegida, precioUnPago, onEleccionCuotas]);
  useEffect(() => () => onEleccionCuotas?.(null), [onEleccionCuotas]);

  // Volver con «atrás» desde Nave restaura la página de la memoria del navegador (bfcache) con el botón
  // todavía en «Abriendo Nave…»: se la devuelve a la elección.
  useEffect(() => {
    const alVolver = (e: PageTransitionEvent) => {
      if (e.persisted) setEstado((s) => (s.fase === "yendo" ? { fase: "eligiendo" } : s));
    };
    window.addEventListener("pageshow", alVolver);
    return () => window.removeEventListener("pageshow", alVolver);
  }, []);

  // Con un solo plan no hay nada que elegir: el pago se abre solo, una vez. Si falla, queda el botón.
  const unSoloPlan = !cuotas.cargando && planes.length === 1;
  const abrioSolo = useRef(false);

  const noSeInicio = r(
    "No se pudo iniciar el pago. Inténtelo de nuevo en unos minutos.",
    "No se pudo iniciar el pago. Intentá de nuevo en unos minutos.",
  );

  async function irANave() {
    if (!elegida) return;
    setEstado({ fase: "yendo" });
    const asegurado = await asegurarCuotasDelPedido({
      pedidoId,
      pagoMetodo,
      cuotas: elegida.pedidoCuotas,
      // El total que se ve: si el servidor recotiza otro, no cambia nada (409) y se vuelve a pedir las opciones.
      totalVisto: elegida.total,
      actual: { cuotas: cuotasPedido, total: monto, formaCobro: forma },
      // La forma congelada viaja siempre: sin ella el servidor volvería a la de por defecto del medio.
      forma,
      r,
    });
    if (!asegurado.ok) {
      cuotas.recargar();
      setEstado({ fase: "eligiendo", error: asegurado.error });
      return;
    }
    if (asegurado.cambio) onPedidoActualizado?.({ cuotas: asegurado.cuotas, total: asegurado.total });
    try {
      const res = await fetchConToken("/api/pagos/nave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pedidoId }),
        signal: AbortSignal.timeout(30_000),
      });
      const json = (await res.json().catch(() => ({}))) as {
        estado?: string;
        redireccion?: string;
        embebido?: unknown;
        error?: string;
      };
      if (res.ok && json.estado === "pagado") {
        setEstado({ fase: "pagado" });
        onPagado();
        return;
      }
      const embebido = res.ok ? embebidoDeRespuesta(json.embebido) : null;
      if (embebido) {
        setEstado({ fase: "embebido", datos: embebido, redireccion: typeof json.redireccion === "string" ? json.redireccion : null });
        return;
      }
      if (res.ok && typeof json.redireccion === "string") {
        // Sigue «yendo» hasta que el navegador cambie de página.
        window.location.assign(json.redireccion);
        return;
      }
      setEstado({ fase: "eligiendo", error: json.error ?? noSeInicio });
    } catch {
      setEstado({ fase: "eligiendo", error: noSeInicio });
    }
  }

  useEffect(() => {
    if (!unSoloPlan || abrioSolo.current || estado.fase !== "eligiendo" || estado.error) return;
    abrioSolo.current = true;
    void irANave();
    // irANave lee el estado del render actual; sólo importa disparar una vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unSoloPlan, estado]);

  if (estado.fase === "pagado") {
    return (
      <div className="rounded-xl border border-success/30 bg-success/5 p-5 text-center">
        <p className="text-sm font-bold text-text">Pago acreditado</p>
        <p className="mt-1 text-sm text-muted">Pago recibido para el pedido {numero}.</p>
      </div>
    );
  }

  if (estado.fase === "embebido") {
    return (
      <NaveEmbebido
        datos={estado.datos}
        redireccion={estado.redireccion}
        onAprobado={() => setEstado({ fase: "pendiente" })}
        onCambiarPlan={unSoloPlan ? undefined : () => setEstado({ fase: "eligiendo" })}
      />
    );
  }

  if (estado.fase === "pendiente") {
    return (
      <PagoEnConfirmacion
        pedidoId={pedidoId}
        onAgotado={onConfirmacionAgotada}
        onPagado={() => {
          setEstado({ fase: "pagado" });
          onPagado();
        }}
        onRechazado={(mensaje) => {
          // Rechazado o sin pagar: se vuelve a elegir y a ir (lo que cancela la intención anterior).
          setEstado({ fase: "eligiendo", error: mensaje });
          onRechazado?.();
        }}
      />
    );
  }

  // Crédito en cuotas: hasta que lleguen las cuotas no hay plan (el respaldo de un pedido en 1 pago es vacío).
  if (planes.length === 0 && (cuotas.cargando || cuotas.error)) {
    return cuotas.cargando ? (
      <p className="text-sm text-muted">Cargando las cuotas…</p>
    ) : (
      <div className="flex flex-col gap-3">
        <Alert tone="danger">
          {r("No se pudieron cargar las cuotas. Inténtelo de nuevo.", "No se pudieron cargar las cuotas. Probá de nuevo.")}
        </Alert>
        <Button variant="secondary" onClick={cuotas.recargar}>
          Reintentar
        </Button>
      </div>
    );
  }

  return (
    <PlanesNave
      planes={planes}
      clave={elegida?.clave ?? null}
      onElegir={setClave}
      onIr={irANave}
      yendo={estado.fase === "yendo"}
      error={estado.fase === "eligiendo" ? (estado.error ?? null) : null}
    />
  );
}
