import { redirect } from "next/navigation";
import { rutaIngreso } from "@/lib/ingreso";
import { CheckoutClient } from "@/components/CheckoutClient";
import { identidadActual } from "@/lib/auth";
import { admiteEnvio } from "@/lib/facturacion";
import { datosDelContacto, paraElCliente } from "@/lib/datos-del-contacto";
import { telefonoDelCheckout } from "@/lib/contacto-alegra";
import { CONFIG_ENVIO_DEFAULT, configEnvioPublica } from "@/lib/envio";
import { envioPorZonaHabilitado } from "@/lib/envio-zona-flag";
import { reglasVentaCacheadas } from "@/lib/sucursales-datos";
import { listarDirecciones } from "@/lib/direcciones-envio-db";
import type { DireccionEnvio } from "@/lib/direcciones-envio";
import { opcionesCheckoutDelVisitante } from "@/lib/zona-servidor";
import { ubicacionDelVisitante } from "@/lib/ubicacion-servidor";
import { ubicacionExactaVerificada } from "@/lib/ubicacion-exacta";
import { claveProvincia } from "@/lib/sucursales";
import type { EleccionInicialCheckout } from "@/lib/checkout-ubicacion";
import type { EleccionUbicacion } from "@/lib/ubicacion";
import { mediosOfreciblesComprador } from "@/lib/medios-pago-datos";
import { esCompradorCuentaCorriente, mediosVisiblesPara } from "@/lib/medios-pago";
import { listaPrivadaDelComprador } from "@/lib/lista-cuenta-repo";
import { idPagoDeRetorno } from "@/lib/pagos/mercadopago-preferencia";
import { esRetornoNave } from "@/lib/pagos/retorno-nave";
import { getTarjetasMercadoPago } from "@/lib/pagos/tarjetas-aceptadas-mp";
import { compraInvitadoHabilitada } from "@/lib/compra-invitado-flag";
import { resolverRetornoInvitado, type InvitadoCheckout } from "@/lib/checkout-invitado";
import { datosDelContactoInvitado } from "@/lib/facturacion-invitado";

/**
 * Direcciones guardadas para precargar el envío. Si la consulta falla (por
 * ejemplo, `0003` todavía sin aplicar) el checkout sigue como antes, sin
 * direcciones: comprar importa más que la precarga.
 */
async function direccionesParaCheckout(
  clerkUserId: string,
): Promise<DireccionEnvio[]> {
  try {
    return await listarDirecciones(clerkUserId);
  } catch (err) {
    console.error(
      "[checkout] no se pudieron leer las direcciones guardadas:",
      err,
    );
    return [];
  }
}

/** Solo identificadores: la elección de «Enviar a» ya validada contra el dueño y los locales. */
function eleccionParaCheckout(e: EleccionUbicacion, conZona: boolean): EleccionInicialCheckout {
  if (e.tipo === "retiro") return { tipo: "retiro", sucursal: e.sucursal?.slug };
  if (e.tipo === "envio") {
    // «Usar mi ubicación» con el envío por zona: calle, localidad, CP y token ya verificados (si vencieron, nada).
    const x = conZona ? ubicacionExactaVerificada(e, claveProvincia(e.provincia) || null) : null;
    return {
      tipo: "envio",
      direccionId: e.direccion?.id,
      provincia: e.provincia ?? undefined,
      // Para arrancar la ciudad y el CP de «otra dirección» con lo que ya eligió en «Enviar a».
      ...(e.localidad ? { localidad: e.localidad } : {}),
      ...(e.cp ? { cp: e.cp } : {}),
      ...(x
        ? { exacta: { calle: x.calle, localidad: e.localidad, ...(x.cp ? { cp: x.cp } : {}), geoToken: x.geoToken, precision: x.precision } }
        : {}),
    };
  }
  return { tipo: "ninguna" };
}

/**
 * El checkout exige estar logueado, pero NO tener cuenta corriente vinculada:
 * quien no vinculó compra a lista general (decisión de producto). Se corta acá,
 * en el servidor, para que la página nunca renderice sin identidad.
 */
