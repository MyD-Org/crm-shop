import { NextResponse } from "next/server";
import { HEADER_TOKEN_PEDIDO } from "@/lib/invitado-acceso";
import { clienteDe, resolverPrincipal } from "@/lib/invitado-respuesta";
import {
  VENTANA_PAGO_MS,
  cerrarIntentoSinPago,
  detalleCredencialesRechazadas,
  fijarReferenciaIntento,
  getPedidoParaPago,
  motivoNoCobrable,
  registrarErrorIntento,
  reservarIntento,
  type IntentoAbierto,
  type PedidoParaPago,
} from "@/lib/pedidos";
import { esCredencialRechazada, mensajesRechazo, type DatosPago, type ProveedorPago } from "@/lib/pagos/tipos";
import { errorDeCatch } from "@/lib/pagos/detalle-proveedor";
import { proveedorPago, rasgosProcesador } from "@/lib/pagos";
import { hayCuentaConfigurada } from "@/lib/pagos/credenciales";
import { candidatasDelPedido, cuentaParaCobrar, proveedorDeIntento } from "@/lib/pagos/cuentas-sucursales";
import { conciliarIntento } from "@/lib/pagos/conciliar-intento";
import { resolverIntentoAbierto } from "@/lib/pagos/intento-abierto";
import { procesadorDeMedio } from "@/lib/medios-pago";
import { leerMediosPagoTolerante } from "@/lib/medios-pago-repo";
import { permitirAsync } from "@/lib/rate-limit";
import { getMarca } from "@/lib/marca";
import { descripcionPedido } from "@/lib/marca-base";
import { textosDe, type ElegirTexto } from "@/lib/registro";
import { textosRevalidacion } from "@/lib/revalidacion-textos";
import type { IntencionCobro } from "@/lib/pagos/cuotas-validacion";
import { motivoCuotasDeForma } from "@/lib/pagos/forma-cobro";
import { tipoDeForma } from "@/lib/pagos/opciones-cobro";
import { hayCreditoEnUnPago } from "@/lib/lista-medio";

/** Mismo techo que el cobro con tarjeta (`cobrar.ts`): comparten la clave `pago:<principal>`. */
const MAX_INTENTOS = 10;
const VENTANA_MS = 5 * 60_000;
/** Tope de la intención de pago (decisión de la usuaria: 1 hora). */
const DURACION_MAX_SEG = 3600;
/** Con menos que esto de ventana del pedido no se abre una intención: el comprador no llegaría a pagar. */
const DURACION_MIN_SEG = 300;
/** Cuentas que se prueban en un mismo request si el procesador rechaza credenciales (sucursales ≪ esto). */
const MAX_CUENTAS = 5;
/** Medio del intento: el comprador paga en el sitio del procesador. */
const MEDIO_INTENTO = "redireccion";

const SIN_CACHE = { "Cache-Control": "no-store" };

function textos(r: ElegirTexto) {
  return {
    noCobrable: r(
      "Este pedido ya no se puede pagar en línea. Si todavía desea la compra, genere un pedido nuevo desde el carrito.",
      "Este pedido ya no se puede pagar en línea. Si todavía querés la compra, armá un pedido nuevo desde el carrito.",
    ),
    medioNoDisponible: r(
      "El medio de pago no está disponible por el momento. Seleccione otro medio de pago o inténtelo nuevamente más tarde.",
      "El medio de pago no está disponible por el momento. Elegí otro medio de pago o probá de nuevo más tarde.",
    ),
    demasiadosIntentos: r("Demasiados intentos de pago. Espere unos minutos.", "Demasiados intentos de pago. Esperá unos minutos."),
    pagoEnProceso: r(
      "Ya hay un pago en proceso para este pedido. Espere unos minutos a que se confirme antes de intentarlo de nuevo.",
      "Ya hay un pago en proceso para este pedido. Esperá unos minutos a que se confirme antes de volver a intentar.",
    ),
    noSeInicio: r(
      "No se pudo iniciar el pago. Inténtelo de nuevo en unos minutos.",
      "No se pudo iniciar el pago. Intentá de nuevo en unos minutos.",
    ),
    inconvenienteTecnico: r(
      "No pudimos procesar el pago por un inconveniente técnico. Inténtelo nuevamente en unos minutos o elija otro medio de pago.",
      "No pudimos procesar el pago por un inconveniente técnico. Probá de nuevo en unos minutos o elegí otro medio de pago.",
    ),
    cuotasDistintas: mensajesRechazo(r).cuotas_distintas,
    revalidacion: textosRevalidacion(r),
  };
}

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: SIN_CACHE });

