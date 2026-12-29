/**
 * Persistencia de pedidos. SOLO servidor.
 *
 * El pedido nace y muere en la DB del shop: Alegra no se entera hasta que un
 * operador factura a mano (decisión de fase 2, ver docs/arquitectura-integraciones.md).
 * Cuando eso cambie, el único lugar a tocar es `crearPedido`.
 */

import { canjeSigueVigenteEnTx, liberarCanjeEnTx, reservarCanjeEnTx, type QuienCupon } from "./cupones/repo";
import type { EnvioCongelado } from "./envios/congelado";
import type { ReglaGratisSnapshot } from "./envio-gratis";
import { bloquearItems, faltantesDelPedidoEnTx, pedidoReservandoEnTx, revalidarCobroEnTx } from "./pedido-stock";
import { cuponPedidoDesde } from "./cupones/reglas";
import { cuponParaResumen } from "./cupones/ui";
import type { CuponPedido, PromocionCupon } from "./cupones/tipos";
import { validarUnidadesEnTx } from "./campanias/unidades";
import { cache } from "react";
import { and, asc, desc, eq, exists, gt, gte, inArray, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { cuponCanjes, orderItems, orders, pagoIntentos } from "@/db/schema";
import {
  ESTADOS_EN_CURSO,
  type EntregaTipoPedido,
  type CuponOrder,
  type Order,
  type OrderEstado,
  type OrderItem,
  type OrderSummary,
  type PagoEstado,
} from "@/data/orders";
import type { Product } from "@/data/products";
import { getProductosPorIds } from "./catalog";
import { nombreDeLinea } from "./nombre-linea";
import { variantesSelector } from "./variantes-flag";
import { sanearTexto } from "./pagos/detalle-proveedor";
import { vaciarCarritoTx } from "./carrito-db";
import type { CartItem } from "./carrito-cliente";
import { disponiblesEnTx, noVisiblesEnTx, ProductoNoDisponibleError, StockInsuficienteError } from "./stock-disponible";
import type { Cotizacion } from "./cotizacion";
import {
  MONEDA_PEDIDO,
  motivoNoAcreditable,
  revisionDeCuotas,
  type IntencionCobro,
  type RevisionDeCuotas,
} from "./pagos/cuotas-validacion";
import { REGLA_SIN_INTERES_NAVE } from "./pagos/nave-estados";
import type { MotivoRevisionPedido } from "./motivo-revision";
import type { InfoPago, PagoInfoOrden } from "./pagos/tipos";
import { leerFormaPrecio, type FormaPrecio } from "./pagos/opciones-cobro";
import { creditoSinPlan, motivoFormaDistinta } from "./pagos/forma-cobro";
import { hayCreditoEnUnPago } from "./lista-medio";
import { leerMediosPagoTolerante } from "./medios-pago-repo";
import {
  etiquetaEntrega,
  PAGO_LABEL,
  type EntregaTipo,
  type PagoMetodo,
} from "./envio";
import { avisarCobro } from "./pedido-avisos";
import { esPagoEnLinea, procesadorDeMedio, slugsPagoEnLinea } from "./medios-pago";
import { shopTenantId } from "./tenant";
import { shopCuentaAlegra } from "./cuenta-alegra";
import { sitioOrigenDeEntorno } from "./sitio-origen";
import type { Asignacion, EntradaAsignacion } from "./sucursales";
import {
  EnvioCambioError,
  armarEnvioPedido,
  armarTransportePedido,
  esDetalleTransporte,
  horarioDeDetalle,
  origenCompatible,
  vistaEnvioDePedido,
  type EnvioDetalle,
  type EnvioDetalleTransporte,
} from "./envio-snapshot";
import type { TransporteElegido } from "./envios/opciones";
import { transporteDeDetalle } from "./envios/vista-pedido";
import { seguimientoDePedido } from "./envios/seguimiento";
import { fechaEntrega } from "./entrega-fecha";
import type { ResultadoMetodoTienda } from "./envio-zona-tienda";
import { leerReglasVenta, leerSucursalesYZonas, type ReglasVentaTenant } from "./sucursales-repo";
import { decidirSucursalDePedido } from "./sucursales-pedido";
import { disponibleNeto } from "./sucursales-disponibilidad";
import { leerDisponibilidadBruta } from "./stock-sucursal";
import {
  leerSnapshot,
  pedidoAConfirmarPorModalidad,
  snapshotLinea,
  VentaSinStockCambioError,
  type SnapshotVentaSinStock,
} from "./venta-sin-stock";
import { leerModalidadesActivas } from "./venta-sin-stock-repo";
import {
  armarSnapshotCuenta,
  resolverCuenta,
  SLUG_TRANSFERENCIA,
  type CuentaPagoSnapshot,
} from "./cuentas-bancarias";
import { leerCuentasBancariasEnTx } from "./cuentas-bancarias-repo";
import { medioAdmiteCambio } from "./cambiar-medio-pago";
import type { PedidoParaComprobante } from "./comprobantes/pedido";
import { pedidosConComprobanteInformado } from "./comprobantes/repo";
import { medirPedidoConfirmadoInvitado, type MedicionPedidoInvitado } from "./tracking/servidor";
import { shopCuentaPrecios } from "@/lib/cuenta-alegra";

/** Formato visible del número correlativo. */
export function formatearNumero(numero: number): string {
  return `PED-${String(numero).padStart(8, "0")}`;
}

/** La columna `forma_cobro` es texto con CHECK: lectura tolerante (algo desconocido = sin forma). */
function leerForma(v: string | null | undefined): FormaPrecio | null {
  return leerFormaPrecio(v);
}

/** `numeric` de Postgres vuelve como string: convertir siempre por acá. */
const num = (v: string | null) => (v == null ? 0 : Number(v));

/**
 * Quién compra. `clerkUserId` es el ancla y siempre está; `codigo` (contacto de
 * Alegra) falta cuando el comprador no vinculó cuenta corriente.
 */
export interface DatosCliente {
  clerkUserId: string | null;
  codigo?: string;
  razonSocial?: string;
  cuit?: string;
  email?: string;
  idPriceList?: string;
  /**
   * Compra de invitado (change `compra-como-invitado`): sin cuenta de la tienda ni cliente vinculado.
   * El pedido nace con `compra_invitado = true`, `clerk_user_id` y `cliente_codigo` nulos y el email
   * normalizado en `email`.
   */
  compraInvitado?: boolean;
}

export interface DatosPedido {
  contactoNombre: string;
  contactoTelefono: string;
  entregaTipo: EntregaTipo;
  entregaCiudad?: string;
  entregaDireccion?: string;
  /** Código postal (4 dígitos), provincia, piso y depto de la entrega: un transportista los pide separados (0054). */
  entregaCp?: string | null;
  entregaProvincia?: string | null;
  entregaPiso?: string;
  entregaDepto?: string;
  /** true/false si es envío a domicilio (gratis / a coordinar); null o ausente = retiro. */
  envioGratis?: boolean | null;
  /**
   * La regla de envío gratis de la tienda que dio el gratis (change `envio-gratis-por-zona`, 0053). Ausente =
   * NULL: retiro, sin gratis por regla o gratis sólo por cupón. `cambiarMedioPedido` no la toca.
   */
  envioGratisRegla?: ReglaGratisSnapshot | null;
  /**
   * Método fijo de `envio.ts` o el `slug` de un medio de
   * `medios_pago_shop`. Sin CHECK en la base: es texto.
   */
  pagoMetodo: PagoMetodo | (string & {});
  /**
   * Cuotas sin interés elegidas (1 = un pago), ya validadas por el servidor contra las condiciones
   * del medio. El pedido se cotizó con la lista de esa cantidad. null/ausente = flag `cuotas-cobro`
   * apagado o medio sin cobro en línea.
   */
  cuotas?: number | null;
  /**
   * Forma de pago con la que se cotizó y congeló el total (change `listas-por-forma-de-pago`). Solo
   * no nula si el medio tiene precios distintos por forma; null/ausente = el cobro no valida la forma.
   */
  formaCobro?: FormaPrecio | null;
  notas?: string;
  /** Copia congelada del perfil de facturación al momento de comprar. */
  facturacion?: {
    tipoDoc: string;
    nroDoc: string;
    razonSocial: string;
    condicionIva: string;
    domicilio?: string;
  };
  /** Un operador tiene que revisar el pedido antes de facturar. */
  requiereRevision?: boolean;
  /** Por qué (el más importante; ver `motivo-revision.ts`). */
  motivoRevision?: MotivoRevisionPedido | null;
  /**
   * Clave del intento de compra, generada por el checkout. Reintentar el mismo
   * intento devuelve el pedido que ya existe en vez de crear otro.
   */
  idempotencyKey?: string;
  /** Flag `catalogo-solo-visibles`: rechaza (dentro de la transacción) productos despublicados. */
  soloVisibles?: boolean;
  /**
   * Flag `variantes-selector`: la visibilidad y el ocultamiento por sucursal se leen del overlay del
   * ancla del grupo (ver `joinOverlay`). Ausente = apagado: como siempre.
   */
  agrupar?: boolean;
  /**
   * Cupón aplicado a la `cotizacion` (spec 2026-11-01-cupones-design.md): se congela la foto en
   * `orders.cupon` y se reserva el canje en la misma transacción (`reservarCanjeEnTx`, con lock y
   * relectura). Si el canje ya no entra, `CuponCanjeError` y no se crea nada.
   */
  cupon?: { promo: PromocionCupon; quien: QuienCupon; envioGratisTienda?: boolean };
  /**
   * Sólo con el flag `sucursales` prendido: modalidad, provincia, ciudad y local de retiro con los
   * que se asigna la sucursal. `crearPedido` relee las reglas SIN caché dentro de la transacción y
   * congela `sucursal`, `sucursal_regla` y `sucursal_asignada_en`. Ausente = quedan en NULL.
   */
  sucursalEntrada?: EntradaAsignacion;
  /**
   * Flag `disponibilidad-sucursal` (junto con `sucursalEntrada`): asigna la sucursal Y el origen de
   * cada línea con el stock por sucursal (menos la reserva por sucursal) leído dentro de la
   * transacción, después de los locks por ítem; congela `reserva_vence_en` según `reglas_venta` y
   * `order_items.a_traer_de` por línea. Ausente/false = la validación de stock de siempre (vista 0012).
   */
  disponibilidadSucursal?: boolean;
  /**
   * Envío por zona resuelto al cotizar (flag `envio-por-zona`). Se congela en `orders.envio_*` /
   * `envio_detalle`; `costo_envio` sale de la cotización. Si hay asignación de sucursal, el origen se
   * re-verifica dentro de la transacción (`EnvioCambioError`). Ausente = retiro, a coordinar o flag apagado.
   */
  envioZona?: {
    resultado: ResultadoMetodoTienda;
    /** Coordenadas verificadas con las que se resolvió la zona (dato personal); null si fue por CP/localidad. */
    punto: { lat: number; lon: number } | null;
    /** Condición de origen del método (`sucursal_origen`). */
    sucursalOrigen: string | null;
  };
  /**
   * Transportista elegido (change `envios-multiproveedor`); excluyente con `envioZona`. Se congela como
   * `envio_detalle` v2. Si la sucursal que despacha no es la de su cuenta, `EnvioCambioError`.
   */
  envioTransporte?: TransporteElegido;
}

/** "Nunca vence": se guarda como `'infinity'::timestamptz` (un NULL significa "24 h desde created_at"). */
export const RESERVA_SIN_VENCIMIENTO = "infinity" as const;
export type ReservaVenceEn = Date | typeof RESERVA_SIN_VENCIMIENTO;

/** Sin reglas legibles rige el default de `reglas_venta` (7 días). */
const RESERVA_DIAS_DEFAULT = 7; // = REGLAS_VENTA_DEFAULT.reservaDias (sucursales-repo.ts)

/**
 * Hasta cuándo reserva un pedido pendiente (snapshot que se guarda en `orders.reserva_vence_en`).
 * Pago online (cualquier procesador): la ventana de siempre, 24 h. Sin cobro online: `reserva_dias` de las
 * reglas de venta; 0 = nunca vence (`'infinity'`: las vistas `stock_reservado` y
 * `stock_reservado_sucursal` leen NULL como "24 h desde created_at", nunca como "no vence"). Sin reglas (null): el default de 7 días.
 */
export function calcularReservaVenceEn(
  pagoMetodo: string,
  reglas: Pick<ReglasVentaTenant, "reservaDias"> | null,
  ahora: Date = new Date(),
): ReservaVenceEn {
  if (esPagoEnLinea(pagoMetodo)) return new Date(ahora.getTime() + VENTANA_PAGO_MS);
  const dias = reglas ? reglas.reservaDias : RESERVA_DIAS_DEFAULT;
  if (dias <= 0) return RESERVA_SIN_VENCIMIENTO;
  return new Date(ahora.getTime() + dias * 24 * 60 * 60_000);
}

/**
 * Escribe el pedido y sus líneas en una transacción.
 *
 * Solo se persisten las líneas SIN problema. La validación de que no haya
 * problemas ocurre antes, en la API: si algo llegó roto hasta acá, es preferible
 * un pedido corto que uno con una línea de total 0 que nadie va a poder cobrar.
 *
 * Es IDEMPOTENTE cuando viene `idempotencyKey`: el segundo intento con la misma
 * clave devuelve el pedido original con `repetido: true`, sin escribir nada (ni
 * siquiera vacía el carrito del servidor). La decisión la toma Postgres con un
 * índice único parcial, no un `select` previo — dos requests simultáneos
 * pasarían los dos por ese select.
 *
 * Un pedido nuevo de un usuario de Clerk vacía su carrito del servidor
 * (`shop.carts`) dentro de la misma transacción. Los ítems del pedido salen de
 * `cotizacion` (el body del request), nunca de ese carrito.
 *
 * GUARDA DE SOBREVENTA: la cotización se leyó antes de la transacción, y otro
 * checkout pudo llevarse las unidades en el medio. Por eso un pedido NUEVO, antes
 * de escribir sus líneas, toma un lock de transacción por ítem y relee el
 * disponible (stock − reservado) con la misma expresión que el catálogo. Si no
 * alcanza, tira `StockInsuficienteError` y la transacción se deshace entera. Ver
 * `bloquearItems`. El reintento idempotente no se revalida: sus líneas ya están
 * escritas y su reserva ya cuenta.
 */
export async function crearPedido(
  cliente: DatosCliente,
  datos: DatosPedido,
  cotizacion: Cotizacion,
): Promise<{
  id: string;
  numero: string;
  repetido: boolean;
  cuotas: number | null;
  /** Forma de pago congelada (null = el pedido no valida la forma). */
  formaCobro: FormaPrecio | null;
  /** Cuenta congelada de la transferencia; null = sin cuenta aplicable u otro medio de pago. */
  cuentaPago: CuentaPagoSnapshot | null;
}> {
  const lineas = cotizacion.lineas.filter((l) => !l.problema);
  if (lineas.length === 0) {
    throw new Error("No hay líneas válidas para crear el pedido");
  }

  const pedidasPorItem = new Map<string, number>();
  for (const l of lineas) pedidasPorItem.set(l.id, (pedidasPorItem.get(l.id) ?? 0) + l.qty);
  const ids = [...pedidasPorItem.keys()].sort();
  // Venta sin stock: las líneas que la cotización (servidor) dejó "a pedido". Pasan las compuertas de
  // stock; las demás se validan exactamente como siempre.
  const idsAPedido = new Set(lineas.filter((l) => l.ventaSinStock).map((l) => l.id));

  return getDb().transaction(async (tx) => {
    // Las reglas de sucursales se leen frescas acá adentro (nunca de la caché de mostrar). Sin
    // sucursales cargadas da null y el pedido sigue; retiro/envío inválido tira SucursalPedidoError.
    let asignacion: Asignacion | null = null;
    let reservaVenceEn: ReservaVenceEn | null = null;
    // Con el flag `disponibilidad-sucursal` el stock por sucursal se valida ANTES de escribir el
    // pedido (la asignación lo necesita para decidir el origen), así que los locks por ítem se
    // toman primero. Un reintento idempotente se corta antes: sus líneas ya reservan y no
    // tienen que pasar otra vez por la asignación.
    let validadoPorSucursal = false;
    if (datos.disponibilidadSucursal && datos.sucursalEntrada) {
      if (datos.idempotencyKey) {
        const [existente] = await tx
          .select({
            id: orders.id,
            numero: orders.numero,
            cuotas: orders.cuotas,
            formaCobro: orders.formaCobro,
            pagoCuenta: orders.pagoCuenta,
          })
          .from(orders)
          .where(and(eq(orders.idempotencyKey, datos.idempotencyKey), eq(orders.tenantId, shopTenantId())))
          .limit(1);
        if (existente) {
          return {
            id: existente.id,
            numero: formatearNumero(existente.numero),
            repetido: true,
            cuotas: existente.cuotas,
            formaCobro: leerForma(existente.formaCobro),
            cuentaPago: existente.pagoCuenta ?? null,
          };
        }
      }
      await bloquearItems(tx, ids);
      if (datos.soloVisibles) {
        const ocultos = await noVisiblesEnTx(tx, ids, datos.agrupar);
        if (ocultos.length > 0) throw new ProductoNoDisponibleError(ocultos);
      }
      // En serie: `leerSucursalesYZonas` lee el alcance de la tienda en un savepoint que puede fallar
      // (vista del CRM ausente) y otra consulta encolada detrás en la misma conexión abortaría.
      const sucursalesYZonas = await leerSucursalesYZonas(tx);
      const reglas = await leerReglasVenta(tx);
      const activas = sucursalesYZonas.sucursales
        .filter((s) => s.activa)
        .sort((a, b) => a.orden - b.orden || a.slug.localeCompare(b.slug))
        .map((s) => s.slug);
      if (activas.length > 0) {
        const bruta = datos.agrupar
          ? await leerDisponibilidadBruta(ids, activas, activas[0], tx, true)
          : await leerDisponibilidadBruta(ids, activas, activas[0], tx);
        // Un id que ya no está en el espejo: no hay con qué asignarlo (mismo criterio que la 0012).
        const faltan = ids.filter((id) => !(id in bruta.stockPorSucursal));
        if (faltan.length > 0) throw new StockInsuficienteError(faltan);
        asignacion = decidirSucursalDePedido(
          {
            ...datos.sucursalEntrada,
            lineas: ids.map((id) => ({
              id,
              qty: pedidasPorItem.get(id)!,
              ocultoEn: bruta.ocultoEn[id] ?? [],
              // Sin cobertura con las reglas de respaldo, sale "por pedido" de la sucursal del pedido.
              porPedido: idsAPedido.has(id),
            })),
          },
          { ...sucursalesYZonas, reglas },
          (sucursal, id) => disponibleNeto(bruta.stockPorSucursal[id], bruta.reservadoPorSucursal[id], sucursal),
        );
        validadoPorSucursal = asignacion !== null;
        reservaVenceEn = calcularReservaVenceEn(datos.pagoMetodo, reglas);
      }
    } else if (datos.sucursalEntrada) {
      asignacion = decidirSucursalDePedido(datos.sucursalEntrada, await leerSucursalesYZonas(tx));
    }
    // Envío por zona: el método se cotizó con el origen que veía el carrito; acá se comprueba contra la
    // asignación REAL (lectura fresca, con locks). Si difiere, nada se crea y la ruta recotiza.
    if (datos.envioZona && asignacion) {
      const real = { sucursal: asignacion.sucursal, conTraslado: asignacion.regla.lineasATraer.length > 0 };
      if (!origenCompatible(datos.envioZona.sucursalOrigen, real)) throw new EnvioCambioError(real);
    }
    // Transportista: cotizó la cuenta de UNA sucursal, y despacha desde ahí. Las líneas a traer no importan.
    if (datos.envioTransporte && asignacion && asignacion.sucursal !== datos.envioTransporte.cuenta) {
      throw new EnvioCambioError({ sucursal: asignacion.sucursal, conTraslado: asignacion.regla.lineasATraer.length > 0 });
    }
    // Una sola regla de reserva, con o sin sucursal y con o sin el flag: todo pedido lleva su
    // vencimiento (nunca NULL: la vista lo leería como 24 h). Sin contexto de disponibilidad se
    // leen igual las reglas, en un savepoint para que un error de lectura no aborte la
    // transacción del pedido; si no se pueden leer rige el default.
    if (reservaVenceEn === null) {
      let reglasReserva: Pick<ReglasVentaTenant, "reservaDias"> | null = null;
      try {
        reglasReserva = await tx.transaction((sp) => leerReglasVenta(sp));
      } catch {
        reglasReserva = null;
      }
      reservaVenceEn = calcularReservaVenceEn(datos.pagoMetodo, reglasReserva);
    }

    // Transferencia: la cuenta se resuelve ACÁ, con lectura fresca (nunca la caché de mostrar), la
    // sucursal ya asignada (null con el flag apagado) y el total cotizado, y se congela en el
    // pedido. Sin cuentas aplicables queda NULL: el pedido no se frena por eso.
    let cuentaPago: CuentaPagoSnapshot | null = null;
    if (datos.pagoMetodo === SLUG_TRANSFERENCIA) {
      const entrada = { sucursal: asignacion?.sucursal ?? null, total: cotizacion.total };
      const resuelta = resolverCuenta(await leerCuentasBancariasEnTx(tx), entrada);
      cuentaPago = resuelta ? armarSnapshotCuenta(resuelta, entrada) : null;
    }

    // Snapshot del envío por zona (todo NULL sin método): CRM y Shop calculan la fecha confirmada y
    // facturan desde esto, sin releer el método.
    const envioSnapshot = datos.envioTransporte
      ? armarTransportePedido(datos.envioTransporte, esPagoEnLinea(datos.pagoMetodo))
      : datos.envioZona
      ? armarEnvioPedido(datos.envioZona.resultado, {
          punto: datos.envioZona.punto,
          medioOnline: esPagoEnLinea(datos.pagoMetodo),
          ahora: new Date(),
        })
      : null;

    const [pedido] = await tx
      .insert(orders)
      .values({
        // El tenant sale SIEMPRE del entorno, nunca de `datos` ni del request:
        // la base es compartida con el CRM y este valor decide qué operadores
        // ven el pedido. Los campos se copian uno por uno a propósito: nada que
        // venga de más en `datos` llega a la fila.
        tenantId: shopTenantId(),
        // Sitio de este despliegue (entorno), nunca de headers: los mails linkean a él.
        sitioOrigen: sitioOrigenDeEntorno(),
        idempotencyKey: datos.idempotencyKey ?? null,
        clerkUserId: cliente.clerkUserId,
        clienteCodigo: cliente.codigo ?? null,
        // Cuenta de Alegra de este despliegue, SIEMPRE (también sin cliente vinculado): es la cuenta
        // a la que pertenece `cliente_codigo`, y de la que "Mis pedidos" toma la llave del código.
        clienteCuenta: shopCuentaAlegra(),
        clienteRazonSocial: cliente.razonSocial ?? null,
        clienteCuit: cliente.cuit ?? null,
        clienteEmail: cliente.email ?? null,
        compraInvitado: cliente.compraInvitado === true,
        idPriceList: cliente.idPriceList ?? null,
        contactoNombre: datos.contactoNombre,
        contactoTelefono: datos.contactoTelefono,
        entregaTipo: datos.entregaTipo,
        entregaCiudad: datos.entregaCiudad ?? null,
        entregaDireccion: datos.entregaDireccion ?? null,
        entregaCp: datos.entregaCp || null,
        entregaProvincia: datos.entregaProvincia || null,
        entregaPiso: datos.entregaPiso || null,
        entregaDepto: datos.entregaDepto || null,
        envioGratis: datos.envioGratis ?? null,
        envioGratisRegla: datos.envioGratisRegla ?? null,
        pagoMetodo: datos.pagoMetodo,
        pagoCuenta: cuentaPago,
        notas: datos.notas ?? null,
        facturacionTipoDoc: datos.facturacion?.tipoDoc ?? null,
        facturacionNroDoc: datos.facturacion?.nroDoc ?? null,
        facturacionRazonSocial: datos.facturacion?.razonSocial ?? null,
        facturacionCondicionIva: datos.facturacion?.condicionIva ?? null,
        facturacionDomicilio: datos.facturacion?.domicilio ?? null,
        requiereRevision: datos.requiereRevision ?? false,
        motivoRevision: datos.motivoRevision ?? null,
        subtotal: String(cotizacion.subtotal),
        iva: String(cotizacion.iva),
        costoEnvio: String(cotizacion.costoEnvio),
        total: String(cotizacion.total),
        ...(envioSnapshot ? { ...envioSnapshot.columnas, envioDetalle: envioSnapshot.detalle } : {}),
        // Cuotas sin interés congeladas (1 = un pago; null = flag apagado o medio sin cobro en línea).
        // El plan viejo (`cuotas_max`, `cuotas_plan`) ya no se escribe: los pedidos históricos lo conservan.
        cuotas: datos.cuotas ?? null,
        formaCobro: datos.formaCobro ?? null,
        cupon: datos.cupon && cotizacion.cupon ? cuponPedidoDesde(cotizacion.cupon, datos.cupon.promo, datos.cupon.envioGratisTienda) : null,
        sucursal: asignacion?.sucursal ?? null,
        sucursalRegla: asignacion?.regla ?? null,
        sucursalAsignadaEn: asignacion ? new Date() : null,
        reservaVenceEn:
          reservaVenceEn === RESERVA_SIN_VENCIMIENTO ? sql`'infinity'::timestamptz` : reservaVenceEn,
      })
      // El `where` acá es el predicado del índice parcial, no un filtro de
      // filas: sin él, Postgres no sabe qué índice usar para resolver el
      // conflicto y rechaza el ON CONFLICT.
      .onConflictDoNothing({
        target: orders.idempotencyKey,
        where: sql`${orders.idempotencyKey} is not null`,
      })
      .returning({ id: orders.id, numero: orders.numero, cuotas: orders.cuotas, formaCobro: orders.formaCobro });

    // Sin fila devuelta, la clave ya existía: es un reintento del mismo intento
    // de compra. Se devuelve el pedido original y NO se escriben las líneas de
    // nuevo — duplicarlas dejaría el pedido con el doble de todo.
    if (!pedido) {
      const [existente] = await tx
        .select({
          id: orders.id,
          numero: orders.numero,
          cuotas: orders.cuotas,
          formaCobro: orders.formaCobro,
          pagoCuenta: orders.pagoCuenta,
        })
        .from(orders)
        .where(
          and(
            eq(orders.idempotencyKey, datos.idempotencyKey!),
            eq(orders.tenantId, shopTenantId()),
          ),
        )
        .limit(1);

      if (!existente) {
        // El insert chocó pero la fila no aparece: solo puede pasar si algo
        // ajeno la borró en el medio. Preferible fallar que devolver un pedido
        // inventado.
        throw new Error("Conflicto de idempotencia sin pedido asociado");
      }

      return {
        id: existente.id,
        numero: formatearNumero(existente.numero),
        repetido: true,
        cuotas: existente.cuotas,
        formaCobro: leerForma(existente.formaCobro),
        cuentaPago: existente.pagoCuenta ?? null,
      };
    }

    // Pedido nuevo: todavía sin líneas, así que no se cuenta a sí mismo en la
    // reserva que se relee acá. Con el flag `disponibilidad-sucursal` ya se validó (por sucursal,
    // arriba, con los mismos locks): no se vuelve a validar contra la vista 0012.
    if (!validadoPorSucursal) {
      await bloquearItems(tx, ids);
      if (datos.soloVisibles) {
        const ocultos = await noVisiblesEnTx(tx, ids, datos.agrupar);
        if (ocultos.length > 0) throw new ProductoNoDisponibleError(ocultos);
      }
      const disponibles = await disponiblesEnTx(tx, ids);
      const faltan = ids.filter((id) => {
        if (!disponibles.has(id)) return true; // ya no está en el espejo
        if (idsAPedido.has(id)) return false; // a pedido: no se topea con el stock
        const disponible = disponibles.get(id);
        return disponible != null && disponible < pedidasPorItem.get(id)!;
      });
      if (faltan.length > 0) throw new StockInsuficienteError(faltan);
    }

    // La modalidad de cada línea a pedido se relee fresca acá (activa y con el mismo flujo que se
    // cotizó) y se congela en la línea. Sin líneas a pedido no se lee nada: el pedido es el de siempre.
    const snapshots = idsAPedido.size > 0 ? await snapshotsVentaSinStock(tx, lineas) : new Map();
    // Límite de unidades de las campañas de precios: con lock por regla y relectura, en la MISMA
    // transacción (dos compras simultáneas por la última unidad: una sola se confirma).
    await validarUnidadesEnTx(tx, lineas);
    // El canje del cupón, con su lock y relectura, ANTES de escribir las líneas (dos checkouts con el
    // mismo código único: uno solo se confirma).
    if (datos.cupon && cotizacion.cupon) {
      await reservarCanjeEnTx(tx, datos.cupon.promo, datos.cupon.quien, pedido.id, cotizacion.cupon.descuento);
    }

    await tx.insert(orderItems).values(
      lineas.map((l) => ({
        orderId: pedido.id,
        alegraItemId: l.id,
        code: l.code,
        name: l.name,
        brand: l.brand || null,
        qty: String(l.qty),
        precioUnitario: String(l.precioUnitario),
        ivaPorcentaje: String(l.ivaPorcentaje),
        subtotal: String(l.subtotal),
        iva: String(l.iva),
        total: String(l.total),
        // Línea "a traer": el origen no es la sucursal que despacha el pedido.
        aTraerDe: aTraerDe(asignacion, l.id),
        ventaSinStock: snapshots.get(l.id) ?? null,
        // Campaña de precios con la que se cotizó (trazabilidad y conteo de unidades).
        ...(l.campaniaId
          ? { campaniaId: l.campaniaId, campaniaReglaId: l.campaniaReglaId ?? null, precioNormal: l.precioNormal != null ? String(l.precioNormal) : null }
          : {}),
        // Unitario antes del cupón (sólo en las líneas que alcanzó).
        ...(l.precioSinCupon != null ? { precioSinCupon: String(l.precioSinCupon) } : {}),
      })),
    );

    // El carrito del servidor se vacía en la MISMA transacción: si el pedido no
    // se crea, el carrito queda como estaba. Sólo en esta rama (pedido nuevo):
    // el reintento idempotente de arriba ya volvió sin tocarlo, así que no vacía
    // un carrito que el usuario haya llenado después. Sin Clerk (cookie del
    // CRM) no hay carrito del servidor. Con pago en línea no: el pedido todavía
    // no es una compra; se vacía al cobrarse (`registrarCobroTx`).
    if (cliente.clerkUserId && !esPagoEnLinea(datos.pagoMetodo)) await vaciarCarritoTx(tx, cliente.clerkUserId);

    return {
      id: pedido.id,
      numero: formatearNumero(pedido.numero),
      repetido: false,
      cuotas: pedido.cuotas,
      formaCobro: leerForma(pedido.formaCobro),
      cuentaPago,
    };
  });
}

/**
 * Snapshot de la modalidad fresca de cada línea a pedido (lectura dentro de la transacción, en un
 * savepoint: si la tabla del CRM falta, no aborta la transacción). Si la modalidad ya no está activa
 * o cambió de flujo desde la cotización, tira `VentaSinStockCambioError` con esos ids: el pedido no
 * se crea y la API recotiza.
 */
async function snapshotsVentaSinStock(
  tx: Tx,
  lineas: Cotizacion["lineas"],
): Promise<Map<string, SnapshotVentaSinStock>> {
  const modalidades = await tx.transaction((sp) => leerModalidadesActivas(sp)).catch(() => []);
  const snapshots = new Map<string, SnapshotVentaSinStock>();
  const cambiaron: string[] = [];
  for (const l of lineas) {
    if (!l.ventaSinStock) continue;
    const cotizada = l.ventaSinStock;
    const fresca = modalidades.find((m) => m.id === cotizada.id);
    if (!fresca || fresca.flujo !== cotizada.flujo) cambiaron.push(l.id);
    else snapshots.set(l.id, snapshotLinea(fresca));
  }
  if (cambiaron.length > 0) throw new VentaSinStockCambioError(cambiaron);
  return snapshots;
}

/** Sucursal de la que se trae una línea si no sale de la que despacha; null si sale de ésa. */
function aTraerDe(asignacion: Asignacion | null, id: string): string | null {
  const origen = asignacion?.lineas?.find((l) => l.id === id)?.origen;
  return origen && origen !== asignacion?.sucursal ? origen : null;
}

/**
 * Busca un pedido ya creado con esta clave de intento.
 *
 * Es un atajo, no la garantía: sirve para cortar el reintento ANTES de volver a
 * cotizar contra Alegra (que son hasta 60 llamadas para descubrir algo que ya
 * sabíamos). Quien garantiza que no haya duplicados es el índice único de
 * `crearPedido`, porque dos requests simultáneos pasarían los dos por acá.
 *
 * Se filtra por dueño: la clave la elige el cliente, así que sin este filtro
 * alguien podría adivinar una clave ajena y leer el número de pedido de otro.
 */
export async function getPedidoPorClave(
  idempotencyKey: string,
  dueno: DuenoPedidos,
): Promise<{
  id: string;
  numero: string;
  cuotas: number | null;
  cuentaPago: CuentaPagoSnapshot | null;
} | null> {
  const [fila] = await getDb()
    .select({
      id: orders.id,
      numero: orders.numero,
      cuotas: orders.cuotas,
      pagoCuenta: orders.pagoCuenta,
    })
    .from(orders)
    .where(and(eq(orders.idempotencyKey, idempotencyKey), esDeSuDueno(dueno)))
    .limit(1);

  return fila
    ? {
        id: fila.id,
        numero: formatearNumero(fila.numero),
        cuotas: fila.cuotas,
        cuentaPago: fila.pagoCuenta ?? null,
      }
    : null;
}

/**
 * Reintento idempotente de un pedido de INVITADO: la clave la elige el navegador, así que se exige
 * además que el email coincida (normalizado) y que el pedido sea de invitado y todavía sin dueño.
 * Sin esto, conocer una clave alcanzaría para leer el número de pedido (y recibir un token) de otro.
 */
export async function getPedidoInvitadoPorClave(
  idempotencyKey: string,
  emailNormalizado: string,
): Promise<{
  id: string;
  numero: string;
  cuotas: number | null;
  cuentaPago: CuentaPagoSnapshot | null;
} | null> {
  const [fila] = await getDb()
    .select({
      id: orders.id,
      numero: orders.numero,
      cuotas: orders.cuotas,
      pagoCuenta: orders.pagoCuenta,
    })
    .from(orders)
    .where(
      and(
        eq(orders.idempotencyKey, idempotencyKey),
        esDeEsteTenant(),
        eq(orders.compraInvitado, true),
        isNull(orders.clerkUserId),
        isNull(orders.clienteCodigo),
        sql`lower(${orders.clienteEmail}) = ${emailNormalizado}`,
      ),
    )
    .limit(1);
  return fila
    ? { id: fila.id, numero: formatearNumero(fila.numero), cuotas: fila.cuotas, cuentaPago: fila.pagoCuenta ?? null }
    : null;
}

/**
 * Pedidos de invitado de este email que siguen sin pagar y sin cancelar, creados en la ventana (por
 * defecto 24 h): el tope de pendientes por email. Usa el índice parcial `orders_invitado_email_idx`
 * (mismo predicado: invitado, sin cuenta y sin cliente).
 *
 * Cuentan los medios manuales (transferencia, efectivo…: esperan el pago días y avisan al local al
 * crearse) y, de los medios en línea (`slugsPagoEnLinea`), sólo los que tienen un cobro EN CURSO (un
 * intento `pendiente`). Un pedido en línea cuyo cobro falló (el intento se cerró) o que nunca abrió
 * uno no cuenta: no avisa al local hasta cobrarse y su reserva vence sola a las 24 h, y contarlo
 * dejaba al comprador bloqueado por pagos que el procesador rechazó.
 */
export async function contarPendientesInvitado(
  emailNormalizado: string,
  desde: Date = new Date(Date.now() - 24 * 60 * 60_000),
  slugsPagoLinea: readonly string[] = slugsPagoEnLinea(),
): Promise<number> {
  const db = getDb();
  const cobroEnCurso = exists(
    db
      .select({ uno: sql`1` })
      .from(pagoIntentos)
      .where(
        and(eq(pagoIntentos.orderId, orders.id), eq(pagoIntentos.estado, "pendiente"), intentoDeEsteTenant()),
      ),
  );
  const cuentaParaElTope =
    slugsPagoLinea.length === 0 ? undefined : or(notInArray(orders.pagoMetodo, [...slugsPagoLinea]), cobroEnCurso);
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(orders)
    .where(
      and(
        esDeEsteTenant(),
        eq(orders.compraInvitado, true),
        isNull(orders.clerkUserId),
        isNull(orders.clienteCodigo),
        eq(orders.estado, "pendiente"),
        eq(orders.pagoEstado, "pendiente"),
        sql`lower(${orders.clienteEmail}) = ${emailNormalizado}`,
        gt(orders.createdAt, desde),
        cuentaParaElTope,
      ),
    );
  return Number(r?.n ?? 0);
}

/** Fila cruda de `orders` + sus líneas, armada como `Order` de UI. */
export type FilaOrder = typeof orders.$inferSelect;
export type FilaItem = typeof orderItems.$inferSelect;

/**
 * Sentinel que el CRM (apps/admin, `lib/pedidos-repo.ts`, `RESERVA_EMISION_SENTINEL`) escribe en
 * `factura_alegra_id` mientras reserva el pedido para emitir su factura en Alegra (ANTES de
 * llamar a la API, para que dos confirmaciones simultáneas no generen dos facturas). No es un id
 * real de Alegra: si la función del admin muere a mitad de camino (timeout, crash, deploy) puede
 * quedar colgado hasta 5 minutos. Las dos apps NO comparten código — este valor se duplica a
 * mano y tiene que coincidir con el de admin si algún día cambia.
 */
const RESERVA_EMISION_SENTINEL_ADMIN = "__reservando_emision__";

/**
 * Arma el `Order` de UI. `productos` es el espejo del catálogo para los ítems
 * de las líneas (ver `productosDeLineas`): de ahí salen el nombre real, el
 * código y la foto. Un ítem que ya no está en el espejo cae al snapshot de la
 * línea.
 *
 * @internal Exportada para testearla sin base; el resto del código consume
 * `listarPedidos` / `getPedido`.
 */
export function armarOrder(
  fila: FilaOrder,
  items: FilaItem[],
  productos: ReadonlyMap<string, Product> = new Map(),
  comprobanteInformado = false,
  pagoEnProceso = false,
): Order {
  return {
    id: fila.id,
    numero: formatearNumero(fila.numero),
    fecha: fila.createdAt.toISOString(),
    estado: fila.estado as OrderEstado,
    pagoEstado: fila.pagoEstado as PagoEstado,
    metodoPago: PAGO_LABEL[fila.pagoMetodo as PagoMetodo] ?? fila.pagoMetodo,
    pagoMetodoSlug: fila.pagoMetodo,
    ...(fila.sucursal ? { sucursal: fila.sucursal } : {}),
    // La cuenta congelada al pedir (transferencia); sin snapshot, las vistas muestran el mensaje neutro.
    ...(fila.pagoCuenta ? { cuentaPago: fila.pagoCuenta } : {}),
    metodoEntrega: etiquetaEntrega(fila.entregaTipo, fila.entregaCiudad, fila.entregaDireccion),
    entregaTipo: fila.entregaTipo as EntregaTipoPedido,
    entregaCiudad: fila.entregaCiudad ?? undefined,
    entregaDireccion: fila.entregaDireccion ?? undefined,
    subtotal: num(fila.subtotal),
    iva: num(fila.iva),
    costoEnvio: num(fila.costoEnvio),
    total: num(fila.total),
    // Mientras el admin tiene una emisión reservada (o colgada), no hay factura real todavía:
    // no se le ofrece al cliente un botón "Factura" que apuntaría a un PDF inexistente.
    ...(fila.facturaAlegraId && fila.facturaAlegraId !== RESERVA_EMISION_SENTINEL_ADMIN
      ? { facturaId: fila.facturaAlegraId }
      : {}),
    ...(fila.facturaNumero ? { facturaNumero: fila.facturaNumero } : {}),
    ...(comprobanteInformado ? { comprobanteInformado: true } : {}),
    ...(pagoEnProceso ? { pagoEnProceso: true } : {}),
    ...(pedidoAConfirmarPorModalidad(
      fila.pagoMetodo,
      items.map((i) => ({ ventaSinStock: leerSnapshot(i.ventaSinStock) })),
    )
      ? { aConfirmar: true }
      : {}),
    ...(vistaEnvioDePedido(fila) ? { envio: vistaEnvioDePedido(fila)! } : {}),
    ...(transporteDeDetalle(fila.envioDetalle) ? { transporte: transporteDeDetalle(fila.envioDetalle)! } : {}),
    cupon: cuponDeOrder(fila, items),
    items: items.map((i): OrderItem => {
      const producto = productos.get(i.alegraItemId);
      const imagen = producto?.images?.[0];
      // Del snapshot: un pedido sigue mostrando el texto aunque la modalidad se haya borrado.
      const aPedido = leerSnapshot(i.ventaSinStock)?.texto;
      // Con cupón la línea se muestra sin él: el descuento va en una sola línea del resumen.
      const antes = montosSinCupon(i);
      return {
        id: i.alegraItemId,
        name: i.name,
        brand: i.brand ?? "",
        code: i.code,
        qty: num(i.qty),
        price: antes ? antes.unitario : num(i.precioUnitario),
        total: antes ? antes.total : num(i.total),
        nombreVisible: (producto && nombreDeLinea(producto)) || i.name,
        codigo: i.code || producto?.sku || i.name,
        ...(imagen ? { imagen } : {}),
        ...(aPedido ? { aPedido } : {}),
      };
    }),
  };
}

const redondear2 = (n: number) => Math.round(n * 100) / 100;

/** Montos de una línea ANTES del cupón (sólo las que alcanzó); null = la línea no tiene cupón. */
function montosSinCupon(i: FilaItem): { unitario: number; subtotal: number; total: number } | null {
  if (i.precioSinCupon == null) return null;
  const unitario = num(i.precioSinCupon);
  const subtotal = redondear2(unitario * num(i.qty));
  return { unitario, subtotal, total: redondear2(subtotal + redondear2(subtotal * (num(i.ivaPorcentaje) / 100))) };
}

/** La línea del cupón del pedido y el subtotal / impuestos de antes del cupón (Mi cuenta). */
function cuponDeOrder(fila: FilaOrder, items: FilaItem[]): CuponOrder | null {
  const linea = cuponParaResumen(fila.cupon);
  if (!linea) return null;
  const subtotalAntes = redondear2(items.reduce((a, i) => a + (montosSinCupon(i)?.subtotal ?? num(i.subtotal)), 0));
  const ivaAntes = redondear2(num(fila.total) + linea.descuento - subtotalAntes - num(fila.costoEnvio));
  return { ...linea, subtotalAntes, ivaAntes };
}

/**
 * Espejo del catálogo para las líneas: UNA consulta con los ids sin repetir,
 * sin filtro de estado ni de visibilidad (un pedido viejo sigue mostrando el
 * nombre de un ítem despublicado). Sin líneas no consulta.
 */
async function productosDeLineas(items: FilaItem[]): Promise<Map<string, Product>> {
  // Flag `variantes-selector`: nombre "Modelo / Opción" y foto propia de la variante (ver `armarOrder`).
  const agrupar = await variantesSelector();
  const ids = [...new Set(items.map((i) => i.alegraItemId))];
  return agrupar ? getProductosPorIds(shopCuentaPrecios(), ids, { agrupar: true }) : getProductosPorIds(shopCuentaPrecios(), ids);
}

/**
 * A quién le pertenecen los pedidos que se están pidiendo.
 *
 * Son dos llaves porque hay dos historias que unificar: lo que compró esta
 * cuenta de acceso, y lo que compró esta cuenta corriente (posiblemente desde
 * el portal viejo del CRM, antes de que existiera Clerk).
 */
export interface DuenoPedidos {
  clerkUserId: string | null;
  clienteCodigo?: string;
  /**
   * Tercera llave, del invitado (change `compra-como-invitado`): el id del ÚNICO pedido que un token
   * firmado vigente le autoriza (`lib/invitado-acceso.ts`, que la completa sólo después de verificar
   * firma, propósito, tenant y vencimiento). Da acceso a ese pedido y a ninguno más, y sólo si es de
   * invitado y todavía sin dueño (ver `esDeSuDueno`). Las listas la descartan (`soloCuenta`).
   */
  invitadoOrderId?: string;
}

/**
 * El dueño sin la llave del invitado, para lo que lista o resume pedidos: el invitado no tiene
 * "Mis pedidos", sólo el pedido puntual que su token autoriza.
 */
function soloCuenta(dueno: DuenoPedidos): DuenoPedidos {
  return { clerkUserId: dueno.clerkUserId, clienteCodigo: dueno.clienteCodigo };
}

/**
 * El pedido es de este Shop. `orders` vive en la base del CRM, que es
 * multi-tenant: toda consulta que no pase por `esDeSuDueno` tiene que llevar
 * esto a mano (cobros, webhook, reconciliación).
 */
function esDeEsteTenant() {
  return eq(orders.tenantId, shopTenantId());
}

/**
 * Condición de pertenencia: del tenant de este Shop Y de quien lo pide.
 *
 * El tenant va acá adentro y no en cada consulta para que sea imposible
 * olvidarlo: todo lo que el comprador lee o toca (Mis compras, detalle,
 * resumen, idempotencia, rescate, pago, cancelar) pasa por esta función.
 *
 * Devuelve `false` literal si no hay ninguna llave de dueño: sin esto, un dueño
 * vacío se traduciría en un WHERE sin dueño y la consulta devolvería los
 * pedidos de TODOS los clientes.
 */
function esDeSuDueno(dueno: DuenoPedidos) {
  const condiciones = [];
  if (dueno.clerkUserId) {
    condiciones.push(eq(orders.clerkUserId, dueno.clerkUserId));
  }
  if (dueno.clienteCodigo) {
    // El código del cliente vale SÓLO en su cuenta de Alegra: los ids no son únicos entre cuentas, y
    // el contacto 123 de una cuenta es otra empresa en la otra. Sin esto, un cliente vinculado en un
    // despliegue vería los pedidos de otro cliente con el mismo id en otra cuenta.
    condiciones.push(
      and(eq(orders.clienteCodigo, dueno.clienteCodigo), eq(orders.clienteCuenta, shopCuentaAlegra())),
    );
  }
  if (dueno.invitadoOrderId) {
    // Un pedido de invitado SIN dueño: uno con cuenta (clerk_user_id o cliente_codigo) o hecho con
    // cuenta (compra_invitado = false) no se abre con un token de invitado, aunque el id coincida.
    condiciones.push(
      and(
        eq(orders.id, dueno.invitadoOrderId),
        eq(orders.compraInvitado, true),
        isNull(orders.clerkUserId),
        isNull(orders.clienteCodigo),
      ),
    );
  }
  const deSuDueno = condiciones.length === 0 ? sql`false` : or(...condiciones);
  return and(esDeEsteTenant(), deSuDueno);
}

/**
 * Ids de los pedidos con al menos un comprobante informado: UNA consulta agrupada por todos los
 * pedidos, y sólo por los de transferencia con pago pendiente (los únicos que muestran el aviso).
 * Si la lectura falla, la vista se arma igual, sin saber de comprobantes.
 */
async function comprobantesInformadosDe(filas: FilaOrder[]): Promise<Set<string>> {
  const ids = filas
    .filter((f) => f.pagoMetodo === SLUG_TRANSFERENCIA && f.pagoEstado === "pendiente")
    .map((f) => f.id);
  return pedidosConComprobanteInformado(shopTenantId(), ids).catch(() => new Set<string>());
}

/**
 * Ids de los pedidos con un cobro en línea YA enviado al procesador y sin resolver (un intento
 * `pendiente` con referencia): una consulta agrupada, sólo para los pedidos que pueden estar así. Si la
 * lectura falla, la vista se arma igual, como "pago pendiente".
 */
async function pagosEnProcesoDe(filas: FilaOrder[]): Promise<Set<string>> {
  const ids = filas
    .filter((f) => f.estado === "pendiente" && f.pagoEstado === "pendiente" && esPagoEnLinea(f.pagoMetodo))
    .map((f) => f.id);
  if (ids.length === 0) return new Set();
  try {
    const abiertos = await getDb()
      .selectDistinct({ orderId: pagoIntentos.orderId })
      .from(pagoIntentos)
      .where(
        and(
          inArray(pagoIntentos.orderId, ids),
          eq(pagoIntentos.estado, "pendiente"),
          sql`${pagoIntentos.referencia} is not null`,
          intentoDeEsteTenant(),
        ),
      );
    return new Set(abiertos.map((a) => a.orderId));
  } catch {
    return new Set();
  }
}

/**
 * Pedidos de un cliente, del más nuevo al más viejo.
 *
 * Dos queries y un agrupado en memoria en vez de un join: con el join, un pedido
 * de 40 líneas se repite 40 veces en el resultado y hay que deduplicar igual.
 * Una tercera trae el nombre real y la foto de todos los ítems juntos.
 */
export async function listarPedidos(
  dueno: DuenoPedidos,
  limite = 50,
): Promise<Order[]> {
  const db = getDb();

  const filas = await db
    .select()
    .from(orders)
    .where(esDeSuDueno(soloCuenta(dueno)))
    .orderBy(desc(orders.createdAt))
    .limit(limite);

  if (filas.length === 0) return [];

  const items = await db
    .select()
    .from(orderItems)
    .where(
      inArray(
        orderItems.orderId,
        filas.map((f) => f.id),
      ),
    );

  const porPedido = new Map<string, FilaItem[]>();
  for (const item of items) {
    const lista = porPedido.get(item.orderId);
    if (lista) lista.push(item);
    else porPedido.set(item.orderId, [item]);
  }

  const productos = await productosDeLineas(items);
  const conComprobante = await comprobantesInformadosDe(filas);
  const enProceso = await pagosEnProcesoDe(filas);
  return filas.map((f) =>
    armarOrder(f, porPedido.get(f.id) ?? [], productos, conComprobante.has(f.id), enProceso.has(f.id)),
  );
}

/**
 * `cache()` memoiza por identidad de cada argumento: por eso la versión
 * cacheada recibe las llaves del dueño como primitivos y no el objeto (dos
 * `{ clerkUserId, clienteCodigo }` iguales armados en lugares distintos no
 * compartirían resultado).
 */
const getPedidoCacheado = cache(async function getPedidoCacheado(
  id: string,
  clerkUserId: string | null,
  clienteCodigo: string | undefined,
  invitadoOrderId: string | undefined,
): Promise<Order | null> {
  const db = getDb();
  const [fila] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), esDeSuDueno({ clerkUserId, clienteCodigo, invitadoOrderId })))
    .limit(1);

  if (!fila) return null;

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, fila.id));

  const conComprobante = await comprobantesInformadosDe([fila]);
  const enProceso = await pagosEnProcesoDe([fila]);
  const order = armarOrder(fila, items, await productosDeLineas(items), conComprobante.has(fila.id), enProceso.has(fila.id));
  if (!order.transporte) return order;
  const seguimiento = await seguimientoDePedido(fila.id);
  return seguimiento ? { ...order, transporte: { ...order.transporte, seguimiento } } : order;
});

