import { campaniasActivasEn } from "@/lib/campanias/vigentes";
import { NextResponse } from "next/server";
import { clienteDe, quienDe, resolverPrincipal } from "@/lib/invitado-respuesta";
import { catalogoSoloVisibles } from "@/lib/catalogo-flag";
import { variantesSelector } from "@/lib/variantes-flag";
import { cuotasHabilitadas } from "@/lib/cuotas-flag";
import { opcionesCuotasDePedido } from "@/lib/cuotas-opciones";
import { combinarOpcionesCuotas, type CuotasRestringidas, type OpcionCuotasPedido } from "@/lib/cuotas-pedido";
import { listaPrivadaDelComprador } from "@/lib/lista-cuenta-repo";
import { hayCreditoEnUnPago, idListaDelMedio } from "@/lib/lista-medio";
import { esCompradorCuentaCorriente, procesadorDeMedio } from "@/lib/medios-pago";
import { leerMediosPagoTolerante } from "@/lib/medios-pago-repo";
import { credencialesMercadoPago } from "@/lib/pagos/credenciales";
import { cuentaParaCobrar } from "@/lib/pagos/cuentas-sucursales";
import { MARCAS_TARJETA, marcaDeMercadoPago, nombreDeMarca } from "@/lib/pagos/marcas";
import { consultarPlanesMP, type PlanesMP } from "@/lib/pagos/mercadopago-planes";
import { pedidoParaCambiarMedio } from "@/lib/pedidos";
import { permitirAsync } from "@/lib/rate-limit";
import { shopCuentaPrecios } from "@/lib/cuenta-alegra";
import { mensajePedidoDeOtroSitio, pedidoEsDeEsteSitio, sitioOrigenDeEntorno } from "@/lib/sitio-origen";
import { getMarca } from "@/lib/marca";
import { elegirRegistro, textosDe } from "@/lib/registro";

/**
 * Trato de la marca (`lib/registro.ts`) en los mensajes que ve el comprador: `await rv(usted, vos)`.
 * Se lee recién al responder (la marca está cacheada).
 */
async function rv(usted: string, vos: string): Promise<string> {
  return elegirRegistro((await getMarca()).registro, usted, vos);
}

/** Respuesta: lo que el formulario de pago necesita para el desplegable "Cuotas". */
/** Elegir cuotas sin interés suelta el cupón del pedido (y el canje): se avisa antes de pagar. */
export const AVISO_CUPON_UN_PAGO = "El cupón es válido sólo en 1 pago: en cuotas sin interés no se aplica y no se recupera.";

export interface OpcionesCuotasPedido {
  procesador: { id: string; nombre: string };
  /** Mercado Pago: la public key de la cuenta del pedido (resolver de credenciales). */
  publicKey?: string;
  /** Total del pedido a la lista del pago único. Recotizado; no se persiste. */
  precioUnPago: number;
  /** Lo congelado hoy en el pedido. */
  actual: { cuotas: number | null; total: number };
  marca: { id: string | null; nombre?: string; logo?: string } | null;
  opciones: OpcionCuotasPedido[];
  /** El pedido tiene un cupón "sólo en 1 pago": aviso para cuando elija cuotas sin interés. */
  avisoCupon?: string;
  restringidas: CuotasRestringidas[];
  /** false = no hay cuotas con interés (Mercado Pago no respondió, o el procesador no las ofrece). */
  conInteres: { disponible: boolean };
  /**
   * Crédito en cuotas con el medio separado (change `credito-un-pago`): sin la opción de 1 pago (ese es
   * "Crédito en 1 pago", con su lista). `precioUnPago` sigue siendo la base de los planes: el total a la
   * lista de crédito en cuotas. Ausente = como siempre.
   */
  soloCuotas?: true;
}

/** Se llama al montar el formulario y en cada cambio de BIN (con debounce): techo holgado. */
const MAX_POR_MINUTO = 30;
/** Sin tarjeta cargada, los planes con interés se muestran con esta marca de referencia. */
const MARCA_REFERENCIA_MP = "visa";

const NO_ENCONTRADO = { error: "No encontramos ese pedido." };
const IDS_MARCAS: readonly string[] = MARCAS_TARJETA.map((m) => m.id);

