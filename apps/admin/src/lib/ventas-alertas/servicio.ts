import { and, eq, isNull, or, sql } from "drizzle-orm"
import { getDb } from "@/db"
import { alegraCuentas, alertasFacturaCola, pedidoFacturaCuenta, sucursales } from "@/db/schema"
import { shopOrders } from "@/db/shop-schema"
import { getFacturaPorId, type AlegraFacturaResumen } from "@/lib/alegra"
import { esEventoStock, leerAvisoStock } from "@/lib/alegra-stock-webhook"
import { motivoError } from "@/lib/alegra-webhook-comun"
import { formatearNumeroPedido } from "@/lib/pagos-intentos-repo"
import { RESERVA_EMISION_SENTINEL } from "@/lib/pedidos-repo"
import { configParaCuenta } from "@/lib/sucursales-cuenta"
import { getTenantByIdFromDb, type TenantConfig } from "@/lib/tenants"
import { entregaLabel, pagoMetodoLabel } from "@/components/admin/pedidos/format"
import { enviarMensaje, type ResultadoEnvio } from "@/lib/telegram/api"
import { entregar } from "@/lib/telegram/entrega"
import {
  MAX_INTENTOS,
  desactivarDestino,
  destinosPara,
  encolarEnTx,
  marcarEnvio,
  soltarSalida,
  tomarPendientes,
  tieneBotActivo,
  type Destino,
  type Tx,
} from "@/lib/telegram/repo"
import { decidirFactura } from "./factura"
import {
  anular,
  claveFactura,
  clavePedido,
  ligarFacturaAPedido,
  marcarFacturadoAvisado,
  registrarVenta,
  totalHoy,
  ventaPorClave,
} from "./libro"
import { hoyBA, mensajeAnulada, mensajeCancelado, mensajeFacturado, mensajeVentaMostrador, mensajeVentaWeb } from "./mensajes"
import { decidirPedido } from "./pedido"

// Alertas de venta al bot de Telegram (spec platform 2026-11-30-bot-telegram-empresa-design).
//
// - Facturas (mostrador): cada aviso de factura de Alegra se encola ANTES de responder el webhook
//   (`encolarEvaluacionFactura`); después se lee la factura de Alegra y se decide
//   (`evaluarFacturasPendientes`). No se usa el cuerpo del aviso más que para el id.
// - Pedidos web: `sincronizarPedido` compara el estado del pedido con lo ya avisado. La llaman las
//   rutas del CRM, el ping del Shop y la red `revisarPedidosRecientes`.
// - El libro (`alertas_venta`) y la bandeja (`telegram_salida`) se escriben en UNA transacción: o
//   queda la venta con su mensaje, o ninguna de las dos cosas.
// - Nunca lanza hacia las rutas que lo llaman y nunca loguea montos, clientes ni chats.

const MAX_INTENTOS_FACTURA = 5
/** Carrera de "Emitir": la factura existe en Alegra antes de que el pedido guarde su id. */
const ESPERA_FACTURA_MS = 5_000
const LEASE_FACTURA_MIN = 2
/** Con una emisión en curso en el panel, una factura sin pedido se re-evalúa hasta este tiempo. */
const ESPERA_EMISION_MS = 60_000

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export interface Deps {
  ahora?: () => Date
  esperar?: (ms: number) => Promise<void>
  leerFactura?: (config: TenantConfig, alegraId: string) => Promise<AlegraFacturaResumen | null>
  enviar?: (token: string, chatId: number, texto: string) => Promise<ResultadoEnvio>
}

const log = (campos: Record<string, string | number>) =>
  console.log(`[ventas-alertas] ${Object.entries(campos).map(([k, v]) => `${k}=${v}`).join(" ")}`)

// ── Cuentas de Alegra ──

type CuentaFila = typeof alegraCuentas.$inferSelect

async function cuentasDe(tenantId: string): Promise<CuentaFila[]> {
  return getDb().select().from(alegraCuentas).where(eq(alegraCuentas.tenantId, tenantId))
}