/**
 * Un pedido puntual, solo si pertenece a quien lo pide. Memoizado por request
 * (`cache()`): la página del detalle y el breadcrumb lo comparten.
 */
export function getPedido(id: string, dueno: DuenoPedidos): Promise<Order | null> {
  return getPedidoCacheado(id, dueno.clerkUserId, dueno.clienteCodigo, dueno.invitadoOrderId);
}

// --- Pago online -----------------------------------------------------------

/** Lo mínimo que necesita la ruta de pago, ya validado contra el dueño. */
export interface PedidoParaPago {
  id: string;
  numero: string;
  total: number;
  pagoEstado: PagoEstado;
  pagoMetodo: string;
  clienteEmail: string | null;
  facturacionTipoDoc: string | null;
  facturacionNroDoc: string | null;
  /** Congelado al crear el pedido. null = legacy / sin oferta leíble. */
  cuotas: number | null;
  /**
   * Forma de pago congelada (change `listas-por-forma-de-pago`). null = pedido anterior o sin precios
   * por forma: no se valida. Opcional en el tipo por los dobles de prueba.
   */
  formaCobro?: FormaPrecio | null;
  /** Marca de revisión del pago (`monto_distinto`, `forma_distinta`...): un pedido con marca no se recotiza ni se cobra de nuevo. */
  pagoRevision?: string | null;
  /** Estado del pedido (no del pago): sólo se cobra uno `pendiente`. */
  estado: OrderEstado;
  creadoEn: Date;
  /** Contacto y entrega congelados (opcionales en el tipo: los dobles de prueba de Mercado Pago no los traen): alimentan el control de fraude del procesador (Payway). */
  contactoNombre?: string;
  contactoTelefono?: string;
  entregaTipo?: string;
  entregaCiudad?: string | null;
  entregaDireccion?: string | null;
  facturacionDomicilio?: string | null;
  /**
   * Cuenta de cobro (opcionales en el tipo por los dobles de prueba): `orders.sucursal` y la sucursal que
   * factura si la zona lo fuerza (`sucursal_regla.facturaSucursal`). Inmutables tras crear el pedido.
   */
  sucursal?: string | null;
  facturaSucursal?: string | null;
}

