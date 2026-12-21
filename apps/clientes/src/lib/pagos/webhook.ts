import { NextResponse } from "next/server";
import { ErrorProveedor, type EstadoPago, type ProveedorPago } from "./tipos";
import {
  cuentaDelIntentoPorReferencia,
  cuentaDelPedido,
  intentoPorId,
  pedidoDelPago,
  registrarCobro,
  type IntentoPorId,
} from "@/lib/pedidos";
import { permitirAsync } from "@/lib/rate-limit";
import { ipDelRequest } from "@/lib/ip-cliente";
import { proveedorPago, rasgosProcesador } from "./index";
import { cuentasConSecreto } from "./credenciales";
import { cuentaPrevistaDelPedido, datosCuentas, proveedorDeIntento } from "./cuentas-sucursales";
import { conciliarIntento } from "./conciliar-intento";
import { VENTANA_MS } from "./reconciliar";

/**
 * Confirmación de cobro de un procesador con webhook. Lo comparten
 * `POST /api/pagos/mercadopago/webhook` (URL registrada en MP) y `POST /api/pagos/[proveedor]/webhook`.
 * El procesador tiene que avisar por webhook (`verificarWebhook`); si no, 404.
 *
 * **Cuenta**: una sola URL registrada en la aplicación de Mercado Pago de CADA sucursal, cada una con su
 * propio secreto (ver credenciales.ts). Se prueba el secreto de cada cuenta: la que valida la firma es
 * la cuenta del aviso, y el pago se consulta con SUS credenciales. La pista
 * `?cuenta=` de la URL sólo ordena la prueba y va a los logs: nunca es autoridad.
 *
 * **Esta ruta es la única fuente de verdad del estado de pago.** La URL de
 * retorno del comprador se puede escribir a mano en la barra del navegador; una
 * notificación firmada por Mercado Pago, no.
 *
 * Corre SIN sesión de Clerk y SIN el gate del sitio: Mercado Pago no tiene
 * cookies. Ver la excepción en `src/proxy.ts` — sin ella, MP recibe la página
 * de "Próximamente" con un 200, cree que entregó bien, y ningún pago se
 * confirma jamás.
 *
 * Casi todo devuelve 200. Un status de error hace que MP reintente, y reintentar
 * algo que nunca vamos a poder procesar —un topic que no manejamos, un id que no
 * es nuestro— es ruido infinito. El 401 se reserva para la firma inválida, que
 * es lo único que amerita que MP deje de intentarlo.
 */