export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{
    pedido?: string | string[];
    pago?: string | string[];
    payment_id?: string | string[];
    collection_id?: string | string[];
    t?: string | string[];
  }>;
}) {
  const { pedido, pago, payment_id, collection_id, t } = await searchParams;
  // Reintento del pago de un pedido existente (`/checkout?pedido=<id>`): el servidor lo valida.
  const pedidoReintento = typeof pedido === "string" && pedido ? pedido : null;
  // `pago=mp`: el comprador vuelve de Mercado Pago (back_urls de la preferencia). Sólo hay un pago que
  // confirmar si Mercado Pago manda su id: con "Volver a la tienda" sin pagar llega `payment_id=null`
  // y el checkout tiene que volver a ofrecer los medios de pago, no quedarse en "Estamos confirmando".
  const pagoMercadoPagoId = pedidoReintento !== null && pago === "mp" ? idPagoDeRetorno({ payment_id, collection_id }) : null;
  const retornoMercadoPago = pagoMercadoPagoId !== null;
  // `pago=nave`: vuelve de Nave. Sólo dice eso: el estado del pago sale del sondeo (consulta a Nave), nunca de la URL.
  const retornoNave = esRetornoNave(pedidoReintento, pago);
  // Las reglas y los medios de pago no dependen de la identidad: arrancan antes de esperarla para
  // que se resuelvan en paralelo con esa consulta en vez de después (misma
  // semántica, una espera menos en la cascada). `identidadActual` decide el
  // redirect, así que a ella sí hay que esperarla antes de renderizar.
  // Flag `envio-por-zona`: prendido, la config trae los métodos por zona (nunca viajan al navegador).
  const reglasPromise = envioPorZonaHabilitado().then((envioZona) => reglasVentaCacheadas(envioZona));
  const mediosPromise = mediosOfreciblesComprador();
  const tarjetasPromise = getTarjetasMercadoPago();

  const { clerkUserId, cliente, nombre, email } = await identidadActual();
  // Compra como invitado (flag `compra-invitado`, apagado por defecto = login obligatorio como siempre).
  // El flag se evalúa SÓLO para quien no tiene sesión: quien la tiene nunca ve el formulario de invitado.
  let invitado: InvitadoCheckout | null = null;
  if (!clerkUserId && !cliente) {
    const retornoInvitado = resolverRetornoInvitado(pedidoReintento, typeof t === "string" && t ? t : null);
    // Con un token de compra válido de ESE pedido (lo acuña `/pagar/[token]` o vuelve de un pago) se retoma
    // el cobro aunque el flag esté apagado: el flag gobierna crear pedidos nuevos, no pagar uno existente.
    if (!retornoInvitado.tokenRetorno && !(await compraInvitadoHabilitada())) redirect(rutaIngreso("/checkout"));
    invitado = {
      activo: true,
      turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "",
      ...retornoInvitado,
    };
  }

  // Sin datos fiscales no se puede facturar la compra. Se resuelve acá y se
  // avisa arriba de todo, en vez de dejar que llene el formulario entero y
  // recién rebote contra el 409 al apretar "Confirmar". Misma lectura que
  // `POST /api/pedidos` (`datosDelContacto`): vinculado ⇒ espejo de Alegra.
  //
  // Los medios de pago son los del CRM, sin Mercado Pago si faltan las credenciales en el Shop. Las
  // cuotas sin interés viajan en cada medio (`condicionesCuotas`); el servidor sólo las ofrece con el
  // flag `cuotas-cobro` prendido.
  const [reglas, mediosOfrecidos, tarjetasMercadoPago] = await Promise.all([
    reglasPromise,
    mediosPromise,
    tarjetasPromise,
  ]);
  // Cuenta corriente: al navegador sólo viaja el medio de su audiencia; al resto, nunca ese medio
  // (ni su nombre ni sus instrucciones). El servidor vuelve a validar en `POST /api/pedidos`.
  const esCuentaCorriente = esCompradorCuentaCorriente(cliente);
  const mediosPago = mediosVisiblesPara(mediosOfrecidos, esCuentaCorriente);
  // Sus precios de cliente (lista online privada): sólo cambia un texto del paso Pago. Si la lectura
  // falla, el checkout sigue como siempre (la cotización la vuelve a resolver el servidor).
  const conPreciosDeCliente = esCuentaCorriente
    ? await listaPrivadaDelComprador().then(Boolean, (err: unknown) => {
        console.error(`[checkout] no se pudo leer la lista privada: ${err instanceof Error ? err.name : "desconocido"}`);
        return false;
      })
    : false;
  // Con el flag `sucursales`: locales de retiro y zona vigente. null = como siempre.
  const sucursales = await opcionesCheckoutDelVisitante().catch(
    (err: unknown) => {
      console.error("[checkout] no se pudieron leer las sucursales:", err);
      return null;
    },
  );
  // Sin la elección el checkout arranca como siempre: una falla al leerla no frena la compra.
  const eleccion = await ubicacionDelVisitante()
    .then((u) => eleccionParaCheckout(u.eleccion, (reglas.envio?.metodos?.length ?? 0) > 0))
    .catch((err: unknown) => {
      console.error("[checkout] no se pudo leer la ubicación elegida:", err);
      return null;
    });
  // El invitado no tiene contacto de Alegra, perfil ni direcciones guardadas: nada de eso se consulta.
  const [dc, direcciones] = await Promise.all([
    invitado ? datosDelContactoInvitado({ pais: "AR" }) : datosDelContacto({ clerkUserId, cliente }),
    // Sólo con Clerk: la cookie del CRM sin Clerk no guarda direcciones.
    clerkUserId ? direccionesParaCheckout(clerkUserId) : [],
  ]);

  const perfil = dc.perfil;
  // Su documento ya es de un cliente de Alegra y no vinculó: se le ofrece
  // vincular siempre, tenga o no cuenta corriente (el vínculo ata la compra al
  // contacto y trae sus datos de Alegra).
  const sugerirVincular = !invitado && !cliente && !!perfil?.coincideConAlegra;
  // Para el formulario del no vinculado: sólo las columnas que muestra.
  const perfilUI = perfil
    ? {
        pais: perfil.pais,
        tipoDoc: perfil.tipoDoc,
        nroDoc: perfil.nroDoc,
        razonSocial: perfil.razonSocial,
        condicionIva: perfil.condicionIva,
        domicilioCalle: perfil.domicilioCalle,
        domicilioCiudad: perfil.domicilioCiudad,
        domicilioProvincia: perfil.domicilioProvincia,
        domicilioCp: perfil.domicilioCp,
        telefono: perfil.telefono,
      }
    : null;

  return (
    <>
      {/* Sin footer en mobile: ver `[data-sin-footer-mobile]` en globals.css. */}
      <span data-sin-footer-mobile hidden />
      <CheckoutClient
        nombreSugerido={
          dc.datos.razonSocial ?? cliente?.razonsocial ?? nombre ?? ""
        }
        // Vinculado: el de Alegra (no se vuelve a pedir); si no hay, el del perfil.
        telefonoSugerido={
          telefonoDelCheckout({
            telefonoAlegra: dc.telefonoAlegra,
            telefonoPerfil: perfil?.telefono,
          }).inicial
        }
        emailCliente={cliente?.email ?? email}
        facturacion={paraElCliente(dc)}
        perfilFacturacion={perfilUI}
        admiteEnvio={admiteEnvio(dc.datos.pais)}
        configEnvio={configEnvioPublica(reglas.envio ?? CONFIG_ENVIO_DEFAULT)}
        envioPorZona={(reglas.envio?.metodos?.length ?? 0) > 0}
        conTransportistas={(reglas.envio?.transportistas?.length ?? 0) > 0}
        direccionesGuardadas={direcciones}
        sugerirVincular={sugerirVincular}
        sucursales={sucursales}
        mediosPago={mediosPago}
        tarjetasMercadoPago={tarjetasMercadoPago}
        esCuentaCorriente={esCuentaCorriente}
        conPreciosDeCliente={conPreciosDeCliente}
        eleccionInicial={eleccion}
        pedidoReintento={pedidoReintento}
        retornoMercadoPago={retornoMercadoPago}
        retornoNave={retornoNave}
        pagoMercadoPagoId={pagoMercadoPagoId ?? undefined}
        invitado={invitado}
      />
    </>
  );
}