/** `sucursal_regla.facturaSucursal` del snapshot congelado (null si no hay regla o no fuerza). */
function facturaSucursalDe(regla: { facturaSucursal?: string | null } | null | undefined): string | null {
  return regla?.facturaSucursal ?? null;
}

/**
 * Lo que hace falta de un pedido para saber con qué cuenta se cobra (`cuentaPrevistaDelPedido`). Sin
 * filtro de dueño: sólo lo usan rutas que ya validaron el pedido. null si no existe en este tenant.
 */
export async function cuentaDelPedido(
  id: string,
): Promise<{ sucursal: string | null; facturaSucursal: string | null } | null> {
  const [fila] = await getDb()
    .select({ sucursal: orders.sucursal, sucursalRegla: orders.sucursalRegla })
    .from(orders)
    .where(and(eq(orders.id, id), esDeEsteTenant()))
    .limit(1);
  return fila ? { sucursal: fila.sucursal ?? null, facturaSucursal: facturaSucursalDe(fila.sucursalRegla) } : null;
}

/**
 * Cuánto tiempo después de creado se puede cobrar un pedido online. Es la misma
 * ventana en la que el checkout lo retoma (`pedidoPendienteMasReciente`): pasado
 * eso el comprador lo ve en "Mis pedidos" para pagarlo por otra vía, y cobrarlo
 * igual sería cobrar un total congelado hace días.
 */