/** Slug de la cuenta principal del tenant, o null si no tiene fila. */
export async function slugPrincipal(tenantId: string): Promise<string | null> {
  const [c] = await getDb()
    .select({ slug: alegraCuentas.slug })
    .from(alegraCuentas)
    .where(and(eq(alegraCuentas.tenantId, tenantId), eq(alegraCuentas.principal, true)))
  return c?.slug ?? null
}

// ── Facturas ──

/**
 * Antes de responder el webhook de Alegra: deja el aviso de factura en la cola, sólo si algún
 * destino recibe ventas de esa cuenta. Nunca lanza. true = encolado.
 */
export async function encolarEvaluacionFactura(
  tenantId: string,
  cuenta: string,
  evento: string,
  payload: unknown,
): Promise<boolean> {
  try {
    if (!evento.endsWith("-invoice") || !esEventoStock(evento)) return false
    const aviso = leerAvisoStock(evento, payload)
    if (!aviso?.docId) return false
    if ((await destinosPara(tenantId, "venta", { cuenta })).length === 0) return false
    await getDb().insert(alertasFacturaCola).values({ tenantId, cuenta, alegraId: aviso.docId, evento })
    return true
  } catch (err) {
    console.error(`[ventas-alertas] tenant=${tenantId} cuenta=${cuenta} evento=${evento} accion=error_encolar error=${motivoError(err)}`)
    return false
  }
}

type FilaCola = { id: string; cuenta: string; alegraId: string; evento: string; createdAt: Date }

async function tomarCola(tenantId: string, limite: number): Promise<FilaCola[]> {
  const filas = await getDb().execute(sql`
    UPDATE alertas_factura_cola SET tomada_at = now()
    WHERE id IN (
      SELECT id FROM alertas_factura_cola
      WHERE tenant_id = ${tenantId} AND intentos < ${MAX_INTENTOS_FACTURA}
        AND (tomada_at IS NULL OR tomada_at < now() - make_interval(mins => ${LEASE_FACTURA_MIN}))
      ORDER BY created_at
      LIMIT ${limite}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, cuenta, alegra_id, evento, created_at
  `)
  return (filas as unknown as Record<string, unknown>[]).map((f) => ({
    id: String(f.id),
    cuenta: String(f.cuenta),
    alegraId: String(f.alegra_id),
    evento: String(f.evento),
    createdAt: new Date(f.created_at as string),
  }))
}

/** Suelta el lease. Con `fallo`, suma un intento (sólo las fallas reales gastan intentos). */
async function soltarCola(id: string, fallo = false): Promise<void> {
  await getDb()
    .update(alertasFacturaCola)
    .set({ tomadaAt: null, ...(fallo ? { intentos: sql`${alertasFacturaCola.intentos} + 1` } : {}) })
    .where(eq(alertasFacturaCola.id, id))
}

/** Hay un pedido con la reserva de "Emitir" puesta: su factura puede llegar antes que el vínculo. */
async function hayEmisionEnCurso(c: Tx, tenantId: string): Promise<boolean> {
  const [p] = await c
    .select({ id: shopOrders.id })
    .from(shopOrders)
    .where(and(eq(shopOrders.tenantId, tenantId), eq(shopOrders.facturaAlegraId, RESERVA_EMISION_SENTINEL)))
    .limit(1)
  return !!p
}

/** Pedido web cuya factura es ésta (misma cuenta), o null. */
async function pedidoDeFactura(c: Tx, tenantId: string, cuenta: CuentaFila, alegraId: string): Promise<string | null> {
  const [p] = await c
    .select({ id: shopOrders.id })
    .from(shopOrders)
    .leftJoin(
      pedidoFacturaCuenta,
      and(eq(pedidoFacturaCuenta.tenantId, shopOrders.tenantId), eq(pedidoFacturaCuenta.orderId, shopOrders.id)),
    )
    .where(
      and(
        eq(shopOrders.tenantId, tenantId),
        eq(shopOrders.facturaAlegraId, alegraId),
        cuenta.principal
          ? or(isNull(pedidoFacturaCuenta.facturaCuentaId), eq(pedidoFacturaCuenta.facturaCuentaId, cuenta.id))
          : eq(pedidoFacturaCuenta.facturaCuentaId, cuenta.id),
      ),
    )
    .limit(1)
  return p?.id ?? null
}

