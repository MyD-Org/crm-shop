import { UnidadesCampaniaError } from "@/lib/campanias/unidades";
import { cuponTrasRecotizar, promoDesdePedido } from "@/lib/cupones/reglas";
import { campaniasActivasEn } from "@/lib/campanias/vigentes";
import { NextResponse, after } from "next/server";
import { clienteDe, quienDe, resolverPrincipal } from "@/lib/invitado-respuesta";
import { catalogoSoloVisibles } from "@/lib/catalogo-flag";
import { variantesSelector } from "@/lib/variantes-flag";
import { marcarStockCambiado } from "@/lib/cache-invalidar";
import { contactoDelPedido } from "@/lib/contacto-pedido-repo";
import { listaPrivadaDelComprador } from "@/lib/lista-cuenta-repo";
import { leerMediosPagoTolerante } from "@/lib/medios-pago-repo";
import { mediosSegunComprador } from "@/lib/mercadopago-flag";
import { esCompradorCuentaCorriente, pagoValidoConMedios } from "@/lib/medios-pago";
import { medioAdmiteCambio } from "@/lib/cambiar-medio-pago";
import { SLUG_TRANSFERENCIA } from "@/lib/cuentas-bancarias";
import { procesadorConfigurado } from "@/lib/pagos";
import { proveedorDeIntento } from "@/lib/pagos/cuentas-sucursales";
import { resolverIntentoAbierto } from "@/lib/pagos/intento-abierto";
import { configMpPara } from "@/lib/pagos/mp-public-key";
import { avisarOperadorPedidoNuevo, avisarPedidoRecibido, avisarPedidoSiFalta, avisoOperadorAlCrear } from "@/lib/pedido-avisos";
import { cotizarConMedio } from "@/lib/pedido-medio";
import { cambiarMedioPedido, intentoAbiertoDelPedido, lineasDelPedidoParaCarrito, pedidoParaCambiarMedio } from "@/lib/pedidos";
import { permitirAsync } from "@/lib/rate-limit";
import { textosCuotas } from "@/lib/cuotas-textos";
import { getMarca } from "@/lib/marca";
import { elegirRegistro, textosDe } from "@/lib/registro";
import { textosRevalidacion } from "@/lib/revalidacion-textos";
import { shopCuentaPrecios } from "@/lib/cuenta-alegra";
import { mensajePedidoDeOtroSitio, pedidoEsDeEsteSitio, sitioOrigenDeEntorno } from "@/lib/sitio-origen";

/**
 * POST /api/pedidos/:id/medio — cambia el medio de pago (o las cuotas) de un pedido pendiente con
 * cobro en línea, SOBRE EL MISMO pedido: mismo id y número, sin crear otro. Body: `{ pagoMetodo,
 * cuotas?, totalVisto? }`.
 *
 * Todo se decide en el servidor: dueño, estado, que no haya un cobro en vuelo ni un pago informado
 * (409), que el medio sea ofrecible para la entrega del pedido y el comprador (cuenta corriente,
 * credenciales del procesador, mínimos de cuotas) y los precios, que se recotizan con la lista del
 * medio nuevo con las MISMAS funciones que crear el pedido (`cotizarConMedio`). Las cantidades no
 * cambian: la reserva de stock se mantiene (la cotización ignora el stock que el propio pedido ya
 * reserva). Si algo quedó sin precio o no disponible, 409 y el pedido sigue como estaba. Con un medio
 * sin cobro en línea se manda "pedido recibido" (una vez: la clave de idempotencia del aviso es por
 * pedido); con uno en línea no se avisa nada hasta el pago.
 */
const MAX_CAMBIOS_POR_MINUTO = 10;

/**
 * Trato de la marca (`lib/registro.ts`) en los mensajes que ve el comprador: `await rv(usted, vos)`.
 * Se lee recién al responder un error (la marca está cacheada).
 */
async function rv(usted: string, vos: string): Promise<string> {
  return elegirRegistro((await getMarca()).registro, usted, vos);
}

const mensajePagoEnCurso = () =>
  rv(
    "Este pedido tiene un pago en proceso. Espere unos minutos a que se confirme antes de cambiar el medio de pago.",
    "Este pedido tiene un pago en proceso. Esperá unos minutos a que se confirme antes de cambiar el medio de pago.",
  );