export const VENTANA_PAGO_MS = 24 * 60 * 60_000;

/**
 * Por qué NO se puede cobrar un pedido, o null si se puede.
 *
 * Sin esto se podía pagar un pedido cancelado (por el cliente o por un
 * operador), o uno de hace semanas con precios viejos: la ruta solo miraba
 * dueño, método y "ya pagado".
 */
export function motivoNoCobrable(
  pedido: Pick<PedidoParaPago, "estado" | "creadoEn"> & Partial<Pick<PedidoParaPago, "pagoRevision">>,
  ahora = Date.now(),
): "cancelado" | "en_curso" | "vencido" | "en_revision" | null {
  if (pedido.estado === "cancelado") return "cancelado";
  // Un pago ya cobrado quedó marcado para revisión (`forma_distinta`, `monto_distinto`...): no se vuelve
  // a cobrar hasta que un operador lo resuelva.
  if (pedido.pagoRevision) return "en_revision";
  // Confirmado, en preparación, etc.: un operador ya lo está manejando y el
  // pago se coordina con él.
  if (pedido.estado !== "pendiente") return "en_curso";
  if (ahora - pedido.creadoEn.getTime() > VENTANA_PAGO_MS) return "vencido";
  return null;
}

/**
 * Trae un pedido para cobrarlo, SOLO si es de quien lo pide.
 *
 * El total sale de acá y de ningún otro lado: es el número congelado en la
 * transacción que creó el pedido. Que el monto no venga del browser es la
 * regla que sostiene todo lo demás (§2 de docs/pagos-mercadopago.md).
 */
export async function getPedidoParaPago(
  id: string,
  dueno: DuenoPedidos,
): Promise<PedidoParaPago | null> {
  const [fila] = await getDb()
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), esDeSuDueno(dueno)))
    .limit(1);

  if (!fila) return null;

  return {
    id: fila.id,
    numero: formatearNumero(fila.numero),
    total: num(fila.total),
    pagoEstado: fila.pagoEstado as PagoEstado,
    pagoMetodo: fila.pagoMetodo,
    clienteEmail: fila.clienteEmail,
    facturacionTipoDoc: fila.facturacionTipoDoc,
    facturacionNroDoc: fila.facturacionNroDoc,
    cuotas: fila.cuotas,
    formaCobro: leerForma(fila.formaCobro),
    pagoRevision: fila.pagoRevision ?? null,
    estado: fila.estado as OrderEstado,
    creadoEn: fila.createdAt,
    contactoNombre: fila.contactoNombre,
    contactoTelefono: fila.contactoTelefono,
    entregaTipo: fila.entregaTipo,
    entregaCiudad: fila.entregaCiudad,
    entregaDireccion: fila.entregaDireccion,
    facturacionDomicilio: fila.facturacionDomicilio,
    sucursal: fila.sucursal ?? null,
    facturaSucursal: facturaSucursalDe(fila.sucursalRegla),
  };
}

/** Qué muestra `/pagar/[token]` de un pedido (change `compra-como-invitado`, S3). */
export type PedidoParaLink = "disponible" | "pagado" | "cancelado" | "no_disponible";

/**
 * Estado de un pedido para el link «Pagar su pedido». SIN dueño: la autorización es la firma del link
 * (ya verificada por quien llama). Sólo pedidos de INVITADO sin cuenta, de este tenant: uno con cuenta
 * (o ya reclamado) responde igual que uno inexistente. `disponible` = pendiente, con cobro en línea y
 * todavía cobrable (`motivoNoCobrable`); `pagado` = ya cobrado (sin detalle); `cancelado` = cancelado
 * (p. ej. por el propio invitado desde el link: así lo ve al volver a abrirlo); lo demás (vencido, en
 * revisión, en curso, otro medio, inexistente) es `no_disponible`, siempre la misma respuesta.
 */
export async function getPedidoParaLink(orderId: string, ahora = Date.now()): Promise<PedidoParaLink> {
  const [fila] = await getDb()
    .select({
      estado: orders.estado,
      pagoEstado: orders.pagoEstado,
      pagoMetodo: orders.pagoMetodo,
      pagoRevision: orders.pagoRevision,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(
      and(
        eq(orders.id, orderId),
        esDeEsteTenant(),
        eq(orders.compraInvitado, true),
        isNull(orders.clerkUserId),
        isNull(orders.clienteCodigo),
      ),
    )
    .limit(1);
  if (!fila) return "no_disponible";
  if (fila.pagoEstado === "pagado") return "pagado";
  if (!esPagoEnLinea(fila.pagoMetodo)) return "no_disponible";
  if (fila.estado === "cancelado") return "cancelado";
  if (motivoNoCobrable({ estado: fila.estado as OrderEstado, creadoEn: fila.createdAt, pagoRevision: fila.pagoRevision ?? null }, ahora)) {
    return "no_disponible";
  }
  return "disponible";
}

/**
 * Líneas del pedido para el control de fraude del procesador: código o id de Alegra como SKU, nombre,
 * cantidad y total de la línea (con IVA, en pesos). Sólo se llama con un pedido que ya pasó por
 * `getPedidoParaPago` (dueño verificado).
 */
export async function getItemsParaAntifraude(
  pedidoId: string,
): Promise<{ sku: string; nombre: string; cantidad: number; total: number }[]> {
  const filas = await getDb()
    .select({
      alegraItemId: orderItems.alegraItemId,
      code: orderItems.code,
      name: orderItems.name,
      qty: orderItems.qty,
      total: orderItems.total,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, pedidoId))
    .orderBy(asc(orderItems.name));
  return filas.map((f) => ({
    sku: f.code?.trim() || f.alegraItemId,
    nombre: f.name,
    cantidad: num(f.qty),
    total: num(f.total),
  }));
}

/**
 * Trae un pedido para informar el pago de su transferencia (comprobante), SOLO si es de quien
 * lo pide (`esDeSuDueno`: del tenant y de su usuario o su cuenta corriente). Un pedido ajeno
 * responde igual que uno inexistente. El monto precargado sale de acá (total congelado).
 */
export async function getPedidoParaComprobante(
  id: string,
  dueno: DuenoPedidos,
): Promise<PedidoParaComprobante | null> {
  const [fila] = await getDb()
    .select()
    .from(orders)
    // Subir comprobante es de cuenta: el invitado informa el pago por WhatsApp o mail (no hay token).
    .where(and(eq(orders.id, id), esDeSuDueno(soloCuenta(dueno))))
    .limit(1);

  if (!fila) return null;

  return {
    id: fila.id,
    numero: formatearNumero(fila.numero),
    total: num(fila.total),
    pagoMetodo: fila.pagoMetodo,
    pagoEstado: fila.pagoEstado,
    estado: fila.estado,
    clienteRazonSocial: fila.clienteRazonSocial,
    facturacionRazonSocial: fila.facturacionRazonSocial,
    contactoNombre: fila.contactoNombre,
    clienteCuit: fila.clienteCuit,
    facturacionNroDoc: fila.facturacionNroDoc,
    clienteEmail: fila.clienteEmail,
  };
}

/** "PED-00000042" de un pedido del tenant, o null si no existe (para el mail del comprobante). */
export async function numeroDePedido(tenantId: string, id: string): Promise<string | null> {
  const [fila] = await getDb()
    .select({ numero: orders.numero })
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.tenantId, tenantId)))
    .limit(1);
  return fila ? formatearNumero(fila.numero) : null;
}

/** Lo que se persiste de un intento de cobro, venga de la ruta o del webhook. */
export interface ResultadoCobro {
  proveedor: string;
  referencia: string;
  estado: PagoEstado;
  detalle: string;
  medio?: string;
  /** true si el proveedor informó un contracargo o una devolución. */
  reversion?: boolean;
  /** Cuotas reales del cobro, si el proveedor las informó. */
  cuotas?: number;
  /** Total pagado con interés, si el proveedor lo informó. */
  totalPagado?: number;
  /** Moneda del pago (ISO 4217), si el proveedor la informó. Otra que `MONEDA_PEDIDO` no acredita. */
  moneda?: string;
  /** Medio con el que se cobró (marca, tipo, últimos 4…), si el proveedor lo informó. */
  info?: InfoPago;
  /**
   * Pendiente porque el comprador puede reintentar un rechazo (ver `EstadoPago.rechazoReintentable`). NO
   * reabre un intento ya cerrado: el comprador pasó a otro medio y trabaría su pago.
   */
  rechazoReintentable?: boolean;
  /**
   * Cuenta de cobro (slug de la sucursal) con la que se cobró y la que le correspondía al pedido. Sólo se
   * usan al CREAR la fila del intento (un pago que el webhook recupera sin reserva: la cuenta es la que
   * firmó el aviso). Una fila existente conserva la cuenta con la que se reservó.
   */
  cuenta?: string;
  cuentaPrevista?: string | null;
}

/** Prefijo del detalle de un intento cerrado porque el procesador rechazó las credenciales de su cuenta. */
export const DETALLE_CREDENCIALES_RECHAZADAS = "credenciales_rechazadas:";

/** `credenciales_rechazadas:<cuenta>`, con `:cliente` si lo informó el navegador (no el procesador). */
export function detalleCredencialesRechazadas(cuenta: string, origen: "servidor" | "cliente" = "servidor"): string {
  return `${DETALLE_CREDENCIALES_RECHAZADAS}${cuenta}${origen === "cliente" ? ":cliente" : ""}`;
}

/** Cuenta del detalle `credenciales_rechazadas:<cuenta>[:cliente]`, o null si no es uno de esos. */
export function cuentaDeDetalleRechazo(detalle: string | null | undefined): string | null {
  if (!detalle?.startsWith(DETALLE_CREDENCIALES_RECHAZADAS)) return null;
  const cuenta = detalle.slice(DETALLE_CREDENCIALES_RECHAZADAS.length).split(":")[0];
  return cuenta || null;
}

/**
 * `orders.pago_info` a escribir: el medio del intento decisivo más su cuenta de cobro (y la prevista sólo
 * si fue otra). La cuenta va cuando el pedido queda pagado o junto con el medio informado; un intento
 * anterior a la 0035 (sin cuenta) no agrega las claves. null = no se toca `pago_info`.
 */
export function pagoInfoDelCobro(
  decisivo: { info: InfoPago | null; cuenta: string | null; cuentaPrevista: string | null },
  pagado: boolean,
): PagoInfoOrden | null {
  const conCuenta = Boolean(decisivo.cuenta) && (pagado || Boolean(decisivo.info));
  if (!decisivo.info && !conCuenta) return null;
  return {
    ...(decisivo.info ?? {}),
    ...(conCuenta ? { cuentaCobro: decisivo.cuenta as string } : {}),
    ...(conCuenta && decisivo.cuentaPrevista && decisivo.cuentaPrevista !== decisivo.cuenta
      ? { cuentaCobroPrevista: decisivo.cuentaPrevista }
      : {}),
  };
}

/**
 * Columnas de cuotas reales a escribir. Sólo las que vinieron y son válidas:
 * un evento sin esos datos no pisa lo que ya se guardó. `orders.total` NO se
 * toca nunca: es lo que se cotizó; el interés vive en `pago_total_pagado`.
 */
export function camposCuotasCobro(
  cobro: ResultadoCobro,
): { pagoCuotas?: number; pagoTotalPagado?: string } {
  const campos: { pagoCuotas?: number; pagoTotalPagado?: string } = {};
  if (Number.isInteger(cobro.cuotas) && (cobro.cuotas as number) >= 1) campos.pagoCuotas = cobro.cuotas;
  if (typeof cobro.totalPagado === "number" && Number.isFinite(cobro.totalPagado) && cobro.totalPagado >= 0) {
    campos.pagoTotalPagado = cobro.totalPagado.toFixed(2);
  }
  return campos;
}

/**
 * ¿Se permite pasar de `actual` a `nuevo`?
 *
 * Las notificaciones llegan desordenadas y repetidas. Sin estas reglas, un
 * evento viejo puede desmarcar un pago bueno y dejar un pedido cobrado como
 * pendiente — que es peor que no procesarlo, porque nadie se entera.
 *
 * - De `pagado` NO se baja, salvo contracargo o devolución: ahí la plata
 *   efectivamente se fue y el pedido tiene que reflejarlo.
 * - De `fallido` sí se sube: un reintento exitoso es legítimo.
 */
export function transicionPermitida(
  actual: PagoEstado,
  nuevo: PagoEstado,
  reversion = false,
): boolean {
  if (actual === nuevo) return false;
  if (actual === "pagado") return reversion && nuevo === "fallido";
  return true;
}

/** Filtro de tenant para `pago_intentos`, igual que `esDeEsteTenant` para `orders`. */
function intentoDeEsteTenant() {
  return eq(pagoIntentos.tenantId, shopTenantId());
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

interface FilaIntento {
  id: string;
  referencia: string | null;
  estado: PagoEstado;
}

const columnasIntento = {
  id: pagoIntentos.id,
  referencia: pagoIntentos.referencia,
  estado: pagoIntentos.estado,
};

/**
 * La fila de `pago_intentos` que corresponde a este cobro. En orden:
 *
 * 1. La que ya tiene esta referencia (evento repetido, o el webhook que llegó
 *    antes que la respuesta de la ruta). Si además la ruta traía una reserva
 *    propia, esa reserva sobra y se borra: el pago ya quedó anotado.
 * 2. La reserva abierta del pedido (sin referencia todavía): la de la ruta, o
 *    la que dejó un timeout y ahora reclama el webhook.
 * 3. Si no hay ninguna, una fila nueva: un pago que el webhook recuperó por
 *    `external_reference` y que la base no conocía.
 */
async function intentoDelCobro(
  tx: Tx,
  pedidoId: string,
  cobro: ResultadoCobro,
  intentoId?: string,
): Promise<FilaIntento & { nuevo: boolean }> {
  if (cobro.referencia) {
    const [porReferencia] = await tx
      .select(columnasIntento)
      .from(pagoIntentos)
      .where(
        and(
          eq(pagoIntentos.proveedor, cobro.proveedor),
          eq(pagoIntentos.referencia, cobro.referencia),
          intentoDeEsteTenant(),
        ),
      )
      .limit(1);
    if (porReferencia) {
      if (intentoId && intentoId !== porReferencia.id) {
        await tx
          .delete(pagoIntentos)
          .where(and(eq(pagoIntentos.id, intentoId), isNull(pagoIntentos.referencia), intentoDeEsteTenant()));
      }
      return { ...porReferencia, estado: porReferencia.estado as PagoEstado, nuevo: false };
    }
  }

  const [reserva] = await tx
    .select(columnasIntento)
    .from(pagoIntentos)
    .where(
      and(
        eq(pagoIntentos.orderId, pedidoId),
        intentoId ? eq(pagoIntentos.id, intentoId) : undefined,
        isNull(pagoIntentos.referencia),
        eq(pagoIntentos.estado, "pendiente"),
        intentoDeEsteTenant(),
      ),
    )
    .limit(1);
  if (reserva) return { ...reserva, estado: reserva.estado as PagoEstado, nuevo: false };

  const [creada] = await tx
    .insert(pagoIntentos)
    .values({
      tenantId: shopTenantId(),
      orderId: pedidoId,
      proveedor: cobro.proveedor,
      referencia: cobro.referencia || null,
      estado: "pendiente",
      ...(cobro.cuenta ? { cuenta: cobro.cuenta, cuentaPrevista: cobro.cuentaPrevista ?? null } : {}),
    })
    .returning(columnasIntento);
  return { ...creada, estado: creada.estado as PagoEstado, nuevo: true };
}

/**
 * Estado del pago del PEDIDO a partir de todos sus intentos.
 *
 * - Con un intento cobrado, el pedido está pagado: la plata entró, aunque haya
 *   otros rechazados o abiertos.
 * - Sin cobrados, alcanza un intento abierto para que siga pendiente.
 * - Si todos se cayeron, fallido.
 */
export function estadoDelPedido(estados: PagoEstado[]): PagoEstado | null {
  if (estados.length === 0) return null;
  if (estados.includes("pagado")) return "pagado";
  if (estados.includes("pendiente")) return "pendiente";
  return "fallido";
}

/** Motivo por el que un operador tiene que revisar el pago. Ver `orders.pago_revision`. */
export type PagoRevision =
  | "cobro_duplicado"
  | "pagado_cancelado"
  | RevisionDeCuotas
  | "forma_distinta"
  /** Pago aprobado de un pedido que ya no reservaba y el stock no alcanza (change `pedidos-abandonados`). */
  | "sin_stock";

/**
 * ¿Hay que revisar este pago? Se recalcula en cada evento, así que una
 * devolución procesada en el proveedor limpia la marca sola.
 */
export function revisionDelPago(
  cobrados: number,
  estadoPago: PagoEstado,
  estadoPedido: OrderEstado,
): PagoRevision | null {
  if (cobrados > 1) return "cobro_duplicado";
  if (estadoPago === "pagado" && estadoPedido === "cancelado") return "pagado_cancelado";
  return null;
}

/**
 * Guarda el resultado de un cobro: primero en su intento, después el resumen
 * en el pedido.
 *
 * Idempotente por dos vías: el índice único sobre `(proveedor, referencia)` de
 * `pago_intentos`, y el chequeo de transición por intento. Reprocesar el mismo
 * evento no cambia nada.
 *
 * `intentoId` es la reserva que abrió la ruta de cobro (`reservarIntento`); el
 * webhook y la reconciliación no la pasan.
 *
 * Devuelve `true` si algo cambió, para poder distinguir en los logs un evento
 * nuevo de un reintento de Mercado Pago.
 */
export async function registrarCobro(
  pedidoId: string,
  cobro: ResultadoCobro,
  /**
   * `avisar: false` = sin mail al comprador. Lo usa la cancelación de un intento abierto:
   * ese "fallido" lo pidió el propio comprador al cambiar de medio, no es un rechazo.
   */
  opciones: { intentoId?: string; avisar?: boolean } = {},
): Promise<boolean> {
  const resultado = await registrarCobroTx(pedidoId, cobro, opciones.intentoId);
  // Compra de invitado recién pagada: `pedido_confirmado` se mide ACÁ, en el servidor (el invitado
  // vuelve de Mercado Pago con el token en la URL y esa carga no tiene tracking). Sin PII y nunca
  // hace fallar el cobro.
  if (resultado.medicion) await medirPedidoConfirmadoInvitado(resultado.medicion);
  if (resultado.cambioPedido && opciones.avisar !== false) {
    // Después del commit: el mail nunca ve un estado que después se deshizo.
    await avisarCobro(pedidoId, {
      antes: resultado.cambioPedido.antes,
      despues: resultado.cambioPedido.despues,
      reversion: Boolean(cobro.reversion),
      referencia: cobro.referencia,
    });
  }
  return resultado.cambio;
}

/**
 * Confirma el envío por zona de un pedido: el PRIMER evento de confirmación (pago aprobado, pago manual
 * del operador o paso a `confirmado`) fija el instante y la fecha de entrega real con el horario
 * CONGELADO del pedido (`envio_detalle.horario`). Idempotente: el UPDATE sólo corre si todavía no hay
 * confirmación y el pedido tiene snapshot de envío, así un webhook repetido o un segundo evento no
 * recalculan nada. Un pedido sin método de envío (retiro, a coordinar, flag apagado) no se toca.
 * `detalle` ya leído por quien llama (evita una consulta); si falta se lee del pedido.
 */
export async function confirmarEnvioTx(
  tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0],
  pedidoId: string,
  ahora: Date,
  detalle?: EnvioDetalle | EnvioDetalleTransporte | null,
): Promise<boolean> {
  let snapshot = detalle;
  if (snapshot === undefined) {
    const [fila] = await tx
      .select({ detalle: orders.envioDetalle })
      .from(orders)
      .where(and(eq(orders.id, pedidoId), esDeEsteTenant()))
      .limit(1);
    snapshot = fila?.detalle ?? null;
  }
  // Con transportista no hay día de entrega propio que fijar.
  if (!snapshot || esDetalleTransporte(snapshot)) return false;
  const horario = horarioDeDetalle(snapshot);
  if (!horario) {
    console.error(`[envio] pedido=${pedidoId}: horario del envío ilegible, no se calcula la fecha confirmada`);
    return false;
  }
  const entrega = fechaEntrega(ahora, horario);
  const r = await tx
    .update(orders)
    .set({ envioConfirmadoEn: ahora, envioEntregaConfirmada: entrega.fecha, updatedAt: ahora })
    .where(and(eq(orders.id, pedidoId), esDeEsteTenant(), isNull(orders.envioConfirmadoEn), isNotNull(orders.envioDetalle)))
    .returning({ id: orders.id });
  return r.length > 0;
}