/**
 * POST /api/pedidos/:id/cuotas — opciones de cuotas del formulario de pago de un pedido pendiente
 * propio. Body: `{ bin?: "6 a 8 dígitos", marca?: <id canónico> }` (POST para que el BIN no viaje en la
 * URL). SIN EFECTOS: no crea ni cambia nada.
 *
 * Junta las cuotas sin interés de la tienda (cotizadas sobre las líneas del PEDIDO, cada cantidad con su
 * lista, con su mínimo y filtradas por la marca de la tarjeta) con los planes con interés que Mercado
 * Pago informa para el BIN, consultados acá con el access token de la cuenta (sin BIN: los de una
 * tarjeta Visa de referencia). Si Mercado Pago no responde, `conInteres.disponible` es false y sólo
 * quedan 1 pago y las sin interés. Payway: sin cuotas con interés; la marca la manda el navegador.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const resolucion = await resolverPrincipal(req, id || null);
  if ("respuesta" in resolucion) return resolucion.respuesta;
  const { principal } = resolucion;
  // El invitado nunca tiene cuenta corriente ni lista privada: `cliente` es null.
  const cliente = clienteDe(principal);
  if (!await permitirAsync(`pedido-cuotas:${quienDe(principal)}`, MAX_POR_MINUTO, 60_000)) {
    return NextResponse.json(
      { error: await rv("Hizo demasiados intentos. Espere un minuto e inténtelo de nuevo.", "Hiciste demasiados intentos. Esperá un minuto y probá de nuevo.") },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  let body: { bin?: unknown; marca?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }
  if (body.bin !== undefined && (typeof body.bin !== "string" || !/^\d{6,8}$/.test(body.bin))) {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }
  if (body.marca !== undefined && (typeof body.marca !== "string" || !IDS_MARCAS.includes(body.marca))) {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }
  const bin = body.bin as string | undefined;
  const marcaElegida = body.marca as string | undefined;

  try {
    const pedido = id ? await pedidoParaCambiarMedio(id, principal.dueno) : null;
    // No existe, es de otro o ya no está pendiente: el mismo 404 genérico.
    if (!pedido) return NextResponse.json(NO_ENCONTRADO, { status: 404 });
    // Guarda de sitio (D9): las cuotas se cotizan con la cuenta de precios de ESTE despliegue.
    if (!pedidoEsDeEsteSitio(pedido.sitioOrigen, { sitio: sitioOrigenDeEntorno(), cuentaPrecios: shopCuentaPrecios() })) {
      return NextResponse.json({ error: mensajePedidoDeOtroSitio(textosDe((await getMarca()).registro)), motivo: "otro_sitio" }, { status: 409 });
    }

    const procesadorId = procesadorDeMedio(pedido.pagoMetodo);
    if (!procesadorId) {
      return NextResponse.json(
        { error: "Este pedido no se paga en línea.", motivo: "sin_cobro_en_linea" },
        { status: 409 },
      );
    }

    // Las cuotas sin interés son de crédito: con una forma congelada que no lo es, no hay cuotas. Crédito en
    // 1 pago (`credito_1pago`) tampoco: se cobra en 1 cuota.
    if (pedido.formaCobro && pedido.formaCobro !== "credito") {
      return NextResponse.json(
        { error: "Las cuotas solo están disponibles pagando con tarjeta de crédito.", motivo: "forma_sin_cuotas" },
        { status: 400 },
      );
    }

    // Sin caché: rige lo último del admin (condiciones, mínimos, marcas).
    const medios = await leerMediosPagoTolerante();
    const medio = medios.find((m) => m.slug === pedido.pagoMetodo);
    if (!medio) {
      return NextResponse.json(
        { error: await rv("No pudimos verificar el medio de pago. Inténtelo de nuevo en unos minutos.", "No pudimos verificar el medio de pago. Probá de nuevo en unos minutos."), motivo: "medio_no_verificado" },
        { status: 502 },
      );
    }

    // Crédito en cuotas con el medio separado: el 1 pago es otra card (otra lista); acá solo 2 o más cuotas.
    const soloCuotas = pedido.formaCobro === "credito" && hayCreditoEnUnPago(medio);

    // Lista privada o cuenta corriente: el precio no depende del medio ni hay cuotas sin interés.
    const idListaPrivada = cliente ? await listaPrivadaDelComprador() : null;
    const conSinInteres = !idListaPrivada && !esCompradorCuentaCorriente(cliente) && (await cuotasHabilitadas());
    const campanias = await campaniasActivasEn(pedido.creadoEn);
    const { opciones: cotizadas } = await opcionesCuotasDePedido({
      lineas: pedido.lineas,
      medio: { slug: medio.slug, condicionesCuotas: conSinInteres ? (medio.condicionesCuotas ?? []) : [] },
      // El pago único a la lista de la forma congelada (null = la del medio).
      idListaUnPago: idListaDelMedio(medios, pedido.entregaTipo, pedido.pagoMetodo, undefined, 1, pedido.formaCobro),
      opcionesCotizar: {
        entregaTipo: pedido.entregaTipo,
        idListaPrivada,
        soloVisibles: await catalogoSoloVisibles(),
        ...((await variantesSelector()) ? { agrupar: true } : {}),
        // Decisión C: rigen las campañas activas cuando se creó el pedido.
        ...(campanias.length ? { campanias } : {}),
        excluirPedidoId: id,
        // El envío es el congelado en el pedido (con costo, las cuotas incluyen el envío como el total).
        ...(pedido.costoEnvio > 0 ? { costoEnvioPara: () => pedido.costoEnvio } : {}),
      },
      // El pedido ya reserva sus unidades.
      ignorarStock: true,
      // Cupón congelado: con descuento las cantidades elegibles (1 pago; las sin interés si la promoción lo permite).
      cupon: pedido.cupon,
      forma: pedido.formaCobro,
    });
    const precioUnPago = cotizadas.find((o) => o.cuotas === 1)?.total;
    if (precioUnPago === undefined) {
      return NextResponse.json(
        {
          error: await rv("Algunos productos cambiaron y no se pueden calcular las cuotas. Revise su pedido.", "Algunos productos cambiaron y no se pueden calcular las cuotas. Revisá tu pedido."),
          motivo: "productos_cambiaron",
        },
        { status: 409 },
      );
    }

    // Planes de Mercado Pago: con BIN, los de esa tarjeta; sin BIN, los de referencia.
    // Con la cuenta de Mercado Pago del pedido (la de su sucursal): los planes y la public key son de ella.
    let planes: PlanesMP | null = null;
    let mpDisponible = false;
    const cuentaMp = procesadorId === "mercadopago" ? await cuentaParaCobrar("mercadopago", { ...pedido, id }) : null;
    if (cuentaMp?.ok) {
      const r = await consultarPlanesMP(
        bin
          ? { amount: precioUnPago, bin, cuenta: cuentaMp.cuenta }
          : { amount: precioUnPago, paymentMethodId: MARCA_REFERENCIA_MP, cuenta: cuentaMp.cuenta },
      );
      mpDisponible = r.ok;
      planes = r.ok ? r.entrada : null;
    }

    const tarjetaCargada = Boolean(bin || marcaElegida);
    const marcaId =
      procesadorId === "mercadopago" && bin ? (marcaDeMercadoPago(planes?.metodoPagoId) ?? marcaElegida ?? null) : (marcaElegida ?? null);
    const { opciones: combinadas, restringidas } = combinarOpcionesCuotas({
      sinInteres: cotizadas,
      condiciones: conSinInteres ? (medio.condicionesCuotas ?? []) : [],
      marca: marcaId,
      tarjetaCargada,
      planes,
      planesDeLaTarjeta: Boolean(bin),
    });
    const opciones = soloCuotas ? combinadas.filter((o) => o.tipo !== "un_pago" && o.cuotas >= 2) : combinadas;

    const publicKey = cuentaMp?.ok ? credencialesMercadoPago(cuentaMp.cuenta).publicKey : null;
    const respuesta: OpcionesCuotasPedido = {
      procesador: { id: procesadorId, nombre: medio.nombre },
      ...(publicKey ? { publicKey } : {}),
      precioUnPago,
      actual: { cuotas: pedido.cuotas, total: pedido.total },
      marca: tarjetaCargada
        ? {
            id: marcaId,
            ...(marcaId ? { nombre: nombreDeMarca(marcaId) } : {}),
            ...(bin && planes?.logo ? { logo: planes.logo } : {}),
          }
        : null,
      opciones,
      restringidas,
      conInteres: { disponible: mpDisponible },
      ...(soloCuotas ? { soloCuotas: true as const } : {}),
      ...(pedido.cupon && pedido.cupon.descuento > 0 && !pedido.cupon.permiteCuotas ? { avisoCupon: AVISO_CUPON_UN_PAGO } : {}),
    };
    return NextResponse.json(respuesta);
  } catch (err) {
    console.error("[/api/pedidos/:id/cuotas] POST error:", err);
    return NextResponse.json(
      { error: await rv("No pudimos calcular las cuotas. Inténtelo de nuevo en un momento.", "No pudimos calcular las cuotas. Probá de nuevo en un momento.") },
      { status: 500 },
    );
  }
}