async function encolarA(tx: Tx, destinos: Destino[], clave: string, texto: (d: Destino) => Promise<string> | string) {
  for (const d of destinos) await encolarEnTx(tx, d.id, clave, await texto(d))
}

/**
 * Evalúa los avisos de factura encolados del tenant: lee cada factura de Alegra, decide y deja
 * libro + mensajes en una transacción. Lo que no alcanza (deadline, error de Alegra) queda en la
 * cola para la próxima corrida.
 */
export async function evaluarFacturasPendientes(
  config: TenantConfig,
  opts: { deadline: number; limite?: number },
  deps: Deps = {},
): Promise<{ evaluadas: number; alertadas: number }> {
  const ahora = deps.ahora ?? (() => new Date())
  const esperar = deps.esperar ?? dormir
  const leerFactura = deps.leerFactura ?? ((cfg, id) => getFacturaPorId(cfg, id))
  let evaluadas = 0
  let alertadas = 0

  const filas = await tomarCola(config.id, opts.limite ?? 10)
  if (filas.length === 0) return { evaluadas, alertadas }
  const cuentas = await cuentasDe(config.id)

  for (const f of filas) {
    if (Date.now() >= opts.deadline) {
      await soltarCola(f.id)
      continue
    }
    try {
      const cuenta = cuentas.find((c) => c.slug === f.cuenta)
      if (!cuenta) {
        await getDb().delete(alertasFacturaCola).where(eq(alertasFacturaCola.id, f.id))
        continue
      }
      const falta = f.createdAt.getTime() + ESPERA_FACTURA_MS - ahora().getTime()
      if (falta > 0) await esperar(falta)

      const factura = f.evento === "delete-invoice" ? null : await leerFactura(configParaCuenta(config, cuenta), f.alegraId)
      const destinos = await destinosPara(config.id, "venta", { cuenta: cuenta.slug })
      const clave = claveFactura(cuenta.slug, f.alegraId)
      const accion = await getDb().transaction(async (tx) => {
        const existente = await ventaPorClave(tx, config.id, clave)
        const pedidoId = factura ? await pedidoDeFactura(tx, config.id, cuenta, f.alegraId) : null
        const a = decidirFactura({
          evento: f.evento,
          factura,
          existente: existente ? { anulada: existente.anuladaAt !== null, pedidoId: existente.pedidoId } : null,
          pedidoId,
          ahora: ahora(),
        })
        // Carrera de "Emitir": la factura ya está en Alegra pero el pedido todavía no guardó su id.
        // Se re-evalúa en la próxima corrida en vez de avisarla como venta de mostrador.
        if (
          a.tipo === "venta_mostrador" &&
          ahora().getTime() - f.createdAt.getTime() < ESPERA_EMISION_MS &&
          (await hayEmisionEnCurso(tx, config.id))
        ) {
          return { tipo: "esperar" as const }
        }
        const dia = hoyBA(ahora())
        if ((a.tipo === "venta_mostrador" || a.tipo === "de_pedido") && factura && destinos.length > 0) {
          const nueva = await registrarVenta(tx, {
            tenantId: config.id,
            clave,
            tipo: "factura",
            cuenta: cuenta.slug,
            pedidoId,
            numero: factura.numero,
            total: factura.total.toFixed(2),
            cliente: factura.clienteNombre,
            fecha: dia,
          })
          if (nueva && a.tipo === "venta_mostrador") {
            await encolarA(tx, destinos, `venta:${clave}`, async (d) =>
              mensajeVentaMostrador({
                total: factura.total,
                local: cuenta.nombre,
                numero: factura.numero,
                cliente: factura.clienteNombre,
                hoy: await totalHoy(tx, config.id, d, dia),
              }),
            )
          }
        } else if (a.tipo === "anular") {
          const v = await anular(tx, config.id, clave, ahora())
          if (v && a.avisar) await encolarA(tx, destinos, `anulada:${clave}`, () => mensajeAnulada(v.numero, Number(v.total)))
        }
        await tx.delete(alertasFacturaCola).where(eq(alertasFacturaCola.id, f.id))
        return a
      })
      if (accion.tipo === "esperar") {
        await soltarCola(f.id)
        log({ tenant: config.id, cuenta: cuenta.slug, evento: f.evento, accion: "espera_emision" })
        continue
      }
      evaluadas++
      if (accion.tipo === "venta_mostrador") alertadas++
      log({ tenant: config.id, cuenta: cuenta.slug, evento: f.evento, accion: accion.tipo === "nada" ? accion.motivo : accion.tipo })
    } catch (err) {
      await soltarCola(f.id, true).catch(() => {})
      console.error(`[ventas-alertas] tenant=${config.id} cuenta=${f.cuenta} evento=${f.evento} accion=error error=${motivoError(err)}`)
    }
  }
  return { evaluadas, alertadas }
}