/**
 * Anular el pago que confirmó el envío: limpia la confirmación SÓLO si el pedido sigue `pendiente`.
 * Si un operador ya lo confirmó o avanzó, esa confirmación vale por sí misma y no se toca.
 */
export async function anularConfirmacionEnvioTx(
  tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0],
  pedidoId: string,
): Promise<boolean> {
  const r = await tx
    .update(orders)
    .set({ envioConfirmadoEn: null, envioEntregaConfirmada: null, updatedAt: new Date() })
    .where(and(eq(orders.id, pedidoId), esDeEsteTenant(), eq(orders.estado, "pendiente"), isNotNull(orders.envioConfirmadoEn)))
    .returning({ id: orders.id });
  return r.length > 0;
}

async function registrarCobroTx(
  pedidoId: string,
  cobro: ResultadoCobro,
  intentoId: string | undefined,
): Promise<{
  cambio: boolean;
  cambioPedido: { antes: PagoEstado; despues: PagoEstado } | null;
  medicion: MedicionPedidoInvitado | null;
}> {
  return getDb().transaction(async (tx) => {
    /**
     * `for update` no es decorativo: sin el lock, dos notificaciones que llegan
     * juntas leen las dos el mismo estado viejo y la última en escribir gana.
     *
     * El caso que rompe: llega la acreditación y el contracargo casi a la vez.
     * Las dos leen `pendiente`, las dos consideran válida su transición, y el
     * pedido puede terminar en `pagado` cuando la plata ya se fue. Con el lock,
     * la segunda espera, lee `pagado`, y aplica la reversión como corresponde.
     * El lock es sobre el PEDIDO, así que también serializa intentos distintos.
     */
    const [fila] = await tx
      .select({
        estado: orders.pagoEstado,
        pedidoEstado: orders.estado,
        cuotas: orders.cuotas,
        total: orders.total,
        clerkUserId: orders.clerkUserId,
        // Últimos: los dobles de prueba responden filas posicionales.
        formaCobro: orders.formaCobro,
        envioDetalle: orders.envioDetalle,
        compraInvitado: orders.compraInvitado,
        pagoMetodo: orders.pagoMetodo,
        pagoRevision: orders.pagoRevision,
      })
      .from(orders)
      .where(and(eq(orders.id, pedidoId), esDeEsteTenant()))
      .limit(1)
      .for("update");

    if (!fila) return { cambio: false, cambioPedido: null, medicion: null };

    const intento = await intentoDelCobro(tx, pedidoId, cobro, intentoId);
    // Las reglas de transición (eventos desordenados, reversiones) se aplican
    // por intento: cada pago tiene su propia historia en el proveedor.
    const cambiaIntento =
      transicionPermitida(intento.estado, cobro.estado, cobro.reversion) &&
      !(cobro.rechazoReintentable && intento.estado === "fallido");
    const cuotas = camposCuotasCobro(cobro);

    // El detalle se guarda SIEMPRE, aunque el estado no cambie: es lo que
    // permite reconciliar y diagnosticar después.
    await tx
      .update(pagoIntentos)
      .set({
        referencia: cobro.referencia || null,
        detalle: cobro.detalle,
        ...(cobro.medio ? { medio: cobro.medio } : {}),
        ...(cuotas.pagoCuotas !== undefined ? { cuotas: cuotas.pagoCuotas } : {}),
        ...(cuotas.pagoTotalPagado !== undefined ? { totalPagado: cuotas.pagoTotalPagado } : {}),
        ...(cobro.info ? { info: cobro.info } : {}),
        ...(cambiaIntento ? { estado: cobro.estado } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(pagoIntentos.id, intento.id), intentoDeEsteTenant()));

    const intentos = await tx
      .select({
        ...columnasIntento,
        proveedor: pagoIntentos.proveedor,
        detalle: pagoIntentos.detalle,
        medio: pagoIntentos.medio,
        cuotas: pagoIntentos.cuotas,
        totalPagado: pagoIntentos.totalPagado,
        info: pagoIntentos.info,
        cuotasSolicitadas: pagoIntentos.cuotasSolicitadas,
        totalEsperado: pagoIntentos.totalEsperado,
        conInteres: pagoIntentos.conInteres,
        cuenta: pagoIntentos.cuenta,
        cuentaPrevista: pagoIntentos.cuentaPrevista,
      })
      .from(pagoIntentos)
      .where(and(eq(pagoIntentos.orderId, pedidoId), intentoDeEsteTenant()))
      .orderBy(asc(pagoIntentos.createdAt));

    const actual = fila.estado as PagoEstado;

    /**
     * Red de seguridad del monto. Cada intento guarda lo que dijo el procesador (un pago aprobado es
     * `pagado`, y así lo ve el CRM), pero un cobro aprobado por MENOS que el total del pedido, o en otra
     * moneda, NO cuenta para acreditarlo: para el estado del pedido vale como `pendiente`, el pedido
     * queda marcado `monto_distinto` y no sale el aviso de "pago recibido". Se decide sobre las
     * columnas ya guardadas del intento (el update de arriba ya escribió este cobro), así la marca se
     * recalcula igual en cada evento; la moneda sólo viene en el evento, así que se mira para éste.
     */
    const total = Number(fila.total);
    const montoMal = (i: (typeof intentos)[number]) =>
      i.estado === "pagado" &&
      motivoNoAcreditable(
        { total },
        {
          totalPagado: i.totalPagado != null ? Number(i.totalPagado) : undefined,
          cuotas: i.cuotas ?? undefined,
          ...(i.id === intento.id && cobro.moneda !== undefined ? { moneda: cobro.moneda } : {}),
        },
      ) !== null;
    /**
     * Red de seguridad de la forma (listas de precio por forma de pago). Con `forma_cobro` congelada, un
     * pago aprobado cuyo tipo REAL (lo que devolvió el procesador: MP `payment_type_id`, Payway
     * `payment_method_id` de la respuesta) no es esa forma tampoco acredita: el precio cobrado no
     * corresponde. Prepaga cuenta como débito; un tipo ausente o no mapeable no se acusa; sin
     * `forma_cobro` (pedido viejo o sin precios por forma) nunca se acusa. Se calcula sobre las columnas
     * guardadas, así que es idempotente y vale igual para cobro directo, webhook y reconciliación.
     */
    /*
     * Crédito en 1 pago (change `credito-un-pago`): las cuotas reales también deciden la forma.
     * `credito_1pago` cobrado en 2 o más cuotas es otra forma. `credito` (en cuotas) cobrado en 1 lo es
     * sólo si el medio separa el crédito en 1 pago (split): eso se lee de los medios del CRM únicamente en
     * ese caso raro (un intento pedido en 2 o más cuotas que el procesador cobró en 1), con su propia
     * conexión y tolerante. Sin split queda como siempre: acredita y lo marca `revisionDeCuotas`.
     */
    const pedidoEnCuotasCobradoEnUno = (i: (typeof intentos)[number]) =>
      i.estado === "pagado" && i.cuotas === 1 && (i.cuotasSolicitadas ?? 0) >= 2;
    let creditoEnCuotas = false;
    if (fila.formaCobro === "credito" && intentos.some(pedidoEnCuotasCobradoEnUno)) {
      const medio = (await leerMediosPagoTolerante()).find((m) => m.slug === fila.pagoMetodo);
      creditoEnCuotas = medio ? hayCreditoEnUnPago(medio) : false;
    }
    // Nave no se revisa después del cobro: su formulario no deja limitar cuotas ni tipo de tarjeta
    // (decisión de la usuaria).
    const sinControlDeForma = procesadorDeMedio(fila.pagoMetodo ?? "") === "nave";
    const formaMal = (i: (typeof intentos)[number]) =>
      !sinControlDeForma &&
      i.estado === "pagado" &&
      motivoFormaDistinta(fila.formaCobro, (i.info as InfoPago | null | undefined)?.tipo, {
        cuotas: i.cuotas,
        creditoEnCuotas: creditoEnCuotas && pedidoEnCuotasCobradoEnUno(i),
      }) !== null;
    const noAcredita = (i: (typeof intentos)[number]) => montoMal(i) || formaMal(i);
    const estadoEfectivo = (i: (typeof intentos)[number]): PagoEstado =>
      noAcredita(i) ? "pendiente" : (i.estado as PagoEstado);

    const nuevo = estadoDelPedido(intentos.map(estadoEfectivo)) ?? actual;

    const cobrados = intentos.filter((i) => i.estado === "pagado");
    const revision = revisionDelPago(cobrados.length, nuevo, fila.pedidoEstado as OrderEstado);
    const revisionMonto: RevisionDeCuotas | null =
      nuevo !== "pagado" && cobrados.some(montoMal) ? "monto_distinto" : null;
    const revisionForma: "forma_distinta" | null =
      nuevo !== "pagado" && cobrados.some(formaMal) ? "forma_distinta" : null;
    if (revisionForma) {
      console.error(
        `[pagos] forma_distinta pedido=${pedidoId} esperada=${fila.formaCobro}` +
          ` tipo=${cobrados.filter(formaMal).map((i) => `${i.referencia}:${(i.info as InfoPago | null)?.tipo ?? "?"}`).join(",")}`,
      );
    }
    if (revisionMonto) {
      console.error(
        `[pagos] ${revisionMonto}: pago aprobado que no cubre el pedido=${pedidoId} total=${fila.total}` +
          ` referencias=${cobrados.filter(montoMal).map((i) => `${i.referencia}:${i.totalPagado ?? "?"}`).join(",")}` +
          (cobro.moneda && cobro.moneda !== MONEDA_PEDIDO ? ` moneda=${cobro.moneda}` : ""),
      );
    }
    if (revision) {
      // No debería pasar (la ruta no abre un intento con otro abierto, y la
      // cancelación no corre con un pago en curso), así que si pasa tiene que
      // hacer ruido además de quedar marcado para el CRM.
      console.error(
        `[pagos] ${revision} pedido=${pedidoId} referencias=${cobrados.map((i) => i.referencia).join(",")}`,
      );
    }

    // El resumen del pedido refleja el intento que decide su estado: el cobrado
    // si lo hay; si no, este mismo cuando coincide, o el último que coincida.
    const coinciden = intentos.filter((i) => i.estado === nuevo);
    const decisivo =
      cobrados[0] ??
      coinciden.find((i) => i.id === intento.id) ??
      coinciden[coinciden.length - 1];

    // Cobro en cuotas: lo que informó el procesador contra lo que se le pidió (la intención del intento)
    // o, sin intención, contra lo congelado en el pedido. Una discrepancia NO bloquea ni revierte el
    // cobro: lo deja marcado para que un operador lo revise.
    // Nave (cobro-nave R4) informa además el emisor y si el plan tuvo interés: con su regla, las cuotas
    // sin interés de la tienda cobradas con otro banco, con interés o sin datos de tarjeta también se
    // marcan. MP y Payway no reciben regla: su control no cambia.
    const infoDecisivo = (decisivo?.info as InfoPago | null | undefined) ?? undefined;
    const reglaCuotas = decisivo?.proveedor === "nave" ? REGLA_SIN_INTERES_NAVE : undefined;
    // Crédito en cuotas de Nave: se cobró el total sin plan de la tienda y el comprador eligió las cuotas
    // en Nave. No se acusan cuotas, interés ni emisor; sólo un pago menor que el total.
    const cuotasLibres = decisivo ? creditoSinPlan(decisivo.proveedor, fila.formaCobro, decisivo.cuotasSolicitadas) : false;
    const revisionCuotas =
      nuevo === "pagado" && decisivo
        ? revisionDeCuotas(
            { cuotas: fila.cuotas, total: Number(fila.total) },
            {
              cuotas: decisivo.cuotas ?? undefined,
              totalPagado: decisivo.totalPagado != null ? Number(decisivo.totalPagado) : undefined,
              ...(typeof infoDecisivo?.conInteres === "boolean" ? { conInteres: infoDecisivo.conInteres } : {}),
              ...(typeof infoDecisivo?.emisor === "string" ? { emisor: infoDecisivo.emisor } : {}),
            },
            intencionDelIntento(decisivo),
            reglaCuotas,
            cuotasLibres,
          )
        : null;
    if (revisionCuotas) {
      console.error(
        `[pagos] ${revisionCuotas} pedido=${pedidoId}` +
          (reglaCuotas
            ? ` emisor=${sanearTexto(infoDecisivo?.emisor ?? "").slice(0, 40) || "?"} conInteres=${infoDecisivo?.conInteres ?? "?"}`
            : ""),
      );
    }

    // Pago tardío (change `pedidos-abandonados`): el pedido pendiente pasa a pagado y ya no reservaba
    // (abandonado: sus unidades pudieron irse a otro pedido). Se acredita igual (la plata entró), pero si
    // el stock no alcanza queda marcado `sin_stock` para que un operador decida. Si reservaba, el helper
    // devuelve [] sin mirar nada. En un savepoint: un error al leer el stock nunca tira el cobro.
    let revisionSinStock: "sin_stock" | null = null;
    if (actual !== "pagado" && nuevo === "pagado" && fila.pedidoEstado === "pendiente") {
      try {
        const faltan = await tx.transaction((sp) => faltantesDelPedidoEnTx(sp, pedidoId));
        if (faltan.length > 0) {
          revisionSinStock = "sin_stock";
          console.error(`[pagos] sin_stock: pago aprobado sin stock pedido=${pedidoId} ids=${faltan.join(",")}`);
        }
      } catch (err) {
        console.error(
          `[pagos] no se pudo revalidar el stock del pago pedido=${pedidoId}:`,
          err instanceof Error ? err.message : err,
        );
      }
    } else if (fila.pagoRevision === "sin_stock" && nuevo === "pagado") {
      // Pegajosa: un evento posterior del mismo cobro no la borra; la limpia el CRM al confirmar.
      revisionSinStock = "sin_stock";
    }

    // Medio del cobro + cuenta con la que se cobró (contrato con el CRM, ver `PagoInfoOrden`).
    const pagoInfo = decisivo ? pagoInfoDelCobro(decisivo, nuevo === "pagado") : null;

    await tx
      .update(orders)
      .set({
        ...(decisivo
          ? {
              pagoProveedor: decisivo.proveedor,
              pagoReferencia: decisivo.referencia,
              pagoDetalle: decisivo.detalle,
              ...(decisivo.medio ? { pagoMedio: decisivo.medio } : {}),
              ...(decisivo.cuotas != null ? { pagoCuotas: decisivo.cuotas } : {}),
              ...(decisivo.totalPagado != null ? { pagoTotalPagado: decisivo.totalPagado } : {}),
              ...(pagoInfo ? { pagoInfo } : {}),
            }
          : {}),
        ...(nuevo !== actual ? { pagoEstado: nuevo } : {}),
        pagoRevision: revision ?? revisionMonto ?? revisionForma ?? revisionCuotas ?? revisionSinStock,
        pagoActualizadoEn: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(orders.id, pedidoId), esDeEsteTenant()));

    // Envío por zona: el pago aprobado es el primer evento de confirmación (si no lo fue otro antes) y fija
    // la fecha real de entrega con el horario congelado. Un pago que se revierte mientras el pedido sigue
    // pendiente limpia la confirmación; con el pedido ya avanzado no se toca.
    if (nuevo === "pagado" && actual !== "pagado" && fila.envioDetalle) {
      await confirmarEnvioTx(tx, pedidoId, new Date(), fila.envioDetalle);
    } else if (nuevo !== "pagado" && actual === "pagado" && fila.envioDetalle && fila.pedidoEstado === "pendiente") {
      await anularConfirmacionEnvioTx(tx, pedidoId);
    }

    // Pago en línea: el carrito se vacía recién acá, al cobrarse (ver `crearPedido`). En la misma
    // transacción: si el cobro no se guarda, el carrito queda como estaba.
    if (nuevo === "pagado" && actual !== "pagado" && fila.clerkUserId) {
      await vaciarCarritoTx(tx, fila.clerkUserId);
    }
    // También cuando el cobro YA SE ENVIÓ al procesador y éste lo dejó pendiente (tarda, o lo revisa):
    // la compra está hecha, el carrito no tiene que seguir con los productos. Sólo lo hace la ruta de
    // cobro (la única que pasa `intentoId`): el webhook, la conciliación y la consulta del comprador no,
    // porque para entonces puede haber armado otro carrito. Si el pago se rechaza, se reintenta sobre
    // este mismo pedido (el rescate del pendiente) y "Volver al carrito" devuelve sus líneas.
    // Sólo la PRIMERA vez (un único intento en el pedido): si ya hubo uno antes (rechazado) y se reintenta,
    // el comprador pudo armar otro carrito y no se le borra.
    else if (
      intentoId &&
      cobro.estado === "pendiente" &&
      nuevo === "pendiente" &&
      intentos.length === 1 &&
      fila.clerkUserId
    ) {
      await vaciarCarritoTx(tx, fila.clerkUserId);
    }

    return {
      cambio: intento.nuevo || cambiaIntento || nuevo !== actual,
      cambioPedido: nuevo !== actual ? { antes: actual, despues: nuevo } : null,
      // Una sola vez por pedido: la transición a `pagado` ocurre una vez (un segundo aviso del mismo
      // cobro ve `pagado` y no cambia nada); además el evento lleva un `uuid` fijo por pedido.
      medicion:
        fila.compraInvitado && nuevo === "pagado" && actual !== "pagado"
          ? { pedidoId, total: Number(fila.total), medio: fila.pagoMetodo }
          : null,
    };
  });
}

/** La intención guardada en un intento; null si falta alguna columna (intento anterior a la 0034). */
function intencionDelIntento(i: {
  cuotasSolicitadas: number | null;
  totalEsperado: string | null;
  conInteres: boolean | null;
}): IntencionCobro | null {
  if (i.cuotasSolicitadas == null || i.totalEsperado == null || i.conInteres == null) return null;
  return { cuotas: i.cuotasSolicitadas, totalEsperado: Number(i.totalEsperado), conInteres: i.conInteres };
}

/** Intento abierto de un pedido: reservado (sin referencia) o pendiente en el proveedor. */
export interface IntentoAbierto {
  id: string;
  proveedor: string;
  referencia: string | null;
  creadoEn: Date;
  /**
   * Cuenta de cobro del pedido (para ligar el proveedor que lo consulta o cancela). La traen
   * `intentoAbiertoDelPedido`; `reservarIntento` no (la ruta de cobro ya tiene el pedido).
   */
  sucursal?: string | null;
  facturaSucursal?: string | null;
  /** Cuenta congelada en el intento (migración 0035). null = intento anterior: se deriva del pedido. */
  cuenta?: string | null;
  /** Con qué se abrió (sólo `reservarIntento`): para volver a la misma intención si no cambió nada. */
  totalEsperado?: number | null;
  cuotasSolicitadas?: number | null;
}

/** Cuenta con la que se reserva un intento y la que le correspondía al pedido (null = ninguna prevista). */
export interface CuentasIntento {
  cuenta: string;
  cuentaPrevista: string | null;
}

/**
 * Abre un intento de cobro, SOLO si el pedido no tiene otro abierto.
 *
 * Con dos pagos abiertos a la vez los dos se pueden aprobar, y el comprador
 * paga dos veces. El lock sobre la fila del pedido hace que dos requests
 * simultáneos no puedan pasar los dos el chequeo: el segundo espera y ve la
 * reserva del primero.
 *
 * `intencion`: lo que se le va a pedir al procesador (cuotas, monto, con interés). Queda en el intento
 * para que la reconciliación no marque como discrepancia un cobro con interés que el comprador eligió.
 *
 * `cuentas`: la cuenta de cobro con la que se va a cobrar y la prevista del pedido. Obligatoria: queda
 * congelada en el intento, y la conciliación, la cancelación y la consulta usan ESA cuenta.
 */
export async function reservarIntento(
  pedidoId: string,
  proveedor: string,
  medio: string,
  intencion: IntencionCobro | undefined,
  cuentas: CuentasIntento,
): Promise<
  | { intentoId: string }
  | { abierto: IntentoAbierto }
  | { noCobrable: true }
  | { sinStock: string[]; motivo?: "unidades_campania" }
  | { cuponNoVigente: true }
  | null
> {
  return getDb().transaction(async (tx) => {
    const [pedido] = await tx
      .select({ id: orders.id, estado: orders.estado })
      .from(orders)
      .where(and(eq(orders.id, pedidoId), esDeEsteTenant()))
      .limit(1)
      .for("update");
    if (!pedido) return null;
    // Se vuelve a mirar el estado CON el lock: la ruta lo chequeó antes, pero
    // el comprador (o un operador) pudo cancelarlo entre medio.
    if (pedido.estado !== "pendiente") return { noCobrable: true };

    const [abierto] = await tx
      .select({
        id: pagoIntentos.id,
        proveedor: pagoIntentos.proveedor,
        referencia: pagoIntentos.referencia,
        creadoEn: pagoIntentos.createdAt,
        cuenta: pagoIntentos.cuenta,
        totalEsperado: pagoIntentos.totalEsperado,
        cuotasSolicitadas: pagoIntentos.cuotasSolicitadas,
      })
      .from(pagoIntentos)
      .where(
        and(
          eq(pagoIntentos.orderId, pedidoId),
          eq(pagoIntentos.estado, "pendiente"),
          intentoDeEsteTenant(),
        ),
      )
      .orderBy(asc(pagoIntentos.createdAt))
      .limit(1);
    if (abierto) {
      const { totalEsperado, ...resto } = abierto;
      return { abierto: { ...resto, totalEsperado: totalEsperado != null ? Number(totalEsperado) : null } };
    }

    // Pedido que dejó de reservar (pago en línea abandonado): antes de abrir el cobro se revalidan, con
    // lock, el stock, las unidades de campaña y el cupón. Si reserva, no hay nada que revalidar.
    const revalidacion = await revalidarCobroEnTx(tx, pedidoId);
    if (revalidacion) return revalidacion;

    const [creado] = await tx
      .insert(pagoIntentos)
      .values({
        tenantId: shopTenantId(),
        orderId: pedidoId,
        proveedor,
        medio,
        cuenta: cuentas.cuenta,
        cuentaPrevista: cuentas.cuentaPrevista,
        ...(intencion
          ? {
              cuotasSolicitadas: intencion.cuotas,
              totalEsperado: intencion.totalEsperado.toFixed(2),
              conInteres: intencion.conInteres,
            }
          : {}),
      })
      .returning({ id: pagoIntentos.id });
    await tx
      .update(orders)
      .set({ pagoIniciadoEn: sql`now()` })
      .where(and(eq(orders.id, pedidoId), esDeEsteTenant()));
    return { intentoId: creado.id };
  });
}

/** Resultado de `iniciarPagoPreferencia`. */
export type InicioPreferencia =
  | "ok"
  | "no_cobrable"
  | { sinStock: string[]; motivo?: "unidades_campania" }
  | "cupon_no_vigente";

/**
 * Antes de crear la preferencia de Checkout Pro (change `pedidos-abandonados`): con el lock de la fila
 * del pedido, revalida stock, unidades de campaña y cupón si el pedido ya no reservaba, y marca
 * `pago_iniciado_en = now()` (el comprador se va a Mercado Pago: la gracia vuelve a contar). NO abre
 * un intento: el webhook lo crea al llegar el pago (`intentoDelCobro`). Idempotente: volver a tocar
 * el timestamp sólo extiende la gracia.
 */
export async function iniciarPagoPreferencia(pedidoId: string): Promise<InicioPreferencia> {
  return getDb().transaction(async (tx): Promise<InicioPreferencia> => {
    const [pedido] = await tx
      .select({ id: orders.id, estado: orders.estado })
      .from(orders)
      .where(and(eq(orders.id, pedidoId), esDeEsteTenant()))
      .limit(1)
      .for("update");
    if (!pedido || pedido.estado !== "pendiente") return "no_cobrable";
    const revalidacion = await revalidarCobroEnTx(tx, pedidoId);
    if (revalidacion) return "cuponNoVigente" in revalidacion ? "cupon_no_vigente" : revalidacion;
    await tx
      .update(orders)
      .set({ pagoIniciadoEn: sql`now()` })
      .where(and(eq(orders.id, pedidoId), esDeEsteTenant()));
    return "ok";
  });
}

/**
 * Deja constancia de un intento de cobro que NUNCA llegó a crear un pago.
 *
 * Pasa cuando el proveedor rechaza la llamada: credenciales mal, red caída, un
 * 400 por un campo. Sin esto el pedido queda en `pendiente` sin rastro alguno, y
 * ni un operador ni nosotros podemos saber que hubo un intento ni por qué falló
 * — que es exactamente lo que pasó la primera vez que se probó de verdad.
 *
 * NO toca `pago_estado` del pedido: que la llamada fallara no significa que el
 * pago se haya rechazado. Puede no haber existido nunca. Marcarlo `fallido`
 * sería afirmar algo que no sabemos.
 *
 * Con `intentoId`, además cierra esa reserva (si todavía no tiene referencia)
 * para que no bloquee el próximo intento.
 */
export async function registrarIntentoFallido(
  pedidoId: string,
  motivo: string,
  intentoId?: string,
): Promise<void> {
  const detalle = `error_proveedor: ${motivo}`.slice(0, 300);
  if (intentoId) await descartarReserva(intentoId, detalle);
  await getDb()
    .update(orders)
    .set({
      pagoDetalle: detalle,
      pagoActualizadoEn: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(orders.id, pedidoId), esDeEsteTenant()));
}

/**
 * Guarda en el intento el diagnóstico del fallo del proveedor (migración 0041): texto saneado y HTTP.
 * Independiente del estado: vale con el intento `pendiente` (5xx/timeout, la reserva sigue abierta) o ya
 * `fallido`, y NO toca `estado` ni `detalle`, así sobrevive a `descartarReserva` ('reserva_abandonada').
 * Es sólo diagnóstico: el que llama la encadena con `.catch` y nunca rompe la respuesta al comprador.
 */
export async function registrarErrorIntento(
  intentoId: string,
  e: { detalle: string | null; status: number | null },
): Promise<void> {
  await getDb()
    .update(pagoIntentos)
    .set({
      errorProveedor: e.detalle ? sanearTexto(e.detalle) || null : null,
      errorStatus: e.status,
      updatedAt: new Date(),
    })
    .where(and(eq(pagoIntentos.id, intentoId), intentoDeEsteTenant()));
}

/**
 * Graba la referencia de un intento ANTES de llamar al proveedor (los que la conocen de antemano,
 * ver `ProveedorPago.referenciaDeIntento`). Sólo si el intento todavía no tiene una: no pisa la que
 * ya reclamó un webhook o una consulta.
 */
export async function fijarReferenciaIntento(intentoId: string, referencia: string): Promise<void> {
  await getDb()
    .update(pagoIntentos)
    .set({ referencia, updatedAt: new Date() })
    .where(
      and(
        eq(pagoIntentos.id, intentoId),
        isNull(pagoIntentos.referencia),
        eq(pagoIntentos.estado, "pendiente"),
        intentoDeEsteTenant(),
      ),
    );
}

/**
 * Cierra un intento pendiente aunque ya tenga referencia, cuando es SEGURO que no hay pago (el
 * proveedor rechazó el request con un 4xx). `descartarReserva` no sirve para esto: sólo cierra
 * reservas sin referencia, por si un webhook la reclamó.
 */
export async function cerrarIntentoSinPago(intentoId: string, detalle: string): Promise<void> {
  await getDb()
    .update(pagoIntentos)
    .set({ estado: "fallido", detalle: detalle.slice(0, 300), updatedAt: new Date() })
    .where(
      and(eq(pagoIntentos.id, intentoId), eq(pagoIntentos.estado, "pendiente"), intentoDeEsteTenant()),
    );
}

/**
 * Cuentas del procesador cuyas credenciales se rechazaron en ESTE pedido (evidencia persistida: filas
 * cerradas con `credenciales_rechazadas:<cuenta>`). Se lee de la base y no de memoria: el reintento del
 * comprador puede caer en otra instancia. Sólo vale para este pedido: uno nuevo vuelve a la prevista.
 */
export async function cuentasRechazadasDelPedido(pedidoId: string, proveedor: string): Promise<string[]> {
  const filas = await getDb()
    .select({ cuenta: pagoIntentos.cuenta, detalle: pagoIntentos.detalle })
    .from(pagoIntentos)
    .where(
      and(
        eq(pagoIntentos.orderId, pedidoId),
        eq(pagoIntentos.proveedor, proveedor),
        eq(pagoIntentos.estado, "fallido"),
        sql`${pagoIntentos.detalle} like ${DETALLE_CREDENCIALES_RECHAZADAS + "%"}`,
        intentoDeEsteTenant(),
      ),
    );
  return [...new Set(filas.flatMap((f) => cuentaDeDetalleRechazo(f.detalle) ?? f.cuenta ?? []))];
}

/**
 * Deja la evidencia de que una cuenta no sirve para cobrar ESTE pedido sin pasar por un intento de cobro
 * (lo informa el navegador: la public key fue rechazada al armar el formulario). Fila ya cerrada
 * (`fallido`), bajo el lock del pedido; NO toca `pago_estado` (no hubo pago ni rechazo de pago).
 * Devuelve false si el pedido no existe en este tenant.
 */
export async function registrarCuentaRechazada(
  pedidoId: string,
  proveedor: string,
  cuenta: string,
  cuentaPrevista: string | null,
  origen: "servidor" | "cliente",
): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [pedido] = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.id, pedidoId), esDeEsteTenant()))
      .limit(1)
      .for("update");
    if (!pedido) return false;
    await tx.insert(pagoIntentos).values({
      tenantId: shopTenantId(),
      orderId: pedidoId,
      proveedor,
      estado: "fallido",
      detalle: detalleCredencialesRechazadas(cuenta, origen),
      cuenta,
      cuentaPrevista,
    });
    return true;
  });
}