export async function procesarWebhook(procesadorId: string, req: Request): Promise<Response> {
  const cuerpo = await req.text();

  if (!rasgosProcesador(procesadorId)?.conWebhook) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
  if (AVISO_POR_INTENTO.has(procesadorId)) return procesarAvisoPorIntento(procesadorId, req, cuerpo);

  let slugs: string[];
  try {
    slugs = (await datosCuentas()).slugs;
  } catch (err) {
    // Sin saber qué cuentas hay no se puede validar: que el procesador reintente.
    console.error(`[webhook ${procesadorId}] no se pudieron leer las cuentas:`, err);
    return NextResponse.json({ error: "Error temporal" }, { status: 500 });
  }
  const conSecreto = procesadorId === "mercadopago" ? cuentasConSecreto("mercadopago", slugs) : [];
  if (conSecreto.length === 0) {
    // 401 como una firma inválida: el procesador lo muestra como entrega fallida y reintenta, que es
    // lo que hace visible un secreto sin cargar.
    console.error(`[webhook ${procesadorId}] ninguna cuenta tiene cargado el secreto del webhook`);
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }

  /**
   * Se prueban TODOS los secretos (N HMAC, N = cuentas con secreto, hoy 2), en el orden determinista de
   * las sucursales. Normalmente valida uno solo: ésa es la cuenta. Si validan varios (el mismo secreto
   * cargado en dos cuentas, error de carga), se prefiere la cuenta congelada en el intento de ese pago y,
   * si no hay, la primera. La pista `?cuenta=` no decide nada: sólo va a los logs.
   */
  const pista = new URL(req.url).searchParams.get("cuenta");
  const validas: { proveedor: ProveedorPago; referencia?: string }[] = [];
  for (const cuenta of conSecreto) {
    const candidato = proveedorPago(procesadorId, cuenta);
    const r = await candidato?.verificarWebhook?.(req, cuerpo);
    if (candidato && r?.valido) validas.push({ proveedor: candidato, referencia: r.referencia });
  }
  let elegida = validas[0];
  if (validas.length > 1) {
    const congelada = elegida.referencia
      ? await cuentaDelIntentoPorReferencia(procesadorId, elegida.referencia).catch(() => null)
      : null;
    elegida = validas.find((v) => v.proveedor.cuenta === congelada) ?? elegida;
    console.error(
      `[webhook ${procesadorId}] la firma valida con ${validas.length} cuentas (${validas.map((v) => v.proveedor.cuenta).join(",")}):` +
        ` secretos repetidos; se usa ${elegida.proveedor.cuenta}`,
    );
  }
  const proveedor = elegida?.proveedor ?? null;
  const referencia = elegida?.referencia;
  if (!proveedor) {
    // Un solo log, sin datos del payload. Sin detalle en la respuesta: decirle a quien golpea si
    // falló el timestamp o el HMAC le sirve para ajustar el intento.
    console.error(
      `[webhook ${procesadorId}] firma inválida para las ${conSecreto.length} cuentas con secreto` +
        ` (x-request-id=${req.headers.get("x-request-id") ?? "sin"})`,
    );
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }
  if (pista && pista !== proveedor.cuenta) {
    console.warn(`[webhook ${procesadorId}] la pista cuenta=${pista} no coincide con la cuenta que firmó (${proveedor.cuenta})`);
  }

  if (!referencia) {
    return NextResponse.json({ ok: true, ignorado: "sin referencia" });
  }

  try {
    let pedido = await pedidoDelPago(proveedor.id, referencia);

    // El payload solo dijo QUÉ mirar. El estado real se le pregunta a MP con
    // el Access Token de la cuenta que firmó el aviso.
    let estado: EstadoPago;
    try {
      estado = await proveedor.consultarPago(referencia);
    } catch (err) {
      /**
       * Un 404 de MP es un id que no existe para esta cuenta: pruebas desde el
       * panel, eventos de otros topics. Reintentarlo es ruido infinito. Con
       * cualquier otro error sí conviene que MP reintente (cae al 500).
       */
      if (err instanceof ErrorProveedor && err.status === 404 && !pedido) {
        console.warn(`[webhook ${proveedor.id}] cuenta=${proveedor.cuenta} referencia inexistente en MP: ${referencia}`);
        return NextResponse.json({ ok: true, ignorado: "referencia desconocida" });
      }
      throw err;
    }

    /**
     * La base no conoce este pago: se busca el pedido por el
     * `external_reference` que informa MP. Así se rescata un intento viejo que
     * se aprueba después de que el comprador reintentó, o uno cuya respuesta
     * de creación nunca llegó a guardarse. Antes esto se descartaba, y quedaba
     * un pago cobrado sin registrar.
     */
    pedido ??= await pedidoDelPago(proveedor.id, referencia, estado.pedidoId);

    // Sigue sin pedido: es de otro entorno (dev y prod comparten la cuenta de
    // MP) o de algo que no es un pedido del Shop. No es un error nuestro.
    if (!pedido) {
      console.warn(`[webhook ${proveedor.id}] referencia sin pedido: ${referencia}`);
      return NextResponse.json({ ok: true, ignorado: "referencia desconocida" });
    }

    // La cuenta que firmó es la que tiene el pago. Si el intento se había reservado con otra, se avisa
    // (aplicación de MP mal registrada, o el secreto de una cuenta cargado en otra) y se sigue con ésta.
    const congelada = await cuentaDelIntentoPorReferencia(proveedor.id, referencia);
    if (congelada && congelada !== proveedor.cuenta) {
      console.warn(
        `[webhook ${proveedor.id}] pedido=${pedido.id}: el intento es de la cuenta ${congelada} y el aviso lo firmó ${proveedor.cuenta}`,
      );
    }

    const cambio = await registrarCobro(pedido.id, {
      proveedor: proveedor.id,
      referencia,
      estado: estado.estado,
      detalle: estado.detalle,
      reversion: estado.reversion,
      cuotas: estado.cuotasPagadas,
      totalPagado: estado.totalPagado,
      moneda: estado.moneda,
      ...(estado.info ? { info: estado.info } : {}),
      // Sólo si el webhook crea la fila (un pago sin reserva): la cuenta que firmó y la prevista.
      cuenta: proveedor.cuenta,
      cuentaPrevista: await previstaDelPedido(pedido.id),
    });

    console.log(
      `[webhook ${proveedor.id}] cuenta=${proveedor.cuenta} pedido=${pedido.id} ${pedido.pagoEstado} -> ${estado.estado}` +
        ` (${estado.detalle || "sin detalle"}) ${cambio ? "APLICADO" : "sin cambio"}`,
    );

    return NextResponse.json({ ok: true, cambio });
  } catch (err) {
    /**
     * Acá SÍ conviene el 500: si Mercado Pago o nuestra base fallaron, el
     * reintento de MP es exactamente lo que queremos. Es la diferencia entre
     * "no puedo procesarlo nunca" y "no pude ahora".
     */
    console.error(`[webhook ${proveedor.id}] error procesando:`, err);
    return NextResponse.json({ error: "Error temporal" }, { status: 500 });
  }
}