/** ¿La URL a la que se manda al comprador es https y bien formada? (el host lo valida el adaptador). */
function redireccionSegura(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

/** Adónde vuelve el comprador: el checkout del pedido. El invitado lleva su token (`t`) por si vuelve a otro navegador. */
function urlRetorno(origen: string, pedidoId: string, procesadorId: string, token?: string | null): string {
  const base = `${origen}/checkout?pedido=${encodeURIComponent(pedidoId)}&pago=${encodeURIComponent(procesadorId)}`;
  return token ? `${base}&t=${encodeURIComponent(token)}` : base;
}

/** Cuotas congeladas válidas para el medio: 1 pago (o sin dato) o una condición de cuotas del medio. */
function cuotasDelPedido(pedido: PedidoParaPago, condiciones: readonly { cuotas: number }[] | undefined): number | null {
  const cuotas = pedido.cuotas ?? 1;
  if (cuotas === 1) return 1;
  return condiciones?.some((c) => c.cuotas === cuotas) ? cuotas : null;
}

/**
 * ¿El intento abierto se puede seguir pagando tal cual? Sólo si es del mismo cobro (mismo total y cuotas) y
 * el procesador dice que su último pago se rechazó y la intención sigue vigente. Registra lo que consultó,
 * así un pago aprobado después de un rechazo se acredita acá. null = no se puede volver: se resuelve como
 * cualquier intento abierto (`resolverIntentoAbierto`), también si el procesador no responde.
 */
async function volverALaMisma(
  pedidoId: string,
  abierto: IntentoAbierto,
  proveedor: ProveedorPago,
  intencion: IntencionCobro,
): Promise<"pagado" | { redireccion: string } | null> {
  if (!abierto.referencia || abierto.proveedor !== proveedor.id) return null;
  if (abierto.totalEsperado !== intencion.totalEsperado || abierto.cuotasSolicitadas !== intencion.cuotas) return null;
  try {
    const { estado } = await conciliarIntento(proveedor, {
      orderId: pedidoId,
      referencia: abierto.referencia,
      creadoEn: abierto.creadoEn,
    });
    if (estado.estado === "pagado") return "pagado";
    return estado.rechazoReintentable && redireccionSegura(estado.redireccion) ? { redireccion: estado.redireccion } : null;
  } catch (err) {
    console.warn(`[pagos] pedido=${pedidoId}: no se pudo consultar el intento abierto ${abierto.referencia}:`, err);
    return null;
  }
}

/**
 * Cobro de un procesador con redirección (Nave): el comprador no carga la tarjeta en la tienda. Reserva
 * el intento con la intención congelada (cuotas del pedido, total, sin interés), crea la intención de
 * pago en el procesador, fija su referencia en el intento y devuelve la URL a la que el navegador lleva
 * al comprador (`{ estado: "pendiente", redireccion }`). El cobro lo registran el webhook, el sondeo de
 * la vuelta (`/checkout?pedido=<id>&pago=<procesador>`) o la conciliación, siempre consultando al
 * procesador por la referencia del intento (nunca por parámetros de la URL).
 *
 * Monto y cuotas salen SIEMPRE del pedido persistido, nunca del body. La intención vive lo que le queda
 * al pedido para pagarse, con un tope de 1 hora. Si algo falla antes de entregar la URL, el intento se
 * cierra sin pago (el comprador nunca recibió la URL, así que esa intención no se puede pagar).
 */
export async function iniciarCobroConRedireccion(procesadorId: string, req: Request): Promise<Response> {
  let leidos: ReturnType<typeof textos> | null = null;
  const t = async () => (leidos ??= textos(textosDe((await getMarca()).registro)));
  const rasgos = rasgosProcesador(procesadorId);
  if (!rasgos?.conRedireccion) return json({ error: "No encontrado" }, 404);

  let pedidoId = "";
  let cuerpoValido = true;
  try {
    const body = (await req.json()) as { pedidoId?: unknown };
    pedidoId = typeof body?.pedidoId === "string" ? body.pedidoId.trim().slice(0, 60) : "";
  } catch {
    cuerpoValido = false;
  }

  const resolucion = await resolverPrincipal(req, pedidoId || null, SIN_CACHE);
  if ("respuesta" in resolucion) return resolucion.respuesta;
  const { principal } = resolucion;

  if (!hayCuentaConfigurada(procesadorId)) {
    return json({ error: (await t()).medioNoDisponible, motivo: "procesador_no_configurado" }, 409);
  }
  if (!(await permitirAsync(`pago:${principal.clave}`, MAX_INTENTOS, VENTANA_MS))) {
    return json({ error: (await t()).demasiadosIntentos }, 429);
  }
  if (!cuerpoValido) return json({ error: "Body inválido" }, 400);
  if (!pedidoId) return json({ error: "Falta el pedido." }, 400);

  // Ownership: un pedido ajeno vuelve null. Un pedido de otro medio, el mismo 404.
  const pedido = await getPedidoParaPago(pedidoId, principal.dueno);
  if (!pedido || procesadorDeMedio(pedido.pagoMetodo) !== procesadorId) {
    return json({ error: "No encontramos ese pedido." }, 404);
  }
  if (pedido.pagoEstado === "pagado") return json({ estado: "pagado", yaEstaba: true });

  const ahora = Date.now();
  const restanteSeg = Math.floor((pedido.creadoEn.getTime() + VENTANA_PAGO_MS - ahora) / 1000);
  if (motivoNoCobrable(pedido, ahora) || restanteSeg < DURACION_MIN_SEG) {
    return json({ error: (await t()).noCobrable, motivo: "pedido_no_cobrable" }, 409);
  }
  const venceEnSeg = Math.min(DURACION_MAX_SEG, restanteSeg);

  // Las cuotas congeladas tienen que seguir siendo una condición del medio (rige lo último del admin).
  const medios = await leerMediosPagoTolerante();
  const medioDelPedido = medios.find((m) => m.slug === pedido.pagoMetodo);
  const cuotas = cuotasDelPedido(pedido, medioDelPedido?.condicionesCuotas);
  if (cuotas === null) {
    return json({ error: (await t()).cuotasDistintas, motivo: "cuotas_distintas" }, 409);
  }
  // Y tienen que corresponder a la forma congelada: crédito en 1 pago y débito en 1 cuota; crédito en
  // cuotas con split en 2 o más (en Nave cada uno va a otro punto de venta).
  const forma = pedido.formaCobro ?? null;
  if (forma) {
    const split = medioDelPedido ? hayCreditoEnUnPago(medioDelPedido) : false;
    if (motivoCuotasDeForma(forma, split, cuotas) || (tipoDeForma(forma) !== "credito" && cuotas !== 1)) {
      return json({ error: (await t()).cuotasDistintas, motivo: "cuotas_distintas" }, 409);
    }
  }
  const intencion: IntencionCobro = { cuotas, totalEsperado: pedido.total, conInteres: false };

  const marca = await getMarca();
  const origen = new URL(req.url).origin;
  const cliente = clienteDe(principal);
  const email = pedido.clienteEmail ?? cliente?.email ?? (principal.tipo === "cuenta" ? principal.identidad.email : undefined);
  const comprador: NonNullable<DatosPago["comprador"]> = {
    id:
      principal.tipo === "invitado"
        ? `inv-${pedido.id}`
        : (principal.identidad.clerkUserId ?? cliente?.codigocliente ?? `cli-${pedido.id}`),
    ...(pedido.contactoNombre ? { nombre: pedido.contactoNombre } : {}),
    ...(email ? { email } : {}),
    ...(pedido.contactoTelefono ? { telefono: pedido.contactoTelefono } : {}),
    ...((pedido.facturacionTipoDoc === "DNI" || pedido.facturacionTipoDoc === "CUIT") && pedido.facturacionNroDoc
      ? { tipoDoc: pedido.facturacionTipoDoc, nroDoc: pedido.facturacionNroDoc }
      : {}),
  };
  const retorno = urlRetorno(
    origen,
    pedido.id,
    procesadorId,
    principal.tipo === "invitado" ? req.headers.get(HEADER_TOKEN_PEDIDO) : null,
  );

  for (let vuelta = 0; vuelta < MAX_CUENTAS; vuelta++) {
    const elegida = await cuentaParaCobrar(procesadorId, pedido);
    const proveedor = elegida.ok ? proveedorPago(procesadorId, elegida.cuenta) : null;
    if (!elegida.ok || !proveedor) {
      const { candidatas } = await candidatasDelPedido(procesadorId, pedido);
      const configuradas = candidatas.filter((c) => c.configurada);
      if (configuradas.length > 0 && configuradas.every((c) => c.rechazada)) {
        console.error(`[pagos] cuenta_rechazada procesador=${procesadorId} pedido=${pedido.id}: ninguna cuenta disponible`);
        return json({ error: (await t()).inconvenienteTecnico, motivo: "cuentas_rechazadas" }, 502);
      }
      console.error(`[/api/pagos/${procesadorId}] pedido=${pedido.id}: ninguna cuenta de las sucursales tiene credenciales`);
      return json({ error: (await t()).medioNoDisponible, motivo: "procesador_no_configurado" }, 409);
    }
    if (elegida.fallback) {
      console.warn(
        `[pagos] cobro con otra cuenta procesador=${procesadorId} pedido=${pedido.id} prevista=${elegida.prevista} cuenta=${elegida.cuenta}`,
      );
    }
    const cuentas = { cuenta: elegida.cuenta, cuentaPrevista: elegida.prevista };
    // La cuenta del pedido tiene que poder cobrar la forma (Nave: crédito en cuotas solo con su punto de
    // venta de cuotas). Si no, falla cerrado: sin reservar el intento ni llamar al procesador.
    if (proveedor.admiteForma && !proveedor.admiteForma(forma, cuotas)) {
      console.error(
        `[/api/pagos/${procesadorId}] pedido=${pedido.id} cuenta=${elegida.cuenta}: la cuenta no cobra la forma ${forma ?? "sin forma"} en ${cuotas} cuotas`,
      );
      return json({ error: (await t()).medioNoDisponible, motivo: "forma_no_disponible" }, 409);
    }

    // Un intento a la vez: el abierto (otra pestaña, volver sin pagar) se cancela en el procesador con
    // SU cuenta; si ya tenía un pago aprobado, el pedido se acredita y no se abre otro.
    let reserva = await reservarIntento(pedido.id, procesadorId, MEDIO_INTENTO, intencion, cuentas);
    if (reserva && "abierto" in reserva) {
      const delIntento =
        (await proveedorDeIntento({
          proveedor: reserva.abierto.proveedor,
          cuenta: reserva.abierto.cuenta,
          sucursal: pedido.sucursal,
          facturaSucursal: pedido.facturaSucursal,
        })) ?? proveedor;
      // Se rechazó y todavía se puede pagar: se vuelve a ESA intención. Abrir otra dejaría dos pagables.
      const misma = await volverALaMisma(pedido.id, reserva.abierto, delIntento, intencion);
      if (misma === "pagado") return json({ estado: "pagado", yaEstaba: true });
      if (misma) return json({ estado: "pendiente", redireccion: misma.redireccion });
      const r = await resolverIntentoAbierto(pedido.id, reserva.abierto, delIntento);
      if (r === "pagado") return json({ estado: "pagado", yaEstaba: true });
      if (r === "libre") reserva = await reservarIntento(pedido.id, procesadorId, MEDIO_INTENTO, intencion, cuentas);
    }
    if (!reserva) return json({ error: "No encontramos ese pedido." }, 404);
    if ("noCobrable" in reserva) return json({ error: (await t()).noCobrable, motivo: "pedido_no_cobrable" }, 409);
    if ("abierto" in reserva) return json({ error: (await t()).pagoEnProceso, motivo: "pago_en_curso" }, 409);
    if ("sinStock" in reserva) {
      return json({ error: (await t()).revalidacion.sinStock, motivo: "sin_stock", ids: reserva.sinStock }, 409);
    }
    if ("cuponNoVigente" in reserva) {
      return json({ error: (await t()).revalidacion.cuponNoVigente, motivo: "cupon_no_vigente" }, 409);
    }
    const { intentoId } = reserva;

    let resultado: Awaited<ReturnType<ProveedorPago["crearPago"]>>;
    try {
      resultado = await proveedor.crearPago({
        pedidoId: pedido.id,
        monto: pedido.total,
        descripcion: descripcionPedido(pedido.numero, marca),
        urlNotificacion: proveedor.urlNotificacion?.(origen),
        // El contrato lo pide; un procesador con redirección no lo usa (el comprador elige el medio en su sitio).
        medio: "tarjeta",
        cuotas,
        forma,
        intentoId,
        urlRetorno: retorno,
        venceEnSeg,
        comprador,
        ...(comprador.email ? { emailComprador: comprador.email } : {}),
      });
    } catch (err) {
      await registrarErrorIntento(intentoId, errorDeCatch(err)).catch((e) =>
        console.error(`[/api/pagos/${procesadorId}] no se pudo registrar el error del intento:`, e),
      );
      if (esCredencialRechazada(err)) {
        // Sin tarjeta tokenizada: se prueba la siguiente cuenta en el mismo request (la evidencia queda en la base).
        console.error(
          `[pagos] cuenta_rechazada procesador=${procesadorId} cuenta=${proveedor.cuenta} pedido=${pedido.id} status=${err.status}`,
        );
        await cerrarIntentoSinPago(intentoId, detalleCredencialesRechazadas(proveedor.cuenta)).catch((e) =>
          console.error(`[/api/pagos/${procesadorId}] no se pudo cerrar el intento:`, e),
        );
        continue;
      }
      // Cualquier otro error (4xx, 5xx, timeout): el comprador nunca recibió la URL, así que una intención
      // que se haya creado igual no se puede pagar y vence sola. Se cierra el intento y se invita a reintentar.
      console.error(`[/api/pagos/${procesadorId}] pedido=${pedido.id} no se pudo crear la intención:`, err);
      await cerrarIntentoSinPago(intentoId, `error_proveedor: ${err instanceof Error ? err.message : String(err)}`).catch(
        (e) => console.error(`[/api/pagos/${procesadorId}] no se pudo cerrar el intento:`, e),
      );
      return json({ error: (await t()).noSeInicio, motivo: "error_proveedor" }, 502);
    }

    const abandonar = async (detalle: string) => {
      await proveedor
        .cancelarPago(resultado.referencia)
        .catch((e) => console.error(`[/api/pagos/${procesadorId}] no se pudo cancelar la intención ${resultado.referencia}:`, e));
      await cerrarIntentoSinPago(intentoId, detalle).catch((e) =>
        console.error(`[/api/pagos/${procesadorId}] no se pudo cerrar el intento:`, e),
      );
      return json({ error: (await t()).noSeInicio, motivo: "error_proveedor" }, 502);
    };

    if (!redireccionSegura(resultado.redireccion)) {
      console.error(`[/api/pagos/${procesadorId}] pedido=${pedido.id}: la intención no trae una URL de pago https`);
      return abandonar("error_proveedor: redireccion_invalida");
    }
    try {
      await fijarReferenciaIntento(intentoId, resultado.referencia);
    } catch (err) {
      console.error(`[/api/pagos/${procesadorId}] pedido=${pedido.id}: no se pudo anotar la referencia del intento:`, err);
      return abandonar("no_se_pudo_anotar_referencia");
    }
    return json({
      estado: "pendiente",
      redireccion: resultado.redireccion,
      ...(resultado.embebido ? { embebido: resultado.embebido } : {}),
    });
  }
  return json({ error: (await t()).inconvenienteTecnico, motivo: "cuentas_rechazadas" }, 502);
}