/** Cuenta congelada en el intento de ese pago (null si no hay intento o es anterior a la 0035). */
export async function cuentaDelIntentoPorReferencia(proveedor: string, referencia: string): Promise<string | null> {
  const [fila] = await getDb()
    .select({ cuenta: pagoIntentos.cuenta })
    .from(pagoIntentos)
    .where(
      and(eq(pagoIntentos.proveedor, proveedor), eq(pagoIntentos.referencia, referencia), intentoDeEsteTenant()),
    )
    .limit(1);
  return fila?.cuenta ?? null;
}

/** Intento de cobro leído por su id (ver `intentoPorId`). */
export interface IntentoPorId {
  id: string;
  orderId: string;
  /** null = reservado, el procesador todavía no respondió (carrera entre la creación y el aviso). */
  referencia: string | null;
  estado: PagoEstado;
  /** Cuenta congelada en el intento; null = anterior a la 0035 (se deriva del pedido). */
  cuenta: string | null;
  creadoEn: Date;
  sucursal: string | null;
  facturaSucursal: string | null;
}

/**
 * Intento de cobro de ESTE tenant por su id y procesador. Lo usa el webhook de un procesador que avisa
 * con el id de nuestro intento (Nave): la referencia sale de acá, nunca del payload. Un id que no es un
 * UUID no llega a la base (la columna es uuid y el valor viene de afuera).
 */
export async function intentoPorId(proveedor: string, id: string): Promise<IntentoPorId | null> {
  if (!UUID.test(id)) return null;
  const [fila] = await getDb()
    .select({
      id: pagoIntentos.id,
      orderId: pagoIntentos.orderId,
      referencia: pagoIntentos.referencia,
      estado: pagoIntentos.estado,
      cuenta: pagoIntentos.cuenta,
      creadoEn: pagoIntentos.createdAt,
      sucursal: orders.sucursal,
      sucursalRegla: orders.sucursalRegla,
    })
    .from(pagoIntentos)
    .innerJoin(orders, eq(orders.id, pagoIntentos.orderId))
    .where(and(eq(pagoIntentos.id, id), eq(pagoIntentos.proveedor, proveedor), intentoDeEsteTenant(), esDeEsteTenant()))
    .limit(1);
  if (!fila) return null;
  const { sucursalRegla, ...resto } = fila;
  return {
    ...resto,
    estado: resto.estado as PagoEstado,
    sucursal: resto.sucursal ?? null,
    facturaSucursal: facturaSucursalDe(sucursalRegla),
  };
}

/**
 * Cierra una reserva que nunca obtuvo referencia del proveedor. Si ya la tiene
 * (el webhook la reclamó mientras tanto), no la toca: ahí hay un pago real.
 */
export async function descartarReserva(intentoId: string, detalle: string): Promise<void> {
  await getDb()
    .update(pagoIntentos)
    .set({ estado: "fallido", detalle: detalle.slice(0, 300), updatedAt: new Date() })
    .where(
      and(
        eq(pagoIntentos.id, intentoId),
        isNull(pagoIntentos.referencia),
        eq(pagoIntentos.estado, "pendiente"),
        intentoDeEsteTenant(),
      ),
    );
}