// ── Pedidos web ──

export type ResultadoPedido = "venta" | "facturado" | "cancelado" | "sin_cambios" | "sin_destinos" | "no_encontrado"

/**
 * Lleva lo avisado de un pedido web a su estado actual (pagado, facturado, cancelado). Idempotente:
 * lo puede llamar cualquiera, las veces que sea.
 */
export async function sincronizarPedido(tenantId: string, pedidoId: string, deps: Deps = {}): Promise<ResultadoPedido> {
  const ahora = deps.ahora ?? (() => new Date())
  const [o] = await getDb()
    .select({
      id: shopOrders.id,
      numero: shopOrders.numero,
      total: shopOrders.total,
      pagoEstado: shopOrders.pagoEstado,
      estado: shopOrders.estado,
      sucursal: shopOrders.sucursal,
      contactoNombre: shopOrders.contactoNombre,
      facturacionRazonSocial: shopOrders.facturacionRazonSocial,
      clienteRazonSocial: shopOrders.clienteRazonSocial,
      pagoMetodo: shopOrders.pagoMetodo,
      entregaTipo: shopOrders.entregaTipo,
      facturaAlegraId: shopOrders.facturaAlegraId,
      facturaNumero: shopOrders.facturaNumero,
      facturaCuenta: alegraCuentas.slug,
    })
    .from(shopOrders)
    .leftJoin(
      pedidoFacturaCuenta,
      and(eq(pedidoFacturaCuenta.tenantId, shopOrders.tenantId), eq(pedidoFacturaCuenta.orderId, shopOrders.id)),
    )
    .leftJoin(alegraCuentas, eq(alegraCuentas.id, pedidoFacturaCuenta.facturaCuentaId))
    .where(and(eq(shopOrders.tenantId, tenantId), eq(shopOrders.id, pedidoId)))
  if (!o) return "no_encontrado"
  if (!o.sucursal) return "sin_destinos"

  const destinos = await destinosPara(tenantId, "venta", { sucursal: o.sucursal })
  const clave = clavePedido(o.id)
  const facturaReal = !!o.facturaAlegraId && o.facturaAlegraId !== RESERVA_EMISION_SENTINEL
  const estado = { pagado: o.pagoEstado === "pagado", cancelado: o.estado === "cancelado", facturaReal }
  const venta = await ventaPorClave(getDb(), tenantId, clave)
  if (!venta && destinos.length === 0) return "sin_destinos"

  const acciones = decidirPedido(estado, venta ? { anulada: venta.anuladaAt !== null, facturadoAvisado: venta.facturadoAvisadoAt !== null } : null)
  if (acciones.length === 0) return "sin_cambios"

  const [suc] = await getDb()
    .select({ nombre: sucursales.nombre })
    .from(sucursales)
    .where(and(eq(sucursales.tenantId, tenantId), eq(sucursales.slug, o.sucursal)))
  const local = suc?.nombre ?? o.sucursal
  const numeroPedido = formatearNumeroPedido(o.numero)
  const total = Number(o.total)
  const cuentaFactura = o.facturaCuenta ?? (facturaReal ? await slugPrincipal(tenantId) : null)

  let resultado: ResultadoPedido = "sin_cambios"
  await getDb().transaction(async (tx) => {
    for (const a of acciones) {
      if (a.tipo === "venta") {
        const dia = hoyBA(ahora())
        const nueva = await registrarVenta(tx, {
          tenantId,
          clave,
          tipo: "pedido",
          sucursal: o.sucursal,
          pedidoId: o.id,
          numero: numeroPedido,
          total: total.toFixed(2),
          cliente: o.facturacionRazonSocial || o.clienteRazonSocial || o.contactoNombre,
          fecha: dia,
          facturadoAvisadoAt: a.yaFacturado ? ahora() : null,
        })
        if (nueva) {
          await encolarA(tx, destinos, `venta:${clave}`, async (d) =>
            mensajeVentaWeb({
              estado: a.estado,
              total,
              local,
              numeroPedido,
              cliente: o.facturacionRazonSocial || o.clienteRazonSocial || o.contactoNombre,
              medio: pagoMetodoLabel(o.pagoMetodo),
              entrega: entregaLabel(o.entregaTipo),
              hoy: await totalHoy(tx, tenantId, d, dia),
            }),
          )
          resultado = "venta"
        }
      } else if (a.tipo === "ligar_factura") {
        if (cuentaFactura && o.facturaAlegraId) await ligarFacturaAPedido(tx, tenantId, cuentaFactura, o.facturaAlegraId, o.id)
      } else if (a.tipo === "facturado") {
        if (await marcarFacturadoAvisado(tx, tenantId, clave, ahora())) {
          await encolarA(tx, destinos, `facturado:${clave}`, () => mensajeFacturado(numeroPedido, o.facturaNumero))
          resultado = "facturado"
        }
      } else if (a.tipo === "cancelar") {
        const v = await anular(tx, tenantId, clave, ahora())
        if (v) {
          await encolarA(tx, destinos, `cancelado:${clave}`, () => mensajeCancelado(numeroPedido, Number(v.total)))
          resultado = "cancelado"
        }
      }
    }
  })
  log({ tenant: tenantId, pedido: "web", accion: resultado })
  return resultado
}