const mensajePagoEnRevision = () =>
  rv("Este pedido tiene un pago en revisión. Comuníquese con nosotros.", "Este pedido tiene un pago en revisión. Escribinos.");

const conflicto = (error: string, motivo: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, motivo, ...extra }, { status: 409 });

/**
 * GET /api/pedidos/:id/medio — las líneas del pedido pendiente propio (para devolverlas al carrito
 * cuando el cobro ya lo vació), su entrega y su contacto (para precargar el checkout y volver directo
 * al paso Pago con un pedido retomado).
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const r = await resolverPrincipal(req, id || null);
  if ("respuesta" in r) return r.respuesta;
  const pedido = id ? await pedidoParaCambiarMedio(id, r.principal.dueno) : null;
  if (!pedido) return NextResponse.json({ error: "No se pudo cambiar el medio de pago" }, { status: 404 });
  return NextResponse.json({
    items: await lineasDelPedidoParaCarrito(id),
    entrega: { tipo: pedido.entregaTipo, ...pedido.entrega },
    contacto: pedido.contacto,
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const resolucion = await resolverPrincipal(req, id || null);
  if ("respuesta" in resolucion) return resolucion.respuesta;
  const { principal } = resolucion;
  // El invitado nunca tiene cuenta corriente ni lista privada: `cliente` es null.
  const cliente = clienteDe(principal);
  if (!await permitirAsync(`pedido-medio:${quienDe(principal)}`, MAX_CAMBIOS_POR_MINUTO, 60_000)) {
    return NextResponse.json(
      {
        error: await rv(
          "Hizo demasiados intentos. Espere un minuto e inténtelo de nuevo.",
          "Hiciste demasiados intentos. Esperá un minuto y probá de nuevo.",
        ),
      },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  if (!id) return NextResponse.json({ error: "Falta el pedido" }, { status: 400 });

  let body: { pagoMetodo?: unknown; cuotas?: unknown; forma?: unknown; totalVisto?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }
  const pagoMetodo = typeof body.pagoMetodo === "string" ? body.pagoMetodo.trim().slice(0, 40) : "";
  if (!pagoMetodo) return NextResponse.json({ error: await rv("Indique el medio de pago.", "Indicá el medio de pago.") }, { status: 400 });

  const dueno = principal.dueno;

  try {
    const pedido = await pedidoParaCambiarMedio(id, dueno);
    // No existe, es de otro o ya no está pendiente: el mismo 404 genérico que cancelar.
    if (!pedido) return NextResponse.json({ error: "No se pudo cambiar el medio de pago" }, { status: 404 });
    // Guarda de sitio (D9): se recotiza con la cuenta de precios de ESTE despliegue, que sólo es la
    // del pedido si se hizo acá. Desde otra tienda, 409 sin tocar nada.
    if (!pedidoEsDeEsteSitio(pedido.sitioOrigen, { sitio: sitioOrigenDeEntorno(), cuentaPrecios: shopCuentaPrecios() })) {
      return conflicto(mensajePedidoDeOtroSitio(textosDe((await getMarca()).registro)), "otro_sitio");
    }
    if (pedido.pagoRevision) return conflicto(await mensajePagoEnRevision(), "pago_en_revision");
    if (!medioAdmiteCambio(pedido.pagoMetodo)) {
      return conflicto("Este pedido ya no admite cambiar el medio de pago.", "no_cambia");
    }

    // Un cobro en vuelo se cierra o se espera: igual que antes de cancelar (consulta al procesador).
    const abierto = await intentoAbiertoDelPedido(id, dueno);
    if (abierto) {
      // Con las credenciales de la cuenta del pedido (la misma con la que se cobró).
      const proveedor = await proveedorDeIntento(abierto);
      const resolucion = proveedor ? await resolverIntentoAbierto(id, abierto, proveedor) : "en_curso";
      if (resolucion === "pagado") {
        return conflicto(
          await rv(
            "Este pedido ya se pagó, así que no se puede cambiar el medio de pago. Escríbanos si necesita modificarlo.",
            "Este pedido ya se pagó, así que no se puede cambiar el medio de pago. Escribinos si necesitás modificarlo.",
          ),
          "pagado",
        );
      }
      if (resolucion === "en_curso") return conflicto(await mensajePagoEnCurso(), "pago_en_curso");
    }

    // Medio ofrecible HOY para la entrega del pedido y el comprador (releído sin caché).
    const mediosCrm = await mediosSegunComprador(await leerMediosPagoTolerante());
    const opcionesMedios = {
      procesadorDisponible: procesadorConfigurado,
      esCuentaCorriente: esCompradorCuentaCorriente(cliente),
    };
    if (!pagoValidoConMedios(mediosCrm, pedido.entregaTipo, pagoMetodo, opcionesMedios)) {
      return NextResponse.json(
        { error: "Ese medio de pago no está disponible para la entrega elegida." },
        { status: 400 },
      );
    }

    const idListaPrivada = cliente ? await listaPrivadaDelComprador() : null;
    const campanias = await campaniasActivasEn(pedido.creadoEn);
    const resuelto = await cotizarConMedio({
      lineas: pedido.lineas,
      entregaTipo: pedido.entregaTipo,
      pagoMetodo,
      cuotasPedidas: body.cuotas,
      formaPedida: body.forma,
      mediosCrm,
      opcionesMedios,
      idListaPrivada,
      soloVisibles: await catalogoSoloVisibles(),
      ...((await variantesSelector()) ? { agrupar: true } : {}),
      // Decisión C: un pedido creado durante una campaña conserva su precio aunque cambie el medio.
      ...(campanias.length ? { campanias } : {}),
      excluirPedidoId: id,
      ignorarStock: true,
      origen: "/api/pedidos/:id/medio",
      // El envío es el congelado en el pedido: no se recalcula con la zona de hoy (flag `envio-por-zona`).
      ...(pedido.costoEnvio > 0 ? { costoEnvioPara: () => pedido.costoEnvio, envioGratisAplica: false } : {}),
      // El cupón congelado del pedido (sin volver a mirar vigencia, mínimo ni cuenta): con una opción
      // no elegible la cotización sale sin descuento y el pedido lo pierde.
      ...(pedido.cupon
        ? { cupon: { promo: promoDesdePedido(pedido.cupon), motivoCuenta: null, verificado: true, congelado: true } }
        : {}),
    });
    if (!resuelto.ok) {
      if (resuelto.motivo === "forma_no_disponible") {
        return NextResponse.json(
          { error: "Esa forma de pago no está disponible para este medio.", motivo: "forma_no_disponible" },
          { status: 400 },
        );
      }
      return NextResponse.json(
        { error: textosCuotas(textosDe((await getMarca()).registro)).cuotasNoDisponibles, motivo: "cuotas_no_disponibles" },
        { status: 422 },
      );
    }
    const { cuotasPedido, idListaMedio, formaCobro, cotizacion } = resuelto;

    if (cotizacion.hayProblemas) {
      return conflicto(
        cotizacion.lineas.some((l) => l.sinPrecio)
          ? await rv(
              "Hay productos sin precio para su cuenta. Consulte con un asesor.",
              "Hay productos sin precio para tu cuenta. Consultá con un asesor.",
            )
          : await rv(
              "Algunos productos cambiaron y no se puede cambiar el medio de pago. Su pedido quedó como estaba.",
              "Algunos productos cambiaron y no se puede cambiar el medio de pago. Tu pedido quedó como estaba.",
            ),
        "productos_cambiaron",
        { cotizacion },
      );
    }

    // El comprador confirma lo que vio: si el total con el medio nuevo difiere, no se toca nada.
    const totalVisto = typeof body.totalVisto === "number" && Number.isFinite(body.totalVisto) ? body.totalVisto : null;
    if (totalVisto !== null && Math.abs(totalVisto - cotizacion.total) >= 0.005) {
      return conflicto(
        await rv(
          "El precio de algunos productos cambió. Revise el nuevo total antes de confirmar.",
          "El precio de algunos productos cambió. Revisá el nuevo total antes de confirmar.",
        ),
        "precio_cambio",
        { totalNuevo: cotizacion.total, cotizacion },
      );
    }

    const r = await cambiarMedioPedido(id, dueno, {
      pagoMetodo,
      cuotas: cuotasPedido,
      formaCobro,
      idPriceList: idListaPrivada ?? idListaMedio ?? null,
      cotizacion,
      ...(pedido.cupon ? { cupon: cuponTrasRecotizar(pedido.cupon, cotizacion) } : {}),
    });
    if (!r.ok) {
      switch (r.motivo) {
        case "no_existe":
          return NextResponse.json({ error: "No se pudo cambiar el medio de pago" }, { status: 404 });
        case "no_cambia":
          return conflicto("Este pedido ya no admite cambiar el medio de pago.", "no_cambia");
        case "pago_en_curso":
          return conflicto(await mensajePagoEnCurso(), "pago_en_curso");
        case "pago_en_revision":
          return conflicto(await mensajePagoEnRevision(), "pago_en_revision");
        case "pago_informado":
          return conflicto(
            await rv(
              "Este pedido ya tiene un pago informado y no se puede cambiar el medio de pago desde la tienda. Comuníquese con nosotros.",
              "Este pedido ya tiene un pago informado y no se puede cambiar el medio de pago desde la tienda. Escribinos.",
            ),
            "pago_informado",
          );
        case "lineas_distintas":
          return conflicto(
            await rv(
              "El pedido cambió. Revíselo antes de elegir otro medio de pago.",
              "El pedido cambió. Revisalo antes de elegir otro medio de pago.",
            ),
            "productos_cambiaron",
          );
        // Pasa a un medio lento y el pedido ya no reservaba (pago en línea abandonado): el stock o el
        // cupón ya no alcanzan. El pedido sigue con su medio.
        case "sin_stock":
          return conflicto(textosRevalidacion(textosDe((await getMarca()).registro)).sinStock, "sin_stock");
        case "cupon_no_vigente":
          return conflicto(
            textosRevalidacion(textosDe((await getMarca()).registro)).cuponNoVigente,
            "cupon_no_vigente",
          );
      }
    }

    // La reserva cambió de vencimiento: el listado cacheado se renueva. Nunca tira.
    marcarStockCambiado("cambiar el medio de pago de un pedido");

    // Avisos (ver `avisarPedidoSiFalta`):
    // - Si todavía no salieron (lo normal: el comprador cambia desde la pantalla de transferencia), no
    //   hay nada que corregir. Con cobro en línea salen al aprobarse el pago; con transferencia, al irse
    //   de la pantalla o desde el cron; con otro medio sin cobro en línea, ahora.
    // - Si ya salieron por transferencia (cambió después del cron), el local recibe "Cambió el medio
    //   de pago" y, si el medio nuevo es sin cobro en línea, el comprador otro "recibido".
    const desdeTransferenciaAvisada =
      pedido.pagoMetodo === SLUG_TRANSFERENCIA && pagoMetodo !== SLUG_TRANSFERENCIA && pedido.avisosEnviados;
    if (desdeTransferenciaAvisada) {
      after(async () => {
        if (avisoOperadorAlCrear(pagoMetodo)) await avisarPedidoRecibido(id, pagoMetodo);
        await avisarOperadorPedidoNuevo(id, { medioAnterior: pedido.pagoMetodo });
      });
    } else if (avisoOperadorAlCrear(pagoMetodo) && pagoMetodo !== SLUG_TRANSFERENCIA) {
      after(() => avisarPedidoSiFalta(id).then(() => undefined));
    }

    const contacto = await contactoDelPedido(id, (await getMarca()).registro, r.numero);
    return NextResponse.json({
      id: r.id,
      numero: r.numero,
      cuotas: r.cuotas,
      formaCobro: r.formaCobro,
      total: r.total,
      cuentaPago: r.cuentaPago,
      cotizacion,
      ...(contacto ? { contacto } : {}),
      ...(await configMpPara({ id, sucursal: pedido.sucursal, facturaSucursal: pedido.facturaSucursal }, pagoMetodo)),
    });
  } catch (err) {
    if (err instanceof UnidadesCampaniaError) {
      // Otro checkout se llevó las últimas unidades a precio de campaña entre la cotización y el cambio.
      return NextResponse.json(
        {
          error: await rv(
            "Ya no quedan suficientes unidades a precio de campaña de un producto. Revise el pedido.",
            "Ya no quedan suficientes unidades a precio de campaña de un producto. Revisá el pedido.",
          ),
          motivo: "unidades_campania",
          quedan: err.quedan,
          ids: err.ids,
        },
        { status: 409 },
      );
    }
    console.error("[/api/pedidos/:id/medio] POST error:", err);
    return NextResponse.json(
      {
        error: await rv(
          "No pudimos cambiar el medio de pago. Inténtelo de nuevo en un momento.",
          "No pudimos cambiar el medio de pago. Probá de nuevo en un momento.",
        ),
      },
      { status: 500 },
    );
  }
}