/**
 * Pedido pendiente de pago más reciente del comprador.
 *
 * Existe porque con pago en línea el carrito NO se vacía al confirmar el pedido
 * (se vacía recién al cobrarse, en `registrarCobroTx`), y sin este chequeo un comprador que reintenta el checkout crearía
 * un pedido-fantasma nuevo cada vez. Al montar el checkout, se busca acá; si
 * hay algo se salta directo al brick con ese pedido en vez de crear otro.
 *
 * La ventana de 24h es pragmática: un pedido pendiente más viejo que eso
 * probablemente el comprador ya se olvidó, y forzarlo a resumirlo lo confunde
 * más que ayuda. Los sigue viendo en "Mis pedidos" para pagar por otra vía.
 */
export async function pedidoPendienteMasReciente(
  dueno: DuenoPedidos,
  /** Medios (slugs) cuyo cobro se retoma; por defecto todos los de cobro en línea. */
  slugsPagoLinea: readonly string[] = slugsPagoEnLinea(),
): Promise<{
  id: string;
  numero: string;
  total: number;
  cuotas: number | null;
  pagoMetodo: string;
  /** Forma de pago congelada (crédito, débito, cuenta MP); null = sin precios por forma o pedido anterior. */
  formaCobro: FormaPrecio | null;
  /** Lo que compra el pedido, para compararlo con el carrito (que sigue lleno hasta el cobro). */
  lineas: { id: string; qty: number }[];
  /** Hay un cobro ya enviado al procesador y sin resolver: el checkout retoma "Estamos confirmando su pago". */
  pagoEnCurso: boolean;
} | null> {
  if (slugsPagoLinea.length === 0) return null;
  const desde = new Date(Date.now() - VENTANA_PAGO_MS);
  const [fila] = await getDb()
    .select({
      id: orders.id,
      numero: orders.numero,
      total: orders.total,
      cuotas: orders.cuotas,
      pagoMetodo: orders.pagoMetodo,
      formaCobro: orders.formaCobro,
    })
    .from(orders)
    .where(
      and(
        esDeSuDueno(soloCuenta(dueno)),
        // También con el pago rechazado: si no, recargar el checkout tras un rechazo creaba un pedido
        // nuevo y el viejo quedaba reservando stock hasta vencer. Se retoma (o se cancela si el carrito
        // ya es otro) igual que uno pendiente.
        inArray(orders.pagoEstado, ["pendiente", "fallido"]),
        eq(orders.estado, "pendiente"),
        inArray(orders.pagoMetodo, [...slugsPagoLinea]),
        gte(orders.createdAt, desde),
      ),
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);

  if (!fila) return null;
  return armarRescate(fila);
}

type FilaRescate = {
  id: string;
  numero: number;
  total: string | null;
  cuotas: number | null;
  pagoMetodo: string;
  formaCobro: string | null;
};

/** Completa un pedido a retomar con sus líneas y si ya hay un cobro enviado sin resolver. */
async function armarRescate(fila: FilaRescate) {
  const lineas = await getDb()
    .select({ id: orderItems.alegraItemId, qty: orderItems.qty })
    .from(orderItems)
    .where(eq(orderItems.orderId, fila.id));
  const [enCurso] = await getDb()
    .select({ id: pagoIntentos.id })
    .from(pagoIntentos)
    .where(
      and(
        eq(pagoIntentos.orderId, fila.id),
        eq(pagoIntentos.estado, "pendiente"),
        sql`${pagoIntentos.referencia} is not null`,
        intentoDeEsteTenant(),
      ),
    )
    .limit(1);
  return {
    id: fila.id,
    numero: formatearNumero(fila.numero),
    total: num(fila.total),
    cuotas: fila.cuotas,
    pagoMetodo: fila.pagoMetodo,
    formaCobro: leerForma(fila.formaCobro),
    lineas: lineas.map((l) => ({ id: l.id, qty: num(l.qty) })),
    pagoEnCurso: Boolean(enCurso),
  };
}

export type ReintentoPago =
  | { ok: true; pedido: NonNullable<Awaited<ReturnType<typeof pedidoPendienteMasReciente>>> }
  | { ok: false; motivo: "no_existe" | "no_cobrable" }
  /** Ya pagado: el comprador vuelve de Mercado Pago con el webhook ya procesado. Lo justo para "¡Pago acreditado!". */
  | { ok: false; motivo: "pagado"; pedido: { id: string; numero: string; total: number } };

/**
 * Retoma el cobro de UN pedido concreto (el link "Reintentar el pago"), incluso con el pago
 * rechazado (`pago_estado = 'fallido'`), que el rescate genérico no cubre. Nunca crea un pedido:
 * devuelve el mismo, con su total y cuotas congelados. Sólo del dueño (pedido ajeno = `no_existe`),
 * con cobro en línea, sin pago aprobado y todavía cobrable (`motivoNoCobrable`).
 */
export async function pedidoParaReintentarPago(
  dueno: DuenoPedidos,
  id: string,
  slugsPagoLinea: readonly string[] = slugsPagoEnLinea(),
  ahora = Date.now(),
): Promise<ReintentoPago> {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(id)) return { ok: false, motivo: "no_existe" };
  const [fila] = await getDb()
    .select({
      id: orders.id,
      numero: orders.numero,
      total: orders.total,
      cuotas: orders.cuotas,
      pagoMetodo: orders.pagoMetodo,
      formaCobro: orders.formaCobro,
      pagoEstado: orders.pagoEstado,
      estado: orders.estado,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(and(eq(orders.id, id), esDeSuDueno(dueno)))
    .limit(1);
  if (!fila) return { ok: false, motivo: "no_existe" };
  if (fila.pagoEstado === "pagado") {
    return {
      ok: false,
      motivo: "pagado",
      pedido: { id: fila.id, numero: formatearNumero(fila.numero), total: Number(fila.total) },
    };
  }
  if (
    !slugsPagoLinea.includes(fila.pagoMetodo) ||
    motivoNoCobrable({ estado: fila.estado as OrderEstado, creadoEn: fila.createdAt }, ahora)
  ) {
    return { ok: false, motivo: "no_cobrable" };
  }
  return { ok: true, pedido: await armarRescate(fila) };
}

/**
 * Motivo que queda cuando cancela el propio comprador. `cancelacion_motivo` es
 * un dato INTERNO (se ve en el admin, nunca en el Shop) y la base exige que todo
 * pedido cancelado tenga uno, lo cancele quien lo cancele.
 */
const MOTIVO_CANCELADO_POR_CLIENTE = "Cancelado por el cliente.";

/**
 * Cancela un pedido pendiente. Es lo que dispara el botón "armar otro" en el
 * checkout cuando el comprador quiere modificar el carrito en vez de pagar el
 * pedido que dejó a medias.
 *
 * Requisitos:
 *  - Es del dueño y de este tenant (sin este filtro, alguien adivinando ids
 *    podría cancelar pedidos ajenos).
 *  - Sigue en `estado = 'pendiente'`: una vez que un operador lo confirmó, el
 *    pedido ya no es del comprador para cancelar. Antes solo se miraba
 *    `pago_estado`, y los pedidos que no se cobran en línea quedan con el pago
 *    pendiente para siempre: un comprador podía cancelar por API un pedido
 *    confirmado, en camino o entregado, a espaldas de quien lo estaba preparando.
 *  - Sigue en `pago_estado = 'pendiente'` — cancelar un pagado sería una
 *    devolución, y eso pasa por otro flujo.
 *
 * Deja la misma auditoría que un cambio de estado hecho desde el admin, sin
 * usuario (`estado_actualizado_por` es un id de `admin_users` y acá no hay
 * ninguno): quién fue se lee en `estado_actualizado_por_nombre`.
 *
 *  - No tiene un intento de cobro abierto (`pago_en_curso`).
 *  - No tiene un comprobante de pago informado (`pago_informado`).
 *
 * Devuelve `"cancelado"` solo si efectivamente cambió algo. Quien llama no
 * distingue el porqué del `null` a propósito: "no existe", "no es suyo" y "ya no
 * se puede cancelar" contestan el mismo 404.
 */
export async function cancelarPedidoPendiente(
  id: string,
  dueno: DuenoPedidos,
): Promise<ResultadoCancelarPendiente> {
  // Desde la cuenta: la llave del invitado se descarta (un token de compra no cancela).
  return cancelarPendienteDe(id, soloCuenta(dueno));
}

export type ResultadoCancelarPendiente = "cancelado" | "pago_en_curso" | "pago_informado" | null;

/**
 * Lo mismo que `cancelarPedidoPendiente`, para el invitado desde el link «Pagar su pedido» del mail
 * (`POST /api/pagar/cancelar`). La autorización es la firma del link, ya verificada por quien llama:
 * acá sólo se acepta un pedido de INVITADO sin dueño de este tenant (`esDeSuDueno` con
 * `invitadoOrderId`). Mismas reglas: pendiente, sin pagar, sin factura, sin cobro abierto ni
 * comprobante informado.
 */
export async function cancelarPedidoInvitadoPendiente(orderId: string): Promise<ResultadoCancelarPendiente> {
  return cancelarPendienteDe(orderId, { clerkUserId: null, invitadoOrderId: orderId });
}

async function cancelarPendienteDe(id: string, dueno: DuenoPedidos): Promise<ResultadoCancelarPendiente> {
  return getDb().transaction(async (tx) => {
    // Mismo lock que `reservarIntento`: un intento de cobro y la cancelación
    // del mismo pedido no pueden correr a la vez.
    const [pedido] = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.id, id),
          // Cuenta, o el invitado por el link del mail (`cancelarPedidoInvitadoPendiente`). El token de
          // compra de las rutas del pedido no llega acá: `cancelarPedidoPendiente` lo descarta.
          esDeSuDueno(dueno),
          eq(orders.estado, "pendiente"),
          // `fallido` también: un cobro rechazado no vuelve al pedido incancelable
          // (el intento abierto, si lo hay, se sigue chequeando abajo).
          inArray(orders.pagoEstado, ["pendiente", "fallido"]),
          // Con factura vinculada por un operador ya no lo cancela el cliente.
          isNull(orders.facturaAlegraId),
        ),
      )
      .limit(1)
      .for("update");
    if (!pedido) return null;

    /**
     * Con un pago abierto no se cancela: si después se aprueba, queda un pedido
     * cancelado y cobrado. Quien llama tiene que cerrar ese intento antes
     * (`resolverIntentoAbierto`).
     */
    const [abierto] = await tx
      .select({ id: pagoIntentos.id })
      .from(pagoIntentos)
      .where(
        and(
          eq(pagoIntentos.orderId, id),
          eq(pagoIntentos.estado, "pendiente"),
          intentoDeEsteTenant(),
        ),
      )
      .limit(1);
    if (abierto) return "pago_en_curso";

    // Con un comprobante informado (pending o loaded) el cliente ya declaró el pago: la
    // cancelación pasa por el equipo, no por la tienda. Misma condición que `comprobanteInformado`.
    const informados = await pedidosConComprobanteInformado(shopTenantId(), [id], tx);
    if (informados.has(id)) return "pago_informado";

    const ahora = new Date();
    await tx
      .update(orders)
      .set({
        estado: "cancelado",
        cancelacionMotivo: MOTIVO_CANCELADO_POR_CLIENTE,
        estadoActualizadoEn: ahora,
        estadoActualizadoPor: null,
        estadoActualizadoPorNombre: "Cliente",
        updatedAt: ahora,
      })
      .where(and(eq(orders.id, id), esDeEsteTenant()));
    return "cancelado";
  });
}

/** ¿El pedido existe y es de quien lo pide (en este tenant)? */
export async function esPedidoPropio(id: string, dueno: DuenoPedidos): Promise<boolean> {
  const [p] = await getDb()
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.id, id), esDeSuDueno(dueno)))
    .limit(1);
  return Boolean(p);
}

/**
 * Lo que hace falta del pedido pendiente propio para cambiarle el medio de pago (entrega, medio
 * actual y líneas), sin lock: la decisión definitiva se toma en `cambiarMedioPedido`. null = no es
 * del comprador o no está pendiente.
 */
export async function pedidoParaCambiarMedio(
  id: string,
  dueno: DuenoPedidos,
): Promise<{
  entregaTipo: EntregaTipo;
  pagoMetodo: string;
  lineas: { id: string; qty: number }[];
  /** Cuotas y total congelados hoy (el formulario de pago los compara con la opción elegida). */
  cuotas: number | null;
  /** Forma de pago congelada hoy (null = sin precios por forma o pedido anterior). */
  formaCobro: FormaPrecio | null;
  /** Marca de revisión del pago, si tiene. */
  pagoRevision: string | null;
  total: number;
  /**
   * Costo de envío congelado (con IVA): cambiar el medio o ver las cuotas recotiza las líneas, pero el
   * envío es el del pedido (no se recalcula con la zona de hoy).
   */
  costoEnvio: number;
  /** Sucursal del pedido y la que factura si la zona lo fuerza: definen la cuenta de cobro. */
  sucursal: string | null;
  facturaSucursal: string | null;
  /** Si ya salieron "Recibimos su pedido" y "Nuevo pedido" (pedido sin cobro en línea). */
  avisosEnviados: boolean;
  /** Lo que el checkout precarga al volver al paso Pago con un pedido retomado. */
  entrega: { local: string | null; ciudad: string | null; direccion: string | null };
  contacto: { nombre: string; telefono: string };
  /** Cuándo se creó: al recotizar rigen las campañas de precios activas ese día (decisión C). */
  creadoEn: Date;
  /** Foto del cupón congelado (null = sin cupón): se recotiza con ella, sin volver a leer la promoción. */
  cupon: CuponPedido | null;
  /** Sitio donde se hizo (`orders.sitio_origen`; null = anterior a 0044): guarda de sitio (D9). */
  sitioOrigen: string | null;
} | null> {
  const db = getDb();
  const [p] = await db
    .select({
      createdAt: orders.createdAt,
      sitioOrigen: orders.sitioOrigen,
      entregaTipo: orders.entregaTipo,
      pagoMetodo: orders.pagoMetodo,
      cuotas: orders.cuotas,
      formaCobro: orders.formaCobro,
      pagoRevision: orders.pagoRevision,
      total: orders.total,
      costoEnvio: orders.costoEnvio,
      sucursal: orders.sucursal,
      sucursalRegla: orders.sucursalRegla,
      entregaCiudad: orders.entregaCiudad,
      entregaDireccion: orders.entregaDireccion,
      contactoNombre: orders.contactoNombre,
      contactoTelefono: orders.contactoTelefono,
      avisosEnviadosEn: orders.avisosEnviadosEn,
      cupon: orders.cupon,
    })
    .from(orders)
    .where(and(eq(orders.id, id), esDeSuDueno(dueno), eq(orders.estado, "pendiente")))
    .limit(1);
  if (!p) return null;
  const items = await db
    .select({ id: orderItems.alegraItemId, qty: orderItems.qty })
    .from(orderItems)
    .where(eq(orderItems.orderId, id))
    .orderBy(asc(orderItems.id));
  return {
    entregaTipo: p.entregaTipo as EntregaTipo,
    pagoMetodo: p.pagoMetodo,
    lineas: items.map((i) => ({ id: i.id, qty: Number(i.qty) })),
    cuotas: p.cuotas,
    formaCobro: leerForma(p.formaCobro),
    pagoRevision: p.pagoRevision ?? null,
    total: Number(p.total),
    costoEnvio: Number(p.costoEnvio),
    sucursal: p.sucursal ?? null,
    facturaSucursal: facturaSucursalDe(p.sucursalRegla),
    avisosEnviados: p.avisosEnviadosEn !== null,
    entrega: {
      // Con retiro, la sucursal del pedido es el local elegido.
      local: p.entregaTipo === "retiro" ? (p.sucursal ?? null) : null,
      ciudad: p.entregaCiudad ?? null,
      direccion: p.entregaDireccion ?? null,
    },
    contacto: { nombre: p.contactoNombre, telefono: p.contactoTelefono },
    creadoEn: p.createdAt,
    cupon: p.cupon ?? null,
    sitioOrigen: p.sitioOrigen ?? null,
  };
}

/** Costo de envío congelado de un pedido pendiente de este comprador; null = no hay o no es suyo. */
export async function envioCongeladoDelPedido(id: string, dueno: DuenoPedidos): Promise<EnvioCongelado | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [p] = await getDb()
    .select({ costo: orders.costoEnvio, detalle: orders.envioDetalle })
    .from(orders)
    .where(and(eq(orders.id, id), esDeSuDueno(dueno), eq(orders.entregaTipo, "envio"), eq(orders.estado, "pendiente")))
    .limit(1);
  return p ? { costo: Number(p.costo), conMetodo: p.detalle !== null } : null;
}

export type ResultadoCambioMedio =
  | {
      ok: true;
      id: string;
      numero: string;
      cuotas: number | null;
      formaCobro: FormaPrecio | null;
      total: number;
      cuentaPago: CuentaPagoSnapshot | null;
    }
  | {
      ok: false;
      motivo:
        | "no_existe"
        /** El medio actual no es de cobro en línea: el pedido ya quedó "a confirmar", no se cambia. */
        | "no_cambia"
        | "pago_en_curso"
        | "pago_informado"
        /** El pago ya fue cobrado y está en revisión (`pago_revision`): no se recotiza un pedido con plata cobrada. */
        | "pago_en_revision"
        /** Las líneas del pedido ya no coinciden con las cotizadas. */
        | "lineas_distintas"
        /** Pasa a un medio lento y el pedido, que ya no reservaba, no tiene stock suficiente. */
        | "sin_stock"
        /** Pasa a un medio lento y el cupón del pedido, que ya no reservaba, lo usó otro pedido. */
        | "cupon_no_vigente";
    };