/**
 * Red de seguridad del ping del Shop y de los enganches del CRM: pedidos de las últimas `horas`
 * cuyo estado no coincide con lo avisado. Nunca lanza.
 */
export async function revisarPedidosRecientes(
  tenantId: string,
  opts: { limite: number; horas?: number; deadline: number },
  deps: Deps = {},
): Promise<number> {
  try {
    const horas = opts.horas ?? 48
    const real = sql`(o.factura_alegra_id IS NOT NULL AND o.factura_alegra_id <> ${RESERVA_EMISION_SENTINEL})`
    const filas = await getDb().execute(sql`
      SELECT o.id FROM shop.orders o
      LEFT JOIN alertas_venta v ON v.tenant_id = o.tenant_id AND v.clave = 'pedido:' || o.id::text
      WHERE o.tenant_id = ${tenantId}
        AND o.sucursal IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM telegram_destinos d JOIN telegram_bots b ON b.id = d.bot_id
          WHERE b.tenant_id = o.tenant_id AND b.activo AND d.activo
            AND 'venta' = ANY(d.alertas) AND o.sucursal = ANY(d.sucursales)
        )
        AND o.updated_at > now() - make_interval(hours => ${horas})
        AND (
          (v.id IS NULL AND o.estado <> 'cancelado' AND (o.pago_estado = 'pagado' OR ${real}))
          OR (v.id IS NOT NULL AND v.anulada_at IS NULL AND (o.estado = 'cancelado' OR (o.pago_estado <> 'pagado' AND NOT ${real})))
          OR (v.id IS NOT NULL AND v.anulada_at IS NULL AND v.facturado_avisado_at IS NULL AND ${real})
        )
      ORDER BY o.updated_at DESC
      LIMIT ${opts.limite}
    `)
    const ids = (filas as unknown as { id: string }[]).map((f) => String(f.id))
    let n = 0
    for (const id of ids) {
      if (Date.now() >= opts.deadline) break
      await sincronizarPedido(tenantId, id, deps).catch((err) =>
        console.error(`[ventas-alertas] tenant=${tenantId} accion=error_pedido error=${motivoError(err)}`),
      )
      n++
    }
    return n
  } catch (err) {
    console.error(`[ventas-alertas] tenant=${tenantId} accion=error_revisar error=${motivoError(err)}`)
    return 0
  }
}