/** Cuenta prevista del pedido (para un intento que crea el webhook). null si no se puede saber. */
async function previstaDelPedido(pedidoId: string): Promise<string | null> {
  try {
    const datos = await cuentaDelPedido(pedidoId);
    return datos ? await cuentaPrevistaDelPedido(datos) : null;
  } catch (err) {
    console.error(`[webhook] pedido=${pedidoId}: no se pudo leer la cuenta prevista`, err);
    return null;
  }
}

/**
 * Procesadores cuyo aviso identifica NUESTRO intento (no su pago): la `notification_url` lleva `i` (id del
 * intento) y `f` (HMAC de "<procesador>:<id>" con la clave de webhook de la cuenta). Hoy, Nave.
 */
const AVISO_POR_INTENTO: ReadonlySet<string> = new Set(["nave"]);

/** Avisos por IP y minuto: todo aviso dispara consultas salientes. Nave reintenta con backoff y el cron cubre. */
const MAX_AVISOS_POR_IP = 60;
/** Avisos sin firma por intento y minuto. */
const MAX_AVISOS_POR_INTENTO = 6;
const VENTANA_AVISOS_MS = 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ignorado = (motivo: string) => NextResponse.json({ ok: true, ignorado: motivo });

/** `external_payment_id` del cuerpo (o null). Es lo ÚNICO que se lee del payload, y sólo como pista. */
function idExternoDelCuerpo(cuerpo: string): string | null {
  try {
    const v = (JSON.parse(cuerpo) as { external_payment_id?: unknown } | null)?.external_payment_id;
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

/**
 * Aviso de un procesador por intento (Nave). El payload NUNCA decide el estado: sólo dice qué intento
 * mirar; la referencia sale de la base y el estado de la API del procesador (hosts fijos, desde la
 * referencia del intento). Del payload jamás se lee, se loguea ni se sigue `payment_check_url`, ni se usa
 * `payment_id`.
 *
 * - **Con `f`**: se prueba la clave de cada cuenta en tiempo constante. Ninguna valida, o la que valida no es
 *   la cuenta del intento ⇒ 401 sin ninguna llamada saliente. Intento inexistente ⇒ 200 ignorado. Sin
 *   referencia todavía (el aviso le ganó a la respuesta de la creación) ⇒ 500 para que reintente. Un
 *   intento terminado se consulta igual (puede venir una reversión).
 * - **Sin `f`** (el procesador avisó a la URL del alta): sólo dispara una conciliación anticipada. Vale si
 *   el `external_payment_id` es el UUID de un intento pendiente, con referencia y de menos de 3 días; si no
 *   ⇒ 200 ignorado. La autorización es la entropía del UUID + el estado abierto + el rate limit por intento.
 *
 * Siempre con la cuenta CONGELADA en el intento, nunca otra.
 */
async function procesarAvisoPorIntento(procesadorId: string, req: Request, cuerpo: string): Promise<Response> {
  const ip = ipDelRequest(req) ?? "sin-ip";
  if (!(await permitirAsync(`webhook:${procesadorId}:ip:${ip}`, MAX_AVISOS_POR_IP, VENTANA_AVISOS_MS))) {
    return NextResponse.json({ error: "Demasiados avisos" }, { status: 429 });
  }

  const params = new URL(req.url).searchParams;
  const firma = params.get("f");
  const idExterno = idExternoDelCuerpo(cuerpo);

  if (firma === null) return avisoSinFirma(procesadorId, idExterno);

  let slugs: string[];
  try {
    slugs = (await datosCuentas()).slugs;
  } catch (err) {
    console.error(`[webhook ${procesadorId}] no se pudieron leer las cuentas:`, err);
    return NextResponse.json({ error: "Error temporal" }, { status: 500 });
  }

  const validas: string[] = [];
  let intentoId: string | undefined;
  for (const cuenta of cuentasConSecreto("nave", slugs)) {
    const r = await proveedorPago(procesadorId, cuenta)?.verificarWebhook?.(req, cuerpo);
    if (r?.valido && r.intentoId) {
      validas.push(cuenta);
      intentoId = r.intentoId;
    }
  }
  if (!intentoId) {
    // Un solo log, sin datos del payload ni de la URL.
    console.error(`[webhook ${procesadorId}] firma inválida (x-request-id=${req.headers.get("x-request-id") ?? "sin"})`);
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }
  if (idExterno !== null && idExterno !== intentoId) {
    console.warn(`[webhook ${procesadorId}] el external_payment_id del aviso no es el intento firmado (${intentoId}); se usa el firmado`);
  }

  try {
    const intento = await intentoPorId(procesadorId, intentoId);
    if (!intento) return ignorado("intento desconocido");
    const proveedor = await proveedorDeIntento({ proveedor: procesadorId, ...intento });
    if (!proveedor || !validas.includes(proveedor.cuenta)) {
      console.error(`[webhook ${procesadorId}] intento=${intentoId}: la firma no es de la cuenta del intento`);
      return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
    }
    if (!intento.referencia) {
      console.warn(`[webhook ${procesadorId}] intento=${intentoId} todavía sin referencia; que el procesador reintente`);
      return NextResponse.json({ error: "Error temporal" }, { status: 500 });
    }
    return await conciliarAviso(proveedor, intento, intento.referencia);
  } catch (err) {
    console.error(`[webhook ${procesadorId}] intento=${intentoId} error procesando:`, err);
    return NextResponse.json({ error: "Error temporal" }, { status: 500 });
  }
}

async function avisoSinFirma(procesadorId: string, idExterno: string | null): Promise<Response> {
  if (!idExterno || !UUID.test(idExterno)) return ignorado("aviso sin firma sin intento");
  if (!(await permitirAsync(`webhook:${procesadorId}:intento:${idExterno}`, MAX_AVISOS_POR_INTENTO, VENTANA_AVISOS_MS))) {
    return NextResponse.json({ error: "Demasiados avisos" }, { status: 429 });
  }
  try {
    const intento = await intentoPorId(procesadorId, idExterno);
    if (
      !intento ||
      intento.estado !== "pendiente" ||
      !intento.referencia ||
      Date.now() - intento.creadoEn.getTime() >= VENTANA_MS
    ) {
      return ignorado("aviso sin firma sin intento abierto");
    }
    const proveedor = await proveedorDeIntento({ proveedor: procesadorId, ...intento });
    // Sin credenciales de la cuenta del intento no se consulta a nadie: lo retoma la conciliación.
    if (!proveedor?.configurado()) return ignorado("cuenta sin credenciales");
    return await conciliarAviso(proveedor, intento, intento.referencia);
  } catch (err) {
    console.error(`[webhook ${procesadorId}] aviso sin firma intento=${idExterno} error procesando:`, err);
    return NextResponse.json({ error: "Error temporal" }, { status: 500 });
  }
}

/** Consulta el intento al procesador (desde su referencia) y registra, como la conciliación. */
async function conciliarAviso(proveedor: ProveedorPago, intento: IntentoPorId, referencia: string): Promise<Response> {
  const { estado, cambio } = await conciliarIntento(proveedor, {
    orderId: intento.orderId,
    referencia,
    creadoEn: intento.creadoEn,
  });
  console.log(
    `[webhook ${proveedor.id}] cuenta=${proveedor.cuenta} pedido=${intento.orderId} intento=${intento.id} -> ${estado.estado}` +
      ` (${estado.detalle || "sin detalle"}) ${cambio ? "APLICADO" : "sin cambio"}`,
  );
  return NextResponse.json({ ok: true, cambio });
}