/**
 * Cambia el medio de pago de un pedido pendiente con cobro en línea, SOBRE EL MISMO pedido (mismo id y
 * número). Una transacción con el lock de la fila (el mismo que `reservarIntento` y la cancelación):
 * no corre a la vez que un cobro. Valida dueño, estado y que no haya intento abierto ni comprobante
 * informado; congela medio, lista, cuotas, precios de las líneas, totales, cuenta (transferencia) y
 * vencimiento de la reserva. Las cantidades no cambian: la reserva de stock se mantiene. Con un medio
 * sin cobro en línea el pedido pasa a ser una compra: se vacía el carrito del servidor.
 */
export async function cambiarMedioPedido(
  id: string,
  dueno: DuenoPedidos,
  nuevo: {
    pagoMetodo: string;
    cuotas: number | null;
    /** Forma de pago con la que se cotizó (null = el medio no tiene precios por forma). */
    formaCobro?: FormaPrecio | null;
    /** Lista efectivamente usada para cotizar (privada del comprador, o la del medio). */
    idPriceList: string | null;
    cotizacion: Cotizacion;
    /**
     * Cupón tras la recotización (`cuponTrasRecotizar`): la foto con el descuento nuevo, o null si la
     * opción nueva no es elegible (se libera el canje). Ausente = el pedido no se toca en esto.
     */
    cupon?: CuponPedido | null;
  },
): Promise<ResultadoCambioMedio> {
  const cot = nuevo.cotizacion;
  if (cot.hayProblemas) throw new Error("No se puede cambiar el medio con una cotización con problemas");
  return getDb().transaction(async (tx): Promise<ResultadoCambioMedio> => {
    const [pedido] = await tx
      .select({
        id: orders.id,
        numero: orders.numero,
        pagoMetodo: orders.pagoMetodo,
        sucursal: orders.sucursal,
        costoEnvio: orders.costoEnvio,
        clerkUserId: orders.clerkUserId,
        pagoRevision: orders.pagoRevision,
        cupon: orders.cupon,
      })
      .from(orders)
      .where(
        and(
          eq(orders.id, id),
          esDeSuDueno(dueno),
          eq(orders.estado, "pendiente"),
          inArray(orders.pagoEstado, ["pendiente", "fallido"]),
          isNull(orders.facturaAlegraId),
        ),
      )
      .limit(1)
      .for("update");
    if (!pedido) return { ok: false, motivo: "no_existe" };
    if (pedido.pagoRevision) return { ok: false, motivo: "pago_en_revision" };
    if (!medioAdmiteCambio(pedido.pagoMetodo)) return { ok: false, motivo: "no_cambia" };

    const [abierto] = await tx
      .select({ id: pagoIntentos.id })
      .from(pagoIntentos)
      .where(and(eq(pagoIntentos.orderId, id), eq(pagoIntentos.estado, "pendiente"), intentoDeEsteTenant()))
      .limit(1);
    if (abierto) return { ok: false, motivo: "pago_en_curso" };
    if ((await pedidosConComprobanteInformado(shopTenantId(), [id], tx)).has(id)) {
      return { ok: false, motivo: "pago_informado" };
    }

    // Las mismas líneas y cantidades: el cambio sólo recotiza precios.
    const filas = await tx
      .select({ id: orderItems.alegraItemId, qty: orderItems.qty })
      .from(orderItems)
      .where(eq(orderItems.orderId, id));
    const actuales = new Map(filas.map((f) => [f.id, Number(f.qty)]));
    const mismas =
      actuales.size === cot.lineas.length && cot.lineas.every((l) => actuales.get(l.id) === l.qty);
    if (!mismas) return { ok: false, motivo: "lineas_distintas" };

    // Cupón: una recotización con descuento sólo vale si el pedido (bloqueado) sigue teniendo ESE
    // cupón; otra pestaña pudo haberlo soltado (y liberado el canje) en el medio. Nunca un pedido con
    // descuento sin su canje: el checkout recotiza.
    if (nuevo.cupon && pedido.cupon?.codigoId !== nuevo.cupon.codigoId) return { ok: false, motivo: "lineas_distintas" };

    // Pasa a un medio lento (vuelve a reservar con `reserva_dias`) y ya no reservaba (pago en línea
    // abandonado): se revalida el stock con lock antes de apartarlo otra vez. Orden de locks: ítems →
    // campaña → cupón. Destino en línea: sin revalidar (se revalida al iniciar el cobro).
    const revalidar = !esPagoEnLinea(nuevo.pagoMetodo) && !(await pedidoReservandoEnTx(tx, id));
    if (revalidar && (await faltantesDelPedidoEnTx(tx, id)).length > 0) return { ok: false, motivo: "sin_stock" };

    // Límite de unidades de campaña: mismo control que al crear (lock por regla y relectura), sin
    // contar las unidades de este mismo pedido. Una cotización vieja no le suma una unidad que no queda.
    await validarUnidadesEnTx(tx, cot.lineas, id);

    // El cupón que conserva: otro pedido pudo haberlo usado mientras éste no reservaba.
    const conservaCupon = nuevo.cupon === undefined ? pedido.cupon != null : nuevo.cupon !== null;
    if (revalidar && conservaCupon && !(await canjeSigueVigenteEnTx(tx, id))) {
      return { ok: false, motivo: "cupon_no_vigente" };
    }

    // Reserva: el vencimiento depende del medio (24 h en línea; `reserva_dias` sin cobro en línea).
    let reglasReserva: Pick<ReglasVentaTenant, "reservaDias"> | null = null;
    try {
      reglasReserva = await tx.transaction((sp) => leerReglasVenta(sp));
    } catch {
      reglasReserva = null;
    }
    const reservaVenceEn = calcularReservaVenceEn(nuevo.pagoMetodo, reglasReserva);

    // Subtotal + impuestos de las líneas; el envío congelado en el pedido no se toca.
    const costoEnvio = num(pedido.costoEnvio);
    const total = Math.round((cot.subtotal + cot.iva + costoEnvio) * 100) / 100;
    let cuentaPago: CuentaPagoSnapshot | null = null;
    if (nuevo.pagoMetodo === SLUG_TRANSFERENCIA) {
      const entrada = { sucursal: pedido.sucursal ?? null, total };
      const resuelta = resolverCuenta(await leerCuentasBancariasEnTx(tx), entrada);
      cuentaPago = resuelta ? armarSnapshotCuenta(resuelta, entrada) : null;
    }

    for (const l of cot.lineas) {
      await tx
        .update(orderItems)
        .set({
          precioUnitario: String(l.precioUnitario),
          ivaPorcentaje: String(l.ivaPorcentaje),
          subtotal: String(l.subtotal),
          iva: String(l.iva),
          total: String(l.total),
          // La campaña de la recotización (con las activas a la fecha de creación del pedido).
          campaniaId: l.campaniaId ?? null,
          campaniaReglaId: l.campaniaReglaId ?? null,
          precioNormal: l.precioNormal != null ? String(l.precioNormal) : null,
          precioSinCupon: l.precioSinCupon != null ? String(l.precioSinCupon) : null,
        })
        .where(and(eq(orderItems.orderId, id), eq(orderItems.alegraItemId, l.id)));
    }
    // Cupón: se conserva con el descuento de la lista nueva o se pierde (y el código vuelve a servir).
    if (nuevo.cupon !== undefined) {
      if (pedido.cupon && !nuevo.cupon) await liberarCanjeEnTx(tx, id);
      if (nuevo.cupon) {
        const canje = await tx
          .update(cuponCanjes)
          .set({ descuentoTotal: nuevo.cupon.descuento.toFixed(2) })
          .where(eq(cuponCanjes.orderId, id))
          .returning({ id: cuponCanjes.id });
        if (canje.length === 0) throw new Error(`pedido ${id} con cupón y sin canje`);
      }
    }
    await tx
      .update(orders)
      .set({
        pagoMetodo: nuevo.pagoMetodo,
        pagoCuenta: cuentaPago,
        idPriceList: nuevo.idPriceList,
        cuotas: nuevo.cuotas,
        formaCobro: nuevo.formaCobro ?? null,
        ...(nuevo.cupon !== undefined ? { cupon: nuevo.cupon } : {}),
        // Pierde el cupón y el envío gratis era sólo por él: vuelve a "a coordinar".
        ...(pedido.cupon && nuevo.cupon === null && pedido.cupon.envioGratisAplicado && pedido.cupon.envioGratisTienda === false
          ? { envioGratis: false }
          : {}),
        subtotal: String(cot.subtotal),
        iva: String(cot.iva),
        total: String(total),
        // Un rechazo previo no se arrastra al medio nuevo.
        pagoEstado: "pendiente",
        reservaVenceEn: reservaVenceEn === RESERVA_SIN_VENCIMIENTO ? sql`'infinity'::timestamptz` : reservaVenceEn,
        updatedAt: new Date(),
      })
      .where(and(eq(orders.id, id), esDeEsteTenant()));

    // Sin cobro en línea el pedido ya es una compra (igual que al crearlo): el carrito del servidor se vacía.
    if (pedido.clerkUserId && !esPagoEnLinea(nuevo.pagoMetodo)) await vaciarCarritoTx(tx, pedido.clerkUserId);

    return { ok: true, id, numero: formatearNumero(pedido.numero), cuotas: nuevo.cuotas, formaCobro: nuevo.formaCobro ?? null, total, cuentaPago };
  });
}

/**
 * Las líneas de un pedido como ítems del carrito, para devolverlas al cancelarlo desde el checkout
 * ("Volver al carrito" con el pago en línea sin hacer). El precio es referencial (con IVA): el
 * carrito recotiza. Sólo se llama tras `cancelarPedidoPendiente`, que ya validó al dueño. Nunca
 * lanza: sin líneas, el carrito queda como estaba.
 */
export async function lineasDelPedidoParaCarrito(id: string): Promise<CartItem[]> {
  try {
    const filas = await getDb()
      .select({
        id: orderItems.alegraItemId,
        name: orderItems.name,
        brand: orderItems.brand,
        qty: orderItems.qty,
        total: orderItems.total,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, id))
      .orderBy(asc(orderItems.id));
    return filas.flatMap((f) => {
      const qty = Number(f.qty);
      if (!(qty > 0)) return [];
      return [{ id: f.id, name: f.name, brand: f.brand ?? "", price: Number(f.total) / qty, qty }];
    });
  } catch (err) {
    console.error(`[pedidos] ${id}: no se pudieron leer las líneas para el carrito`, err);
    return [];
  }
}

/**
 * Intento abierto de un pedido propio, para cerrarlo antes de cancelar. Filtra
 * por dueño: la ruta de cancelación no lee el pedido por otro lado.
 */
export async function intentoAbiertoDelPedido(
  id: string,
  dueno: DuenoPedidos,
): Promise<IntentoAbierto | null> {
  const [fila] = await getDb()
    .select({
      id: pagoIntentos.id,
      proveedor: pagoIntentos.proveedor,
      referencia: pagoIntentos.referencia,
      creadoEn: pagoIntentos.createdAt,
      cuenta: pagoIntentos.cuenta,
      sucursal: orders.sucursal,
      sucursalRegla: orders.sucursalRegla,
    })
    .from(pagoIntentos)
    .innerJoin(orders, eq(orders.id, pagoIntentos.orderId))
    .where(
      and(
        eq(pagoIntentos.orderId, id),
        eq(pagoIntentos.estado, "pendiente"),
        intentoDeEsteTenant(),
        esDeSuDueno(dueno),
      ),
    )
    .orderBy(asc(pagoIntentos.createdAt))
    .limit(1);
  if (!fila) return null;
  const { sucursalRegla, ...resto } = fila;
  return { ...resto, sucursal: resto.sucursal ?? null, facturaSucursal: facturaSucursalDe(sucursalRegla) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Encuentra el pedido al que pertenece un pago del proveedor.
 *
 * Es lo que usan el webhook y la reconciliación: la notificación trae el id del
 * pago, no el del pedido. Se busca en este orden:
 *
 * 1. `pago_intentos`, donde queda cada intento (no solo el último).
 * 2. `orders.pago_referencia`, por un pedido anterior a la tabla de intentos
 *    que se le haya escapado al backfill.
 * 3. `pedidoIdExterno`: el `external_reference` que el propio proveedor dice
 *    que tiene el pago. Rescata un intento que la base nunca llegó a anotar
 *    (timeout al crearlo) o que se pisó antes de existir la tabla. Solo pedidos
 *    de este tenant y cobrados por este proveedor.
 */
export async function pedidoDelPago(
  proveedor: string,
  referencia: string,
  pedidoIdExterno?: string,
): Promise<{ id: string; pagoEstado: PagoEstado } | null> {
  const db = getDb();
  const columnas = { id: orders.id, estado: orders.pagoEstado };
  const armar = (f: { id: string; estado: string } | undefined) =>
    f ? { id: f.id, pagoEstado: f.estado as PagoEstado } : null;

  const [porIntento] = await db
    .select(columnas)
    .from(pagoIntentos)
    .innerJoin(orders, eq(orders.id, pagoIntentos.orderId))
    .where(
      and(
        eq(pagoIntentos.proveedor, proveedor),
        eq(pagoIntentos.referencia, referencia),
        intentoDeEsteTenant(),
        esDeEsteTenant(),
      ),
    )
    .limit(1);
  if (porIntento) return armar(porIntento);

  const [porPedido] = await db
    .select(columnas)
    .from(orders)
    .where(and(eq(orders.pagoReferencia, referencia), esDeEsteTenant()))
    .limit(1);
  if (porPedido) return armar(porPedido);

  if (!pedidoIdExterno || !UUID.test(pedidoIdExterno)) return null;
  const [porExterno] = await db
    .select(columnas)
    .from(orders)
    .where(
      and(
        eq(orders.id, pedidoIdExterno),
        eq(orders.pagoMetodo, proveedor),
        esDeEsteTenant(),
      ),
    )
    .limit(1);
  return armar(porExterno);
}

/**
 * Intentos con referencia que siguen abiertos, para que la reconciliación le
 * pregunte al proveedor cómo terminaron. Ver `lib/pagos/reconciliar.ts`.
 */
export async function intentosPendientesDeReconciliar(opciones: {
  proveedor: string;
  /** Sin tocar desde antes de esto (el webhook podría estar por llegar). */
  quietosDesde: Date;
  /** Creados después de esto. */
  creadosDesde: Date;
  limite: number;
  /**
   * También los dados por "no llegó" (`fallido` / `no_llego`) creados después de esto: el procesador
   * no los conocía, pero si los aprueba tarde quedaban cobrados sin registrar (Payway).
   */
  noLlegoDesde?: Date;
  /** También los `fallido` creados después de esto: su intención puede seguir pagable (Nave). */
  rechazadosDesde?: Date;
}): Promise<
  {
    orderId: string;
    referencia: string;
    creadoEn: Date;
    /** Cuenta congelada en el intento; null = intento anterior a la 0035 (se deriva del pedido). */
    cuenta: string | null;
    sucursal: string | null;
    facturaSucursal: string | null;
  }[]
> {
  const filas = await getDb()
    .select({
      orderId: pagoIntentos.orderId,
      referencia: pagoIntentos.referencia,
      creadoEn: pagoIntentos.createdAt,
      // Cuenta del intento (o, si es anterior a la 0035, la del pedido): la conciliación consulta con
      // las credenciales de esa cuenta, nunca con otra.
      cuenta: pagoIntentos.cuenta,
      sucursal: orders.sucursal,
      sucursalRegla: orders.sucursalRegla,
    })
    .from(pagoIntentos)
    .innerJoin(orders, eq(orders.id, pagoIntentos.orderId))
    .where(
      and(
        // La base es compartida con el CRM y acá no hay comprador que acote la
        // consulta: sin esto, el cron de un Shop reconciliaría pedidos de otro.
        intentoDeEsteTenant(),
        or(
          eq(pagoIntentos.estado, "pendiente"),
          opciones.noLlegoDesde
            ? and(
                eq(pagoIntentos.estado, "fallido"),
                eq(pagoIntentos.detalle, "no_llego"),
                gte(pagoIntentos.createdAt, opciones.noLlegoDesde),
              )
            : undefined,
          opciones.rechazadosDesde
            ? and(eq(pagoIntentos.estado, "fallido"), gte(pagoIntentos.createdAt, opciones.rechazadosDesde))
            : undefined,
        ),
        eq(pagoIntentos.proveedor, opciones.proveedor),
        sql`${pagoIntentos.referencia} is not null`,
        lt(pagoIntentos.updatedAt, opciones.quietosDesde),
        gte(pagoIntentos.createdAt, opciones.creadosDesde),
      ),
    )
    .orderBy(asc(pagoIntentos.createdAt))
    .limit(opciones.limite);
  return filas.flatMap(({ sucursalRegla, referencia, ...f }) =>
    referencia != null
      ? [{ ...f, referencia, sucursal: f.sucursal ?? null, facturaSucursal: facturaSucursalDe(sucursalRegla) }]
      : [],
  );
}

/**
 * Resumen para Mi cuenta. Se calcula en Postgres, no trayendo los pedidos a
 * memoria: es una tarjeta de tres números, no una lista.
 *
 * "Del año" limita sólo los dos agregados anuales. Los pedidos EN CURSO se
 * cuentan sin importar la fecha: un pedido en camino del 28/12 sigue en curso
 * el 3/1. Por eso el año va dentro de cada `filter` y no en el `where`.
 *
 * Los cancelados no suman al total comprado.
 */
export async function resumenPedidos(
  dueno: DuenoPedidos,
): Promise<OrderSummary> {
  const inicioAnio = new Date(new Date().getFullYear(), 0, 1);
  const delAnio = gte(orders.createdAt, inicioAnio);

  const [fila] = await getDb()
    .select({
      pedidos: sql<number>`count(*) filter (where ${delAnio})::int`,
      enCurso: sql<number>`count(*) filter (where ${inArray(orders.estado, ESTADOS_EN_CURSO)})::int`,
      comprado: sql<number>`coalesce(sum(${orders.total}) filter (where ${orders.estado} <> 'cancelado' and ${delAnio}), 0)::float8`,
    })
    .from(orders)
    .where(esDeSuDueno(soloCuenta(dueno)));

  return {
    pedidosEsteAnio: fila?.pedidos ?? 0,
    enCurso: fila?.enCurso ?? 0,
    compradoEsteAnio: fila?.comprado ?? 0,
  };
}