// ── Entrega ──

/** Entrega lo pendiente del tenant (o de todos con null) de las últimas 24 h. */
export async function entregarPendientes(
  tenantId: string | null,
  opts: { deadline: number; limite?: number },
  deps: Deps = {},
): Promise<{ enviadas: number; fallidas: number; pendientes: number }> {
  const desde = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const mensajes = await tomarPendientes(tenantId, { desde, limite: opts.limite ?? 10 })
  return entregar(
    mensajes,
    {
      enviar: deps.enviar ?? ((token, chatId, texto) => enviarMensaje(token, chatId, texto)),
      marcar: marcarEnvio,
      desactivarDestino,
      soltar: soltarSalida,
    },
    { deadline: opts.deadline, maxIntentos: MAX_INTENTOS },
  )
}

// ── Puntos de entrada ──

/**
 * En los webhooks de Alegra, ANTES de responder: si el tenant tiene bot, deja el aviso de factura
 * encolado y devuelve true para que la ruta programe `trasAvisoAlegra` en un `after()`. Sin bot no
 * hace nada más que una consulta. Nunca lanza. `cuenta` = slug; null = la principal.
 */
export async function prepararAlertas(tenantId: string, cuenta: string | null, evento: string, payload: unknown): Promise<boolean> {
  try {
    if (!(await tieneBotActivo(tenantId))) return false
    const slug = cuenta ?? (await slugPrincipal(tenantId))
    if (slug) await encolarEvaluacionFactura(tenantId, slug, evento, payload)
    return true
  } catch (err) {
    console.error(`[ventas-alertas] tenant=${tenantId} accion=error_preparar error=${motivoError(err)}`)
    return false
  }
}

/** `after()` de los webhooks de Alegra: facturas encoladas, red de pedidos y entrega. Nunca lanza. */
export async function trasAvisoAlegra(config: TenantConfig, deps: Deps = {}): Promise<void> {
  const deadline = Date.now() + 15_000
  try {
    await evaluarFacturasPendientes(config, { deadline }, deps)
    await revisarPedidosRecientes(config.id, { limite: 5, deadline }, deps)
    await entregarPendientes(config.id, { deadline }, deps)
  } catch (err) {
    console.error(`[ventas-alertas] tenant=${config.id} accion=error_tras_aviso error=${motivoError(err)}`)
  }
}

/** `after()` de las rutas de pedidos y del ping del Shop. Nunca lanza. */
export async function trasCambioPedido(tenantId: string, pedidoId: string, deps: Deps = {}): Promise<void> {
  const deadline = Date.now() + 15_000
  try {
    await sincronizarPedido(tenantId, pedidoId, deps)
    // La factura de "Emitir" pudo quedar esperando el vínculo: ahora ya lo tiene.
    const config = await getTenantByIdFromDb(tenantId)
    if (config) await evaluarFacturasPendientes(config, { deadline }, deps)
    await entregarPendientes(tenantId, { deadline }, deps)
  } catch (err) {
    console.error(`[ventas-alertas] tenant=${tenantId} accion=error_pedido error=${motivoError(err)}`)
  }
}

/** Cron diario: todo lo que haya quedado de cada tenant con bot. */
export async function barrerTenant(tenantId: string, deadline: number): Promise<void> {
  const config = await getTenantByIdFromDb(tenantId)
  if (!config) return
  await evaluarFacturasPendientes(config, { deadline, limite: 50 })
  await revisarPedidosRecientes(tenantId, { limite: 200, deadline })
  await entregarPendientes(tenantId, { deadline, limite: 50 })
}
