"use client";

import { CampoCupon } from "@/components/checkout/CampoCupon";
import { LineaCupon } from "@/components/checkout/LineaCupon";
import { montosAntesDelCupon, textoCuponNoAplicaEnCambio } from "@/lib/cupones/ui";
import { frasePrecio } from "@/lib/promociones/promo";
import { ahorroCampania } from "@/lib/carrito-precios";
import { MetaCuotas } from "@/components/checkout/MetaCuotas";
import { resumenCuotas, type EleccionCuotas } from "@/lib/cuotas-formulario";
import { montoPorCuota } from "@/lib/cuotas-sin-interes";
import { TEXTOS_CUOTAS } from "@/lib/cuotas-textos";
import { TEXTOS_PRECIOS_CLIENTE } from "@/lib/precios-cliente-textos";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import { Alert, Button, Checkbox, Field, Input, PaymentLogos, Select, Spinner, Stepper, type PaymentLogo } from "@myd-org/ui";
import { useCart } from "@/context/CartContext";
import { useCotizacion } from "@/hooks/useCotizacion";
import { AvisoEnvioZona, FilaEnvioResumen } from "@/components/checkout/EnvioZona";
import { cp4 } from "@/lib/envios/cp";
import { OpcionesEnvio } from "@/components/checkout/OpcionesEnvio";
import { textoPrecioEstimado, textosEnvioZona } from "@/lib/envio-zona-textos";
import { camposPedidoEnvioZona, destinoParaCotizar, precargaDeUbicacion, type UbicacionElegida } from "@/lib/envio-zona-checkout";
import { formaInicialDelMedio, hayCreditoEnUnPago, pagoParaCotizar } from "@/lib/lista-medio";
import {
  ahorroFrente,
  bajadaOpcion,
  opcionElegida,
  opcionesDePago,
  pieCuentaMp,
  pieDelMedioCon,
  pieTransferencia,
  textoConfirmar,
  textoPagaConMedioCon,
  tituloEnFrase,
  tituloOpcion,
  type OpcionPago,
} from "@/lib/opciones-pago";
import { useMarca } from "@/components/MarcaProvider";
import { textosDe, type ElegirTexto } from "@/lib/registro";
import { hayReglasPorLocalidad } from "@/lib/envio-gratis";
import { leerFormaCobro, tipoDeForma, type FormaPrecio } from "@/lib/pagos/opciones-cobro";
import { contenidoDistinto, COPY_CARRITO, type CartItem } from "@/lib/carrito-cliente";
import { PagoMercadoPago } from "@/components/PagoMercadoPago";
import { PagoNave } from "@/components/PagoNave";
import { PagoPayway } from "@/components/PagoPayway";
import { SelectorDireccionEnvio } from "@/components/SelectorDireccionEnvio";
import { DireccionAutocomplete } from "@/components/DireccionAutocomplete";
import { claveProvincia } from "@/lib/sucursales";
import { PROVINCIAS_SELECTOR, type OpcionesCheckoutSucursales } from "@/lib/zona";
import { VincularClient } from "@/components/VincularClient";
import { OTRA_DIRECCION, entregaDesdeGuardada, entregaElegida, type DireccionEnvio } from "@/lib/direcciones-envio";
import {
  cuerpoDeSincronizacion,
  cpDeSugerencia,
  entregaInicialDeEleccion,
  estadoInicialCheckout,
  sincronizarUbicacion,
  type EleccionInicialCheckout,
  type OpcionEntregaCheckout,
} from "@/lib/checkout-ubicacion";
import { fmtPrecio } from "@/lib/format";
import { BarraFija } from "@/components/checkout/BarraFija";
import { CompletarFacturacionDialog } from "@/components/checkout/CompletarFacturacionDialog";
import { FacturacionForm, type PerfilFacturacionUI } from "@/components/FacturacionForm";
import {
  estadoFacturacionCheckout,
  facturacionParaEntrega,
  hayTelefonoParaPedido,
  soloFaltaDomicilio,
  type CampoFacturacion,
  type Complemento,
} from "@/lib/contacto-alegra";
import type { DatosDelContactoPublico } from "@/lib/datos-del-contacto";
import { nombreConMarca } from "@/lib/formato-nombre";
import { formatMarca } from "@/lib/formato-rubro";
import {
  CONDICION_IVA_LABEL,
  TIPO_DOC_LABEL,
  domicilioEnLinea,
  domicilioFiscalOpcional,
  formatearDoc,
  type CondicionIva,
  type DatosFacturacion,
  type TipoDoc,
} from "@/lib/facturacion";
import {
  ENTREGA_LABEL,
  evaluarEnvio,
  type EnvioEvaluado,
  type ConfigEnvio,
  type EntregaTipo,
} from "@/lib/envio";
import { provinciaCanonica } from "@/lib/provincias";
import { useAlOcultar } from "@/lib/use-al-ocultar";
import { PedidoContacto } from "@/components/PedidoContacto";
import { pagoAEnviar, pasosCheckout, trasGuardarFacturacion, type PasoCheckout } from "@/lib/checkout-flujo";
import {
  TEXTO_CARRITO_A_CONFIRMAR,
  TEXTO_PEDIDO_A_CONFIRMAR,
  pedidoAConfirmarPorModalidad,
  type FlujoPedido,
} from "@/lib/venta-sin-stock";
import { ChipsMedioPago } from "@/components/checkout/ChipsMedioPago";
import { CardOpcionPago } from "@/components/checkout/CardOpcionPago";
import { textoBannerDelMedio, textoDeAhorro, type ChipMedio } from "@/lib/medios-pago-chips";
import { logosTarjetas, type TarjetasAceptadas } from "@/lib/pagos/tarjetas-aceptadas";
import { tarjetasPayway } from "@/lib/pagos/tarjetas-payway";
import type { ContactoPedidoVista } from "@/lib/contacto-pedido";
import {
  SLUG_MERCADOPAGO,
  SLUG_NAVE,
  SLUG_PAYWAY,
  procesadorDeMedio,
  esPagoEnLinea,
  medioElegido,
  mediosParaModalidad,
  type MedioPago,
} from "@/lib/medios-pago";
import { DisponibilidadLineas, ListaLineas } from "@/components/producto/DisponibilidadLineas";
import { resumenEntregaPedido, type DisponibilidadVista } from "@/lib/disponibilidad-textos";
import { itemDe } from "@/lib/tracking/eventos";
import { track } from "@/lib/tracking/track";
import { InformarPago } from "@/components/mi-cuenta/cuenta-corriente/InformarPago";
import { textoPlazoComprobanteCheckout } from "@/lib/comprobantes/pedido";
import { rutaIngreso } from "@/lib/ingreso";
import { CuentaTransferencia } from "@/components/CuentaTransferencia";
import { PasoNumerado } from "@/components/PasoNumerado";
import { useAvisarAlSalir } from "@/components/checkout/useAvisarAlSalir";
import { SLUG_TRANSFERENCIA, type CuentaPagoSnapshot } from "@/lib/cuentas-bancarias";
import { precargaDeEntrega, puedeCambiarMedioPago, retomaEnPasoPago, type EntregaDelPedido } from "@/lib/cambiar-medio-pago";
import { DomicilioInvitado, FormularioInvitado } from "@/components/FormularioInvitado";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import type { InvitadoCheckout } from "@/lib/checkout-invitado";
import {
  camposDeInvitadoParaPedido,
  DATOS_INVITADO_VACIOS,
  emailNormalizado,
  emailParaCupon,
  erroresFacturacionInvitado,
  invitadoCompleto,
  validarContactoInvitado,
  type DatosInvitado,
} from "@/lib/invitado-form";
import { erroresInvitado, textosInvitado } from "@/lib/invitado-textos";
import { CrearCuentaCta } from "@/components/CrearCuentaCta";
import { fetchConToken, fijarTokenInvitado, quitarTokenDeLaUrl } from "@/lib/invitado-token-cliente";

/*
 * Entrada de la pantalla de éxito (momento único por compra: acá sí va algo de
 * festejo). `starting:` es @starting-style: anima al montar sin JS, y el
 * navegador que no lo soporta muestra todo quieto. El check entra con un leve
 * rebote y el texto sube escalonado 60 ms; con reduced motion, sólo fade.
 * Strings literales para que Tailwind las genere.
 */
const POP_EXITO =
  "transition-[opacity,scale] duration-[400ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] starting:scale-[0.6] starting:opacity-0 motion-reduce:starting:scale-100";
const ENTRADA_EXITO =
  "transition-[opacity,translate] duration-[250ms] ease-[cubic-bezier(0.23,1,0.32,1)] starting:translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0";

function CheckCircleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
      <polyline points="22 4 12 14.01 9 11.01" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      <path d="M12 9v4M12 17h.01" />
    </svg>
  );
}

/** Facturación ya cargada, en lectura, dentro del paso "Sus datos". */
function ResumenFacturacion({ datos }: { datos: DatosDelContactoPublico["datos"] }) {
  const tipoDoc = datos.tipoDoc as TipoDoc | undefined;
  const filas = [
    { label: "Nombre o razón social", valor: datos.razonSocial },
    {
      label: tipoDoc ? (TIPO_DOC_LABEL[tipoDoc] ?? tipoDoc) : "Documento",
      valor: tipoDoc && datos.nroDoc ? formatearDoc(tipoDoc, datos.nroDoc) : datos.nroDoc,
    },
    {
      label: "Condición frente al IVA",
      valor: datos.condicionIva
        ? (CONDICION_IVA_LABEL[datos.condicionIva as CondicionIva] ?? datos.condicionIva)
        : undefined,
    },
    { label: "Domicilio fiscal", valor: domicilioEnLinea(datos) },
  ].filter((f) => f.valor);

  return (
    <div className="mb-6 border-b border-border pb-6">
      <h2 className="mb-4 font-display text-2xl font-medium text-text">Datos de facturación</h2>
      <dl className="grid gap-4 sm:grid-cols-2">
        {filas.map((f) => (
          <div key={f.label}>
            <dt className="text-xs uppercase tracking-wide text-muted">{f.label}</dt>
            <dd className="mt-0.5 text-sm font-medium text-text">{f.valor}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Volver / Continuar al pie de cada paso del checkout (en el celular, Continuar va en la barra fija). */
function NavPaso({
  error,
  onVolver,
  onContinuar,
  total,
}: {
  error?: string | null;
  onVolver?: () => void;
  onContinuar?: () => void;
  total?: number;
}) {
  return (
    <div className="mt-5 flex items-center gap-3">
      {onVolver && (
        <Button variant="ghost" className="hidden lg:inline-flex" onClick={onVolver}>
          Volver
        </Button>
      )}
      {onContinuar && (
        <div className="lg:ml-auto">
          <BarraFija total={total} error={error}>
            <Button size="lg" className="w-full lg:w-auto" onClick={onContinuar}>
              Continuar
            </Button>
          </BarraFija>
        </div>
      )}
    </div>
  );
}

function IconoFlechaConfirmar() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  );
}

function RadioCard({
  selected,
  onClick,
  title,
  description,
  chips,
  logos,
  disabled,
}: {
  selected: boolean;
  onClick: () => void;
  title: string;
  description?: string;
  /** Etiquetas del medio (las carga el admin): se muestran resaltadas bajo el título. */
  chips?: ChipMedio[];
  /** Logos de las tarjetas que acepta el medio (Mercado Pago: los de su API). */
  logos?: PaymentLogo[];
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full cursor-pointer items-start gap-3 rounded-[20px] p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
        selected
          ? "border-[1.5px] border-accent bg-surface shadow-2"
          : "border border-border bg-surface hover:border-accent"
      }`}
    >
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
          selected ? "border-primary bg-primary text-white" : "border-border"
        }`}
      >
        {selected && <span className="h-2 w-2 rounded-full bg-white" />}
      </span>
      <span>
        <span className="block text-sm font-semibold text-text">{title}</span>
        {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
        <ChipsMedioPago chips={chips} />
        {logos && logos.length > 0 && <PaymentLogos logos={logos} className="mt-2" />}
      </span>
    </button>
  );
}


/**
 * Datos de la cuenta para transferir en el paso Pago. `undefined` = todavía no llegó la cotización
 * (o no hay sesión): no se muestra nada hasta tenerla; `null` = sin cuenta aplicable.
 */

interface Props {
  /** Id del pedido cuyo pago se reintenta (`/checkout?pedido=`): se retoma ese, nunca se crea otro. */
  pedidoReintento?: string | null;
  /** Vuelve de pagar con su cuenta de Mercado Pago: se retoma en "Estamos confirmando su pago" (sondeo; el webhook registra el cobro). */
  retornoMercadoPago?: boolean;
  /** El `payment_id` de esa vuelta: el sondeo le pide al servidor que consulte ese pago si no lo conoce. */
  pagoMercadoPagoId?: string;
  /**
   * Vuelve de Nave (`pago=nave`). El pedido se retoma como cualquier reintento: queda en «Estamos
   * confirmando su pago» sólo si tiene un cobro en curso (la intención abierta), y el estado sale del sondeo.
   * Si ya está pagado, el carrito se vacía como al volver de Mercado Pago.
   */
  retornoNave?: boolean;
  nombreSugerido: string;
  /**
   * Teléfono precargado: el de Alegra del vinculado (`facturacion.telefonoAlegra`,
   * no hace falta tipearlo) o el guardado en Mis datos. Vacío = se pide acá; el
   * perfil lo aprende y, si Alegra no tiene ninguno, se sube a Alegra.
   */
  telefonoSugerido?: string;
  emailCliente?: string;
  /**
   * Datos de facturación de la lectura única (`datosDelContacto`): vinculado ⇒
   * espejo de Alegra; no vinculado ⇒ perfil. Sin `completo` no se puede
   * emitir la factura: se ofrece cargar lo que falta en un modal.
   */
  facturacion: DatosDelContactoPublico;
  /** Perfil del no vinculado, para precargar el formulario del modal. */
  perfilFacturacion?: PerfilFacturacionUI | null;
  /**
   * El comprador factura con documento argentino. Solo se envía dentro de
   * Argentina: al resto se le ofrece únicamente el retiro. El servidor lo
   * vuelve a controlar al crear el pedido.
   */
  admiteEnvio: boolean;
  /**
   * Configuración de envío del CRM resuelta en el server (cacheada: sólo para mostrar, el
   * servidor decide al cotizar y al pedir). Con el domicilio inactivo sólo se ofrece el retiro en
   * local, sin importar `admiteEnvio`. Si el envío es gratis o a coordinar lo dice `cotizacion.envio`.
   */
  configEnvio: ConfigEnvio;
  /**
   * Direcciones de envío guardadas en Mi cuenta (sólo con Clerk; la
   * predeterminada primero). Vacío = el checkout de siempre: anónimos no
   * llegan acá y la cookie del CRM sin Clerk no guarda direcciones.
   */
  direccionesGuardadas?: DireccionEnvio[];
  /**
   * El documento de facturación ya es de un cliente de Alegra y la cuenta no
   * está vinculada: se recomienda vincular antes de confirmar. Si
   * confirma igual, el pedido sale con `requiereRevision`.
   */
  sugerirVincular?: boolean;
  /**
   * Con el flag `sucursales` prendido (resuelto en el server): locales de retiro y zona vigente.
   * Habilita "Local de retiro" (retiro) y "Provincia de entrega" (envío). null = checkout de siempre.
   */
  sucursales?: OpcionesCheckoutSucursales | null;
  /**
   * Medios de pago del CRM que el Shop puede ofrecer (resueltos en el server: sin `mercadopago` si
   * faltan credenciales). El paso Pago muestra los activos que aplican a la modalidad; si no hay
   * ninguno el pedido sale "a_coordinar". `mercadopago` dispara el cobro en línea.
   */
  mediosPago?: MedioPago[];
  /** Tarjetas que acepta Mercado Pago (su API): logos bajo "Mercado Pago" en el paso Pago y sobre el formulario. */
  tarjetasMercadoPago?: TarjetasAceptadas;
  /**
   * El comprador tiene cuenta corriente (lo resuelve el server). Su único medio es el de audiencia
   * `cuenta_corriente`: sin elegir, sin cuotas ni cobro en línea; el pedido queda "a confirmar". El
   * servidor lo vuelve a validar en `POST /api/pedidos`.
   */
  esCuentaCorriente?: boolean;
  /**
   * Cuenta corriente con lista online privada (lo resuelve el server): el paso Pago aclara que los
   * precios son los suyos y que no se cobra nada en la tienda. Sin lista, el checkout de siempre.
   */
  conPreciosDeCliente?: boolean;
  /**
   * Elección de «Enviar a» del visitante (ya validada en el server): el checkout arranca con esa
   * entrega, local y dirección. null = como siempre.
   */
  eleccionInicial?: EleccionInicialCheckout | null;
  /**
   * Envío por zona (flag `envio-por-zona` prendido y con métodos cargados; lo resuelve el server).
   * Apagado, el checkout no manda destino ni muestra nada nuevo: es el de siempre.
   */
  envioPorZona?: boolean;
  /** Hay transportistas activos (change `envios-multiproveedor`): se pide el código postal y se eligen opciones. */
  conTransportistas?: boolean;
  /**
   * Compra como invitado (flag `compra-invitado`, resuelto en el server): sin sesión ni cuenta. El
   * token de la sesión de compra vive sólo en la memoria de la página. null = checkout de siempre.
   */
  invitado?: InvitadoCheckout | null;
}

/** Respuesta de `/api/pedidos/pendiente`. */
type PedidoRescatado = {
  id: string;
  numero: string;
  total: number;
  cuotas: number | null;
  pagoMetodo?: string;
  formaCobro?: FormaPrecio | null;
  lineas?: { id: string; qty: number }[];
  /** Ya hay un cobro enviado al procesador y sin resolver: se retoma en "Estamos confirmando su pago". */
  pagoEnCurso?: boolean;
  /** Vino de `?pedido=`: se retoma siempre, sin compararlo con el carrito ni cancelarlo. */
  explicito?: boolean;
  mpPublicKey?: string;
  mpCuenta?: string;
};

/**
 * Total del resumen lateral del pago. Con Mercado Pago sale de lo elegido en el formulario (lo mismo que
 * dice el botón "Pagar"): con interés desglosa el precio en 1 pago y el interés de la financiación.
 */
function ResumenTotalPedido({
  confirmado,
  eleccion,
}: {
  confirmado: { total: number; cuotas: number | null };
  eleccion: EleccionCuotas | null;
}) {
  const r = eleccion
    ? resumenCuotas(eleccion.opcion, eleccion.precioUnPago)
    : {
        total: confirmado.total,
        ...(confirmado.cuotas !== null && confirmado.cuotas > 1
          ? { linea: { texto: TEXTOS_CUOTAS.linea(confirmado.cuotas, montoPorCuota(confirmado.total, confirmado.cuotas)), sinInteres: true } }
          : {}),
      };
  return (
    <>
      {r.interes !== undefined && r.precioUnPago !== undefined && (
        <dl className="flex flex-col gap-1 border-t border-border pt-4 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{TEXTOS_CUOTAS.precioUnPago}</dt>
            <dd className="text-text">{fmtPrecio(r.precioUnPago)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{TEXTOS_CUOTAS.interesFinanciacion}</dt>
            <dd className="text-text">{fmtPrecio(r.interes)}</dd>
          </div>
        </dl>
      )}
      <div className="flex items-baseline justify-between gap-3 border-t border-border pt-4">
        <span className="font-semibold text-text">Total</span>
        <span className="font-display text-2xl font-medium tracking-tight text-text">{fmtPrecio(r.total)}</span>
      </div>
      {r.linea && (
        <p
          className={
            r.linea.sinInteres
              ? "rounded-md bg-success-soft px-3 py-2 text-sm font-semibold text-success"
              : "rounded-md bg-elevated px-3 py-2 text-sm font-semibold text-text"
          }
        >
          {r.linea.texto}
        </p>
      )}
    </>
  );
}

export function CheckoutClient({
  nombreSugerido,
  telefonoSugerido = "",
  emailCliente: emailClienteProp,
  facturacion,
  perfilFacturacion = null,
  admiteEnvio,
  configEnvio,
  envioPorZona = false,
  conTransportistas = false,
  direccionesGuardadas = [],
  sugerirVincular = false,
  sucursales = null,
  mediosPago = [],
  tarjetasMercadoPago,
  esCuentaCorriente = false,
  conPreciosDeCliente = false,
  eleccionInicial = null,
  pedidoReintento = null,
  retornoMercadoPago = false,
  pagoMercadoPagoId,
  retornoNave = false,
  invitado = null,
}: Props) {
  const { items, vaciarTrasPedido, ready, addItems, cupon, setCupon } = useCart();
  // Trato de la marca (`lib/registro.ts`). Memoizado: lo usan handlers y efectos, y `useRegistro()`
  // devuelve una función nueva en cada render.
  const { registro } = useMarca();
  const r = useMemo(() => textosDe(registro), [registro]);
  const TEXTOS_INVITADO = useMemo(() => textosInvitado(r), [r]);
  const ERRORES_INVITADO = useMemo(() => erroresInvitado(r), [r]);
  const TEXTOS_ENVIO_ZONA = useMemo(() => textosEnvioZona(r), [r]);
  const TEXTO_SESION_VENCIDA = r(
    "Su sesión venció. Inicie sesión para confirmar el pedido.",
    "Tu sesión venció. Iniciá sesión para confirmar el pedido.",
  );
  /**
   * Aviso del paso Pago cuando ningún medio aplica a la entrega elegida: el comprador tiene que saber
   * ANTES de confirmar que no va a pagar ahora ni elegir cómo.
   */
  const AVISO_PAGO_A_COORDINAR = r(
    "El pago se coordina con un asesor después de confirmar su pedido.",
    "El pago se coordina con un asesor después de confirmar tu pedido.",
  );
  // Compra como invitado: sus datos (correo, facturación) se cargan acá y viajan en el pedido; nada
  // se guarda en el navegador.
  const invitadoActivo = invitado?.activo === true;
  // El CP de «Enviar a» (si lo hay) arranca cargado: el comprador ya lo dio.
  const [datosInv, setDatosInv] = useState<DatosInvitado>(() => ({
    ...DATOS_INVITADO_VACIOS,
    cp: entregaInicialDeEleccion(eleccionInicial, direccionesGuardadas.length).cp,
  }));
  const [trampa, setTrampa] = useState("");
  const [erroresInv, setErroresInv] = useState<Record<string, string>>({});
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [reinicioTurnstile, setReinicioTurnstile] = useState(0);
  const iniciadoEn = useRef(0);
  useEffect(() => {
    iniciadoEn.current = Date.now();
  }, []);
  // El invitado sólo busca un pedido si vuelve de un pago con su token (ver el efecto del pendiente):
  // sin eso no hay nada que esperar y el spinner no debe quedar.
  const buscaPendienteAlMontar = !invitadoActivo || Boolean(invitado?.tokenRetorno);
  const emailCliente = invitadoActivo ? emailNormalizado(datosInv.email) || undefined : emailClienteProp;
  // Payway reutiliza los logos de Mercado Pago para las marcas de su convenio.
  const tarjetasDelConvenioPayway = useMemo(() => tarjetasPayway(tarjetasMercadoPago), [tarjetasMercadoPago]);

  // Inicio de checkout: una vez por visita, cuando el carrito ya cargó con algo.
  const checkoutMedido = useRef(false);
  useEffect(() => {
    if (!ready || items.length === 0 || checkoutMedido.current) return;
    checkoutMedido.current = true;
    track({ tipo: "iniciar_checkout", items: items.map((i) => itemDe(i, i.qty)) });
  }, [ready, items]);

  // Card del paso Pago que eligió el comprador (`slug` o `slug:forma`; "" = la primera que aplique).
  const [opcionClave, setOpcionClave] = useState("");
  // Dos opciones: retiro en local o envío a domicilio. El "envío a coordinar" aparte se fusionó
  // con el domicilio: si el envío no es gratis, su costo se coordina después (src/lib/envio.ts).
  // Los valores iniciales salen de la elección de «Enviar a» (cookie ya validada en el server).
  const [inicial] = useState(() =>
    estadoInicialCheckout({
      eleccion: eleccionInicial,
      direcciones: direccionesGuardadas,
      envioOfrecido: configEnvio.domicilioActivo && admiteEnvio,
      locales: sucursales?.locales.map((l) => l.slug) ?? [],
      localInicial: sucursales?.localInicial ?? null,
      provinciaInicial: sucursales?.provinciaInicial ?? null,
    }),
  );
  const [opcionEntrega, setOpcionEntrega] = useState<OpcionEntregaCheckout>(inicial.opcionEntrega);
  const entrega: EntregaTipo = opcionEntrega === "retiro" ? "retiro" : "envio";
  const aDomicilio = opcionEntrega === "domicilio";
  const envioOfrecido = configEnvio.domicilioActivo && admiteEnvio;
  const [localRetiro, setLocalRetiro] = useState(inicial.localRetiro);
  // Provincia de "otra dirección": la de la zona vigente si la hay. Con una dirección guardada o el
  // domicilio fiscal, la provincia sale de ellos (ver `provinciaEntrega` más abajo).
  const [provinciaManual, setProvinciaManual] = useState(inicial.provinciaManual);
  // «Usar mi ubicación» con el envío por zona: el formulario arranca con la calle exacta ya verificada.
  const [precarga] = useState(() =>
    precargaDeUbicacion({ eleccion: eleccionInicial, envioPorZona, direccionesGuardadas: direccionesGuardadas.length }),
  );
  // Sin «Usar mi ubicación», la localidad elegida en «Enviar a»: además acota el autocompletado de la calle.
  const [ciudad, setCiudad] = useState(
    () => precarga?.ciudad ?? entregaInicialDeEleccion(eleccionInicial, direccionesGuardadas.length).ciudad,
  );
  const [direccion, setDireccion] = useState(precarga?.direccion ?? "");
  // Envío por zona: la sugerencia elegida del autocompletado (trae un token firmado) y si el comprador
  // eligió seguir con el envío a coordinar. La elección de coordinar vale sólo para el destino en que se hizo.
  const [ubicacionSel, setUbicacionSel] = useState<UbicacionElegida | null>(precarga?.ubicacion ?? null);
  const [coordinarPara, setCoordinarPara] = useState<string | null>(null);
  // Transportistas: opción elegida, sucursal donde retira, y piso y depto (van separados de la calle). El código
  // postal es el mismo dato que usa el invitado (`datosInv.cp`).
  const [envioOpcion, setEnvioOpcion] = useState("");
  const [envioSucursal, setEnvioSucursal] = useState("");
  const [piso, setPiso] = useState("");
  const [depto, setDepto] = useState("");
  // Envío a domicilio arranca con la predeterminada. `ciudad` y `direccion`
  // quedan para "otra dirección para esta compra", que no toca las guardadas.
  const [eleccionDireccion, setEleccionDireccion] = useState(inicial.eleccionDireccion);
  // Ciudad y dirección que viajan a la cotización y al pedido. Si el envío es gratis o a
  // coordinar lo decide `evaluarEnvio` (src/lib/envio.ts) con la provincia de la dirección.
  const {
    ciudad: ciudadElegida,
    direccion: direccionElegida,
    guardada,
  } = entregaElegida(direccionesGuardadas, eleccionDireccion, { ciudad, direccion });
  const [nombre, setNombre] = useState(nombreSugerido);
  const [telefono, setTelefono] = useState(telefonoSugerido);
  const [notas, setNotas] = useState("");

  // Facturación: el modal de datos que faltan y, si Alegra no respondió al
  // guardarlos (sólo cookie del CRM), lo cargado viaja con el pedido.
  const [modalFacturacion, setModalFacturacion] = useState(false);
  const [complementoFacturacion, setComplementoFacturacion] = useState<Complemento | null>(null);
  // Faltantes que devolvió un 409 del servidor (más frescos que los de la página).
  const [faltantes409, setFaltantes409] = useState<CampoFacturacion[] | null>(null);
  // Con la entrega elegida: al consumidor final que retira no se le exige el domicilio fiscal (la
  // misma regla que `POST /api/pedidos`).
  const facturacionVista = faltantes409
    ? { ...facturacion, completo: false, faltantes: faltantes409 }
    : facturacionParaEntrega(facturacion, entrega);
  const estadoFacturacion = estadoFacturacionCheckout({
    completo: facturacionVista.completo,
    fuente: facturacionVista.fuente,
    complemento: complementoFacturacion,
  });
  const facturacionCompleta = estadoFacturacion.puedeConfirmar;
  // Sin cuenta de Alegra, los datos de facturación son el primer paso del
  // checkout: siempre el mismo formulario, precargado si ya los tiene y vacío
  // si no. Al vinculado se los da Alegra: resumen en lectura (+ modal para los
  // que falten).
  const seccionFacturacion = !facturacion.vinculado && !invitadoActivo;
  const router = useRouter();

  // Volver de «Ingresar» al checkout puede mostrar la versión de invitado que el router tenía
  // guardada: si el server la armó como invitado pero ya hay sesión, se pide de nuevo.
  const { isSignedIn } = useAuth();
  // Mientras llega la versión con sesión no se muestra el formulario de invitado (con su «Ingresar»):
  // quien acaba de ingresar vería que «no lo tomó».
  const actualizandoSesion = invitadoActivo && isSignedIn === true;
  useEffect(() => {
    if (actualizandoSesion) router.refresh();
  }, [actualizandoSesion, router]);

  // Envío al domicilio fiscal: con el envío a domicilio activo, sin direcciones guardadas
  // y con el domicilio fiscal dentro de la zona, se ofrece por defecto y se
  // pregunta si va a otra dirección. El domicilio es el que se está cargando
  // (primera vez) o el de la facturación ya cargada.
  const [fiscalEnCurso, setFiscalEnCurso] = useState<DatosFacturacion | null>(null);
  const fiscalCalle = (
    seccionFacturacion ? fiscalEnCurso?.domicilioCalle : facturacion.datos.domicilioCalle
  )?.trim();
  const fiscalCiudad = (
    seccionFacturacion ? fiscalEnCurso?.domicilioCiudad : facturacion.datos.domicilioCiudad
  )?.trim();
  const fiscalProvincia = provinciaCanonica(
    seccionFacturacion ? fiscalEnCurso?.domicilioProvincia : facturacion.datos.domicilioProvincia,
  );
  const ofrecerFiscal =
    envioOfrecido &&
    direccionesGuardadas.length === 0 &&
    !!fiscalCalle &&
    !!fiscalCiudad &&
    !!fiscalProvincia;
  // Con una ubicación precargada la dirección de envío es esa, no el domicilio fiscal.
  const [aOtraDireccion, setAOtraDireccion] = useState(precarga !== null);
  const usarFiscal = aDomicilio && ofrecerFiscal && !aOtraDireccion;
  // «Otra dirección» todavía sin calle (la localidad puede venir precargada de «Enviar a»).
  const sinCalleEscrita = !guardada && !usarFiscal && !direccion.trim();
  const ciudadEntrega = usarFiscal && fiscalCiudad ? fiscalCiudad : ciudadElegida;
  const direccionEntrega = usarFiscal && fiscalCalle ? fiscalCalle : direccionElegida;
  // Provincia de entrega: la del domicilio fiscal o de la dirección guardada elegida; si no, la que
  // se carga en "otra dirección". Es un dato derivado de la dirección, no una regla que el cliente elija.
  const provinciaEntrega = usarFiscal
    ? (fiscalProvincia ?? "")
    : guardada
      ? (provinciaCanonica(guardada.provincia) ?? "")
      : (provinciaCanonica(provinciaManual) ?? "");

  const fiscalCp = (seccionFacturacion ? fiscalEnCurso?.domicilioCp : facturacion.datos.domicilioCp)?.trim() ?? "";
  const cpEntrega = (guardada && !usarFiscal ? guardada.cp : usarFiscal && fiscalCp ? fiscalCp : datosInv.cp) ?? "";

  // Mantiene la elección de «Enviar a» al día: sin esperar, sin avisar de errores y sin refrescar la
  // página (el encabezado se pone al día en la próxima navegación). Lo que cuenta para el pedido es
  // el estado de este formulario, no la cookie.
  const cuerpoSync = cuerpoDeSincronizacion({
    opcionEntrega,
    localRetiro,
    eleccionDireccion,
    direcciones: direccionesGuardadas,
    conSucursales: !!sucursales && sucursales.locales.length > 0,
    usarFiscal,
  });
  // El invitado no escribe la elección de «Enviar a» (es una cookie): nada se guarda en su navegador.
  const claveSync = cuerpoSync && !invitadoActivo ? JSON.stringify(cuerpoSync) : null;
  const ultimaSync = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    // La primera pasada es el estado inicial: ya es la elección vigente, no hay nada que escribir.
    if (ultimaSync.current === undefined) {
      ultimaSync.current = claveSync;
      return;
    }
    if (!claveSync || claveSync === ultimaSync.current) return;
    const t = setTimeout(() => {
      ultimaSync.current = claveSync;
      void sincronizarUbicacion(fetch, JSON.parse(claveSync));
    }, 400);
    return () => clearTimeout(t);
  }, [claveSync]);

  // Pasos del checkout: Sus datos (facturación o contacto) → Entrega (con el
  // domicilio fiscal si se está cargando) → Pago.
  const [pasoActual, setPasoActual] = useState<PasoCheckout>("datos");
  const [vinculando, setVinculando] = useState(false);
  const [errorPaso, setErrorPaso] = useState<string | null>(null);
  const refPasos = useRef<HTMLDivElement>(null);
  function irAPaso(p: PasoCheckout) {
    setErrorPaso(null);
    setPasoActual(p);
    refPasos.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  /**
   * El pedido ya existe en la base. Se guarda el total además del número porque
   * el brick necesita un monto para mostrar, y traer los pedidos completos por
   * cada render sería innecesario.
   */
  /** "Pedido recibido" por transferencia: el comprador ya informó el comprobante en esta pantalla. */
  const [comprobanteInformado, setComprobanteInformado] = useState(false);
  const [confirmado, setConfirmado] = useState<{
    numero: string;
    id: string;
    total: number;
    /** Cuotas sin interés congeladas en el pedido (1 = un pago). null = sin cuotas elegidas (flag apagado o anterior). */
    cuotas: number | null;
    /** El pedido se paga en línea: salta al cobro. */
    pagoEnLinea?: boolean;
    /** Procesador que cobra el pedido (id del registro de pagos); elige el componente de pago. */
    procesador?: string | null;
    /** Medio de pago del pedido (slug). */
    pagoMetodo?: string;
    /** Forma de pago congelada (precios por forma); null = el medio no tiene precios por forma. */
    formaCobro?: FormaPrecio | null;
    /** Forma de la card elegida en el paso Pago: el formulario abre directo en ella. Ausente = pedido retomado. */
    formaElegida?: FormaPrecio | null;
    /** Mercado Pago: public key de la cuenta que cobra el pedido y esa cuenta (los manda el servidor). */
    mpPublicKey?: string;
    mpCuenta?: string;
    /** Plazo y WhatsApp de la sucursal. */
    contacto?: ContactoPedidoVista | null;
    /** Cuenta congelada en el pedido (transferencia); null = sin cuenta aplicable. */
    cuentaPago?: CuentaPagoSnapshot | null;
    /** Pedido a confirmar por modalidad (venta sin stock): no se cobró nada, se confirma por contacto. */
    aConfirmar?: boolean;
  } | null>(null);
  const [pagado, setPagado] = useState(false);
  /** Pedido pendiente al que se le está cambiando el medio de pago: "Confirmar" lo actualiza en vez de crear otro. */
  const [pedidoACambiar, setPedidoACambiar] = useState<typeof confirmado>(null);
  /** El pedido salió de este formulario (entrega, medio y cuotas siguen cargados): "Cambiar medio de pago" cae en el paso Pago. */
  const [estadoCargado, setEstadoCargado] = useState(false);
  /** El carrito es el de este pedido y todavía no se envió ningún cobro: recién ahí se vacía. */
  const [carritoDelPedido, setCarritoDelPedido] = useState(false);
  /** El procesador todavía no confirmó el cobro: no se ofrece cancelar, sólo volver a la tienda. */
  const [pagoEnConfirmacion, setPagoEnConfirmacion] = useState(false);
  /** El formulario de pago tiene un cobro en vuelo (enviando o validación del banco): sin salidas laterales. */
  const [cobroEnCurso, setCobroEnCurso] = useState(false);
  const alAgotarConfirmacion = useCallback(() => setPagoEnConfirmacion(false), []);
  const [cancelando, setCancelando] = useState(false);
  const [errorCancelar, setErrorCancelar] = useState<string | null>(null);
  /**
   * Mientras se busca un pedido pendiente para retomar. Quien vuelve a pagar un
   * pedido anterior a este cambio (o desde otro dispositivo) puede llegar con el
   * carrito vacío: sin esta espera vería "carrito vacío" un instante antes de la
   * pantalla de pago.
   */
  const [buscandoPendiente, setBuscandoPendiente] = useState(buscaPendienteAlMontar);
  /** Pedido pendiente encontrado al montar, a decidir cuando cargue el carrito. */
  const [rescate, setRescate] = useState<PedidoRescatado | null>(null);
  /**
   * Pedido retomado sin pedirlo (el comprador volvió al checkout tras irse sin pagar): en vez de caer
   * en la pantalla de cobro del medio anterior, se vuelve al paso Pago para elegir de nuevo sobre el
   * MISMO pedido (`cambiarMedio`). Mientras tanto sigue el spinner. Ver `retomaEnPasoPago`.
   */
  const [cambiarAlRetomar, setCambiarAlRetomar] = useState(false);
  /** El pedido a reintentar ya no se puede cobrar: se explica y se ofrece volver a comprar. */
  const [errorReintento, setErrorReintento] = useState<string | null>(null);
  /**
   * Al montar, se chequea si hay un pedido pendiente reciente de este comprador
   * (ver `pedidoPendienteMasReciente` en pedidos.ts). Sin este atajo, quien
   * vuelve al checkout después de abandonar el pago crearía un pedido-fantasma
   * nuevo. Solo se dispara una vez; mientras carga, el checkout con productos
   * se ve normal y el carrito vacío espera (ver `buscandoPendiente`).
   */
  useEffect(() => {
    // El servidor contesta `{ pedido: null }` sin credenciales de Mercado Pago, y rescata el pedido
    // aunque el medio se haya desactivado en el CRM: el pedido ya existe.
    let cancelado = false;
    if (invitadoActivo) {
      // El invitado no tiene "pedido pendiente" que buscar: sólo retoma el de su retorno de pago, con el
      // token que trajo la URL (se guarda en memoria y se saca de la barra de direcciones).
      if (!pedidoReintento || !invitado?.tokenRetorno) return;
      fijarTokenInvitado(invitado.tokenRetorno);
      quitarTokenDeLaUrl();
    }
    const url = pedidoReintento
      ? `/api/pedidos/pendiente?pedido=${encodeURIComponent(pedidoReintento)}`
      : "/api/pedidos/pendiente";
    fetchConToken(url)
      .then(async (r) => {
        if (r.ok) return r.json();
        if (pedidoReintento && (r.status === 404 || r.status === 409)) {
          const j = (await r.json().catch(() => null)) as {
            error?: string;
            motivo?: string;
            pedido?: { id: string; numero: string; total: number };
          } | null;
          // Ya pagado (lo común al volver de Mercado Pago: el webhook llega antes que el comprador).
          if (j?.motivo === "pagado" && j.pedido) return { yaPagado: j.pedido };
          return { falla: j?.error ?? "Este pedido ya no se puede pagar." };
        }
        return null;
      })
      .then((data) => {
        if (cancelado) return;
        if (data?.yaPagado) {
          setConfirmado({ ...data.yaPagado, cuotas: null, pagoEnLinea: true, procesador: SLUG_MERCADOPAGO });
          setPagado(true);
          if (retornoMercadoPago || retornoNave) vaciarTrasPedido();
          setBuscandoPendiente(false);
        } else if (data?.falla) {
          setErrorReintento(data.falla);
          setBuscandoPendiente(false);
        } else if (data?.pedido) setRescate(pedidoReintento ? { ...data.pedido, explicito: true } : data.pedido);
        else setBuscandoPendiente(false);
      })
      .catch(() => {
        // Silencioso: fallar en la detección solo lleva al flujo normal, no
        // rompe nada.
        if (!cancelado) setBuscandoPendiente(false);
      });
    return () => {
      cancelado = true;
    };
    // `retornoMercadoPago` y `retornoNave` son fijos (vienen de la URL) y `vaciarTrasPedido` es estable: no la vuelven a disparar.
    // `invitado` también es fijo para esta carga de la página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidoReintento, retornoMercadoPago, vaciarTrasPedido]);

  /**
   * Con el carrito cargado se decide qué hacer con el pendiente. El carrito sigue
   * lleno hasta el cobro: si es el mismo (o está vacío), se retoma el pago; si
   * cambió, el pendiente ya no es esta compra y se cancela (libera la reserva)
   * para seguir con el checkout normal. Si no se puede cancelar (pago en curso),
   * se retoma.
   */
  const rescateDistinto =
    // El invitado no cancela pedidos (el servidor se lo niega): lo que encuentra siempre se retoma.
    !invitadoActivo &&
    rescate !== null &&
    // Un reintento explícito nunca cancela el pedido aunque el carrito sea otro.
    !rescate.explicito &&
    ready &&
    items.length > 0 &&
    Array.isArray(rescate.lineas) &&
    contenidoDistinto(items, rescate.lineas);
  function retomarRescate(pedido: PedidoRescatado) {
    setRescate(null);
    const aPasoPago = retomaEnPasoPago({
      explicito: Boolean(pedido.explicito),
      retornoMercadoPago,
      pagoEnCurso: Boolean(pedido.pagoEnCurso),
    });
    // Al paso Pago: el spinner sigue hasta que `cambiarMedio` precargue el pedido (sin un frame del cobro).
    setBuscandoPendiente(!aPasoPago);
    setCambiarAlRetomar(aPasoPago);
    setConfirmado({
      numero: pedido.numero,
      id: pedido.id,
      total: pedido.total,
      cuotas: typeof pedido.cuotas === "number" ? pedido.cuotas : null,
      pagoEnLinea: true,
      // El servidor manda el medio del pedido; sin él (respuesta anterior) era Mercado Pago.
      procesador: procesadorDeMedio(pedido.pagoMetodo ?? SLUG_MERCADOPAGO),
      pagoMetodo: pedido.pagoMetodo ?? SLUG_MERCADOPAGO,
      formaCobro: leerFormaCobro(pedido.formaCobro),
      ...(pedido.mpPublicKey ? { mpPublicKey: pedido.mpPublicKey } : {}),
      ...(pedido.mpCuenta ? { mpCuenta: pedido.mpCuenta } : {}),
    });
    setPagoEnConfirmacion(Boolean(pedido.pagoEnCurso) || (retornoMercadoPago && pedido.id === pedidoReintento));
    setCarritoDelPedido(false);
    setEstadoCargado(false);
  }
  // Mismo carrito (o vacío): se retoma en el render, sin un frame del formulario.
  if (rescate && ready && !rescateDistinto) retomarRescate(rescate);
  const rescateACancelar = rescateDistinto ? rescate : null;
  useEffect(() => {
    if (!rescateACancelar) return;
    let vigente = true;
    fetch(`/api/pedidos/${rescateACancelar.id}/cancelar`, { method: "POST" })
      .then((r) => {
        if (!vigente) return;
        // 409 = no se puede cancelar (pago en curso o informado): se retoma. Cancelado o ya
        // inexistente (404): sigue el checkout normal.
        if (r.status === 409) return retomarRescate(rescateACancelar);
        setRescate(null);
        setBuscandoPendiente(false);
      })
      .catch(() => {
        if (vigente) retomarRescate(rescateACancelar);
      });
    return () => {
      vigente = false;
    };
  }, [rescateACancelar]);

  /**
   * Clave del intento de compra. Se genera en el PRIMER confirmar y se reusa en
   * cada reintento, que es lo que la vuelve útil.
   *
   * El caso que resuelve no es el doble clic —eso ya lo tapa el botón
   * deshabilitado— sino el peor: el POST llega, el pedido se crea, y la
   * respuesta se pierde. Abajo eso se muestra como "no pudimos conectarnos", el
   * cliente reintenta, y sin esta clave quedan dos pedidos por una sola compra.
   *
   * En un `ref` y no en `useState` porque cambiarla no tiene que repintar nada.
   * Se genera acá y no en el render para no llamar a `crypto` durante el SSR.
   */
  const claveIntento = useRef<string | null>(null);

  /**
   * Al salir del checkout con un pedido ya creado, se vuelve al estado del
   * primer render: sin esto, `<Activity>` (Cache Components) mostraría la
   * confirmación vieja al volver. Un pedido de Mercado Pago sin pagar lo
   * rescata de nuevo el efecto de `/api/pedidos/pendiente`, que corre otra vez
   * al volver a mostrarse. Un formulario a medio llenar se conserva.
   */
  useAlOcultar(() => {
    setModalFacturacion(false);
    if (!confirmado) return;
    setConfirmado(null);
    setPedidoACambiar(null);
    setPagado(false);
    setPagoEnConfirmacion(false);
    setComprobanteInformado(false);
    setErrorCancelar(null);
    setErrorEnvio(null);
    setPasoActual("datos");
    setBuscandoPendiente(buscaPendienteAlMontar);
    claveIntento.current = null;
  });

  // El paso Pago ofrece los medios activos del CRM que aplican a la modalidad (`mediosPago` ya viene
  // sin Mercado Pago si faltan credenciales) y el pedido guarda el slug. Si ninguno aplica, el
  // pedido sale "a_coordinar": un asesor coordina el pago. Si el medio elegido deja de aplicar (pasó
  // de retiro a envío), se corrige DERIVÁNDOLO en el render, sin efecto: sin un frame con una opción
  // que el servidor rechazaría.
  const opcionesMedios = { esCuentaCorriente };
  // Venta sin stock: el flujo del pedido lo resuelve el servidor al cotizar (`cotizacion.flujo`, más
  // abajo). Se guarda el último visto para no parpadear entre cotizaciones; un 409
  // `pedido_a_confirmar` lo cambia antes de recotizar. A confirmar (sin cuenta corriente) no hay paso
  // Pago y el pedido sale "a_coordinar".
  const [flujoVisto, setFlujoVisto] = useState<FlujoPedido>("normal");
  // Al cambiarle el medio a un pedido que ya existe no aplica: su propia reserva puede hacer leer "a
  // pedido" una línea que no lo era, y eso no le cambia el flujo (ver `cotizarConMedio`).
  const flujoCheckout: FlujoPedido = pedidoACambiar ? "normal" : flujoVisto;
  const pasos = pasosCheckout({ flujo: flujoCheckout, esCuentaCorriente });
  const pasoFinal = pasos[pasos.length - 1];
  const sinPasoPago = !pasos.includes("pago");
  // El flujo cambió estando en un paso que ya no existe (Pago): se vuelve al último.
  if (!pasos.includes(pasoActual)) setPasoActual(pasoFinal);
  const mediosParaElegir = mediosParaModalidad(mediosPago, entrega, opcionesMedios);
  /** Formas de pago (crédito, débito, cuenta de Mercado Pago) que el admin habilitó para el medio del procesador. */
  const opcionesCobroDe = (procesador: string | null | undefined) =>
    mediosPago.find((m) => procesador && procesadorDeMedio(m.slug) === procesador)?.opcionesCobro;
  /**
   * El medio del pedido separa el crédito en 1 pago del crédito en cuotas (split, change `credito-un-pago`).
   * Un pedido congelado en `credito_1pago` lo implica (el servidor solo lo congela con split).
   */
  const creditoEnCuotasDe = (p: { pagoMetodo?: string; formaCobro?: FormaPrecio | null; formaElegida?: FormaPrecio | null }) => {
    if (p.formaCobro === "credito_1pago" || p.formaElegida === "credito_1pago") return true;
    const medio = mediosPago.find((m) => m.slug === (p.pagoMetodo ?? SLUG_MERCADOPAGO));
    return medio ? hayCreditoEnUnPago(medio) : false;
  };
  // Una card por forma de pagar (Mercado Pago se abre en cuenta, crédito y débito). Cuenta corriente: sin elección.
  const opcionesPago = esCuentaCorriente ? [] : opcionesDePago(mediosParaElegir);
  const opcionSel = opcionElegida(opcionesPago, opcionClave);
  const medioSel = medioElegido(mediosPago, entrega, opcionSel?.slug ?? "", opcionesMedios);
  const pagoParaEnviar: string = pagoAEnviar({ flujo: flujoCheckout, esCuentaCorriente, medioSlug: medioSel?.slug ?? null });
  const pagaEnLinea = esPagoEnLinea(pagoParaEnviar);
  // Cuotas sin interés: el medio de cobro en línea con condiciones las pide al servidor, que sólo
  // devuelve opciones con el flag `cuotas-cobro` prendido. Sin opciones no hay selector ni cuotas.
  const pideCuotas = Boolean(medioSel?.cobroOnline && (medioSel.condicionesCuotas?.length ?? 0) > 0);
  // Medio con precios distintos por forma de pago: el pedido nace en la primera forma que ofrece y el
  // total que se ve ya es el de su lista (después se cambia de pestaña o modalidad en el pago).
  // La forma es la de la card elegida.
  const formaDelMedio =
    medioSel && !esCuentaCorriente && formaInicialDelMedio(medioSel) ? (opcionSel?.forma ?? formaInicialDelMedio(medioSel)) : null;
  // El pedido congela la forma de la card elegida (aunque el medio no tenga precios por forma): el
  // formulario de pago abre directo en ella, también al retomar el pedido.
  const formaDelPedido = esCuentaCorriente ? null : (formaDelMedio ?? opcionSel?.forma ?? null);
  // Las cuotas se eligen dentro del formulario de pago (Mercado Pago y Payway), según la tarjeta
  // (`SelectorCuotas`). El pedido se crea en 1 pago y acá sólo queda la meta "Sume $X más…".

  // Transferencia: el servidor devuelve la cuenta que corresponde a la entrega, el local y el total.
  const conCuenta = pagoParaEnviar === SLUG_TRANSFERENCIA;
  // Los avisos del pedido por transferencia salen al irse de su pantalla (ver `useAvisarAlSalir`).
  const omitirAvisoAlSalir = useAvisarAlSalir(confirmado && !pagado && conCuenta ? confirmado.id : null);
  const localParaCuenta = sucursales && entrega === "retiro" && localRetiro ? localRetiro : undefined;

  // Envío por zona: a dónde va el envío, sin coordenadas (dirección guardada o token firmado).
  const entradaDestino = {
    guardadaId: !usarFiscal ? (guardada?.id ?? null) : null,
    ubicacion: !usarFiscal && !guardada ? ubicacionSel : null,
    calleActual: direccionEntrega,
    ciudad: ciudadEntrega,
    ...(conTransportistas ? { cp: cpEntrega } : {}),
  };
  // También con reglas de envío gratis por localidad (sin el flag): el servidor elige la regla por la ciudad.
  const destinoZona =
    (envioPorZona || conTransportistas || hayReglasPorLocalidad(configEnvio.gratisReglas)) && aDomicilio ? destinoParaCotizar(entradaDestino) : undefined;
  const claveDestino = JSON.stringify(destinoZona ?? {});
  const envioACoordinar = coordinarPara !== null && coordinarPara === claveDestino;

  // Una sucursal es de una provincia: al cambiar de destino se vuelve a elegir.
  const claveSucursal = `${provinciaEntrega}|${cpEntrega}`;
  const [sucursalPara, setSucursalPara] = useState("");
  const sucursalEnvio = sucursalPara === claveSucursal ? envioSucursal : "";

  const { cotizacion, estado, error, recotizar, ultimasCuotasOpciones, ultimasOpcionesEnvio } = useCotizacion({
    ...(destinoZona ? { destino: destinoZona } : {}),
    ...(conTransportistas && aDomicilio ? { envioOpcion, envioSucursal: sucursalEnvio } : {}),
    entregaTipo: entrega,
    ciudad: aDomicilio ? ciudadEntrega : undefined,
    // La provincia de entrega define si el envío es gratis y, con el flag de sucursales, la zona:
    // cambiarla (o la modalidad) recotiza.
    provincia: aDomicilio && provinciaEntrega ? provinciaEntrega : undefined,
    // Con Transferencia también pide la cuenta; cambiar el local de retiro la recalcula.
    conCuenta,
    // El local de retiro viaja siempre (el mismo que el pedido): decide qué líneas van a pedido.
    sucursalRetiro: localParaCuenta,
    // El precio depende del medio (lista de precios enlazada): cambiar a un medio con otra lista
    // recotiza; entre medios sin lista o con la misma lista no se pide nada.
    ...(() => {
      // Cuenta corriente: ni lista ni cuotas por medio (el servidor tampoco las aplica).
      const base = pagoParaCotizar(mediosPago, entrega, esCuentaCorriente ? null : medioSel);
      // Con precios por forma, la clave de refetch incluye la forma y viaja el slug del propio medio.
      if (formaDelMedio && medioSel) return { listaKey: `${medioSel.slug}:${formaDelMedio}`, pagoMetodo: medioSel.slug, forma: formaDelMedio };
      // Con cuotas la cotización depende también de la cantidad: el slug viaja siempre y la clave de
      // refetch incluye la lista (o el medio, si no tiene lista de pago único).
      return pideCuotas && medioSel ? { listaKey: base.listaKey || medioSel.slug, pagoMetodo: medioSel.slug } : base;
    })(),
    cuotas: 1,
    conCuotas: pideCuotas,
    // El total de cada card del paso Pago.
    conTotalesOpciones: opcionesPago.length > 1,
    // Cupón: el del carrito; en el cambio de medio rige el congelado del pedido (`pedidoId:`).
    ...(pedidoACambiar ? { pedidoId: pedidoACambiar.id } : { cupon }),
    // Invitado: con su email el cupón se valida con las reglas por persona antes de confirmar.
    ...(invitadoActivo && emailParaCupon(datosInv) ? { invitadoEmail: emailParaCupon(datosInv) } : {}),
    // Una vez confirmado el carrito queda vacío: no tiene sentido recotizar.
    activo: !confirmado,
  });

  const flujoCotizado = cotizacion?.flujo;
  if (flujoCotizado && flujoCotizado !== flujoVisto) setFlujoVisto(flujoCotizado);

  const opcionesCuotas = pideCuotas ? (cotizacion?.cuotasOpciones ?? ultimasCuotasOpciones ?? []) : [];
  // Totales de las cards: no dependen de la card elegida, así que se conservan mientras se recotiza.
  const [totalesOpciones, setTotalesOpciones] = useState<Record<string, number | null>>({});
  const totalesRecibidos = cotizacion?.totalesOpciones;
  if (totalesRecibidos && totalesRecibidos !== totalesOpciones) setTotalesOpciones(totalesRecibidos);
  // Lo que ahorra la card elegida (transferencia): se repite bajo el total del resumen.
  // Franja de ahorro: sólo en las cards cuyo medio tiene una etiqueta con {ahorro} (la carga el admin).
  // Transferencia la muestra siempre (con el texto de siempre, salvo que el admin cargue el suyo).
  const ahorroDe = (o: OpcionPago) => {
    const medio = mediosParaElegir.find((m) => m.slug === o.slug);
    const texto = medio ? textoBannerDelMedio(medio, SLUG_TRANSFERENCIA) : null;
    const a = texto ? ahorroFrente(totalesOpciones, opcionesPago, o.clave) : null;
    if (!texto || !a) return null;
    const frente = tituloEnFrase(a.frente, mediosParaElegir.find((m) => m.slug === a.frente.slug)?.nombre ?? "");
    return { monto: a.monto, texto: textoDeAhorro(texto, fmtPrecio(a.monto), frente) };
  };
  const ahorroSel = opcionSel ? ahorroDe(opcionSel) : null;

  /** Lo elegido en el formulario de pago (para el resumen); null fuera de él. */
  const [eleccionCuotas, setEleccionCuotas] = useState<EleccionCuotas | null>(null);
  /** El formulario pasó el pedido a otras cuotas antes de cobrar: total y cuotas nuevos. */
  const alActualizarPedido = useCallback((p: { cuotas: number | null; total: number; formaCobro?: FormaPrecio | null }) => {
    setConfirmado((c) => (c ? { ...c, cuotas: p.cuotas, total: p.total, ...(p.formaCobro !== undefined ? { formaCobro: p.formaCobro } : {}) } : c));
  }, []);

  // Flag `disponibilidad-sucursal`: de la disponibilidad por modalidad que devolvió la cotización,
  // sólo lo de la modalidad elegida (el envío, o el local de retiro seleccionado).
  const disponibilidadElegida = (id: string): DisponibilidadVista | null => {
    const d = cotizacion?.disponibilidad?.productos[id];
    if (!d) return null;
    if (entrega === "envio") return { ...d, retiro: null };
    const local = d.retiro?.[localRetiro];
    return local ? { ...d, envio: null, retiro: { [localRetiro]: local } } : null;
  };

  // Un solo mensaje de entrega para todo el pedido (el producto más lento) debajo de los productos;
  // por producto sólo queda el aviso de los que no se pueden entregar en la modalidad elegida.
  const entregaPedido = resumenEntregaPedido(
    (cotizacion?.lineas ?? []).flatMap((l) => {
      const disp = l.problema ? null : disponibilidadElegida(l.id);
      return disp ? [{ id: l.id, disp }] : [];
    }),
    cotizacion?.disponibilidad?.locales ?? [],
    { conEnvio: configEnvio.domicilioActivo },
  );

  const envioDisponible = cotizacion?.envio.disponible ?? false;
  const contactoCompleto =
    nombre.trim() !== "" && hayTelefonoParaPedido(telefono, facturacion.telefonoAlegra);
  const opcionEnvio = aDomicilio ? cotizacion?.envio.opciones?.find((o) => o.id === cotizacion.envio.opcionId) : undefined;
  const aSucursalEnvio = opcionEnvio?.entrega === "sucursal";
  // Retira en una sucursal del transportista: la calle no hace falta (el invitado la necesita para facturar).
  const entregaCompleta =
    !aDomicilio ||
    (ciudadEntrega.trim() !== "" &&
      (direccionEntrega.trim() !== "" || (aSucursalEnvio && !invitadoActivo)) &&
      provinciaEntrega !== "");
  const faltaSucursalEnvio = aSucursalEnvio && !sucursalEnvio;
  const datosCompletos = contactoCompleto && entregaCompleta;

  /** Lo que el servidor necesita saber de la entrega para facturar al invitado. */
  const entregaInvitado = {
    tipo: entrega,
    calle: aDomicilio ? direccionEntrega : undefined,
    ciudad: aDomicilio ? ciudadEntrega : undefined,
    provincia: aDomicilio ? (provinciaEntrega || null) : null,
  } as const;
  const camposDomicilio = ["domicilioCalle", "domicilioCiudad", "domicilioProvincia", "domicilioCp"];
  function cambiarDatosInvitado(parcial: Partial<DatosInvitado>) {
    setDatosInv((d) => ({ ...d, ...parcial }));
    // Nombre y teléfono son los del pedido: el resto del checkout los lee de estos estados.
    if (parcial.nombre !== undefined) setNombre(parcial.nombre);
    if (parcial.telefono !== undefined) setTelefono(parcial.telefono);
    setErroresInv({});
  }
  /** Paso «Sus datos» del invitado: contacto y documento (el domicilio se pide en la entrega). */
  function continuarDesdeInvitado() {
    const errores = validarContactoInvitado(datosInv, r);
    const fact = erroresFacturacionInvitado(datosInv, entregaInvitado, r);
    if (fact && !camposDomicilio.includes(fact.campo)) errores[fact.campo] = fact.error;
    setErroresInv(errores);
    if (Object.keys(errores).length > 0) {
      setErrorPaso(r("Revise los datos marcados para continuar.", "Revisá los datos marcados para continuar."));
      return;
    }
    irAPaso("entrega");
  }
  const invitadoListo = !invitadoActivo || invitadoCompleto(datosInv, entregaInvitado);

  function continuarDesdeContacto() {
    if (!contactoCompleto) {
      setErrorPaso(r("Ingrese su nombre y un teléfono para continuar.", "Ingresá tu nombre y un teléfono para continuar."));
      return;
    }
    irAPaso("entrega");
  }

  function validarEntrega(): boolean {
    if (invitadoActivo) {
      const fact = erroresFacturacionInvitado(datosInv, entregaInvitado, r);
      if (fact) {
        setErroresInv({ [fact.campo]: fact.error });
        setErrorPaso(fact.error);
        return false;
      }
    }
    if (!entregaCompleta) {
      setErrorPaso(
        r("Indique la provincia, la ciudad y la dirección de entrega.", "Indicá la provincia, la ciudad y la dirección de entrega."),
      );
      return false;
    }
    if (aDomicilio && cotizacion && !envioDisponible) {
      setErrorPaso(
        r(
          "El envío a domicilio no está disponible. Elija retiro en el local.",
          "El envío a domicilio no está disponible. Elegí retiro en el local.",
        ),
      );
      return false;
    }
    // Los transportistas cotizan por código postal. El de una dirección guardada se corrige en Mi cuenta.
    if (conTransportistas && aDomicilio && !guardada && !cp4(cpEntrega)) {
      setErrorPaso(
        r("Ingrese el código postal de entrega (por ejemplo: 7600).", "Ingresá el código postal de entrega (por ejemplo: 7600)."),
      );
      return false;
    }
    if (faltaSucursalEnvio) {
      setErrorPaso(r("Elija la sucursal donde va a retirar el envío.", "Elegí la sucursal donde vas a retirar el envío."));
      return false;
    }
    if (sinUbicarPendiente) {
      setErrorPaso(TEXTOS_ENVIO_ZONA.sinUbicar);
      return false;
    }
    setErrorPaso(null);
    return true;
  }

  function continuarDesdeEntrega() {
    if (validarEntrega()) irAPaso("pago");
  }

  // Envío por zona: la localidad la atiende un método pero falta una dirección ubicada, y todavía no se eligió
  // seguir con el envío a coordinar.
  const sinUbicarPendiente = envioPorZona && aDomicilio && cotizacion?.envio.sinUbicar === true && !envioACoordinar;

  const invitadoPendiente = invitadoActivo && pedidoACambiar === null && (!invitadoListo || turnstileToken === null);
  const puedeConfirmar =
    estado === "ok" &&
    !!cotizacion &&
    !cotizacion.hayProblemas &&
    cotizacion.lineas.length > 0 &&
    // Al cambiarle el medio a un pedido que ya existe, el servidor usa sus datos y su entrega: sólo
    // cuentan el medio y las cuotas (ver `lib/cambiar-medio-pago.ts`).
    (pedidoACambiar !== null || (datosCompletos && facturacionCompleta && (!aDomicilio || envioDisponible))) &&
    // Envío por zona: con la dirección sin ubicar hay que elegir una de la lista o seguir a coordinar.
    (pedidoACambiar !== null || (!sinUbicarPendiente && !faltaSucursalEnvio)) &&
    // Invitado: datos válidos y, sin la verificación (Turnstile), no se confirma (falla cerrada).
    !invitadoPendiente &&
    pasoActual === pasoFinal &&
    !enviando;

  /** El pedido ya existe: se le cambia el medio (y cuotas) y sigue el flujo normal con ese mismo número. */
  async function confirmarCambioDeMedio(previo: NonNullable<typeof confirmado>, totalVisto: number) {
    try {
      const res = await fetchConToken(`/api/pedidos/${previo.id}/medio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pagoMetodo: pagoParaEnviar,
          cuotas: pideCuotas && opcionesCuotas.length > 0 ? 1 : undefined,
          ...(formaDelPedido ? { forma: formaDelPedido } : {}),
          totalVisto,
        }),
      });
      if (res.status === 401) {
        setErrorEnvio(invitadoActivo ? TEXTOS_INVITADO.tokenVencido : TEXTO_SESION_VENCIDA);
        recotizar();
        return;
      }
      const json = await res.json().catch(() => null);
      if (res.ok && json) {
        const enLinea = esPagoEnLinea(pagoParaEnviar);
        setPedidoACambiar(null);
        setCarritoDelPedido(enLinea);
        setEstadoCargado(true);
        setConfirmado({
          numero: json.numero,
          id: json.id,
          total: json.total ?? json.cotizacion?.total ?? cotizacion?.total ?? 0,
          cuotas: typeof json.cuotas === "number" ? json.cuotas : null,
          pagoEnLinea: enLinea,
          procesador: procesadorDeMedio(pagoParaEnviar),
          pagoMetodo: pagoParaEnviar,
          formaCobro: leerFormaCobro(json.formaCobro),
          formaElegida: opcionSel?.forma ?? null,
          ...(typeof json.mpPublicKey === "string" ? { mpPublicKey: json.mpPublicKey } : {}),
          ...(typeof json.mpCuenta === "string" ? { mpCuenta: json.mpCuenta } : {}),
          contacto: json.contacto ?? null,
          cuentaPago: json.cuentaPago ?? null,
        });
        // Sin cobro en línea es una compra (el servidor ya vació su carrito): se limpia el local.
        if (!enLinea) vaciarTrasPedido();
        return;
      }
      const motivo = json?.motivo as string | undefined;
      if (res.status === 404 || motivo === "pagado" || motivo === "pago_en_curso" || motivo === "pago_informado" || motivo === "no_cambia") {
        // Ya no se puede cambiar: se vuelve a la pantalla del pedido con el motivo.
        setPedidoACambiar(null);
        setConfirmado(previo);
        setErrorCancelar(json?.error ?? "No se pudo cambiar el medio de pago.");
        return;
      }
      if (res.status === 409 || res.status === 422) {
        setErrorEnvio(json?.error ?? r("El pedido cambió. Revíselo.", "El pedido cambió. Revisalo."));
        recotizar();
        return;
      }
      setErrorEnvio(json?.error ?? "No pudimos cambiar el medio de pago.");
    } catch {
      setErrorEnvio(r("No pudimos conectarnos. Revise su conexión e inténtelo de nuevo.", "No pudimos conectarnos. Revisá tu conexión y probá de nuevo."));
    } finally {
      setEnviando(false);
    }
  }

  /**
   * Nombre y teléfono recién guardados en la facturación: un pedido a confirmar se confirma en el
   * mismo clic del guardado, antes de que se vea el estado nuevo. Lo consume `confirmar`.
   */
  const contactoRecienGuardado = useRef<{ nombre: string; telefono: string } | null>(null);

  async function confirmar() {
    // Sin cotización no hay `totalVisto`: no se crea ni se recotiza un pedido a ciegas (el botón ya lo
    // exige con `puedeConfirmar`; esto lo garantiza para cualquier otro camino).
    if (!cotizacion) return;
    const contacto = contactoRecienGuardado.current ?? { nombre, telefono };
    contactoRecienGuardado.current = null;
    setEnviando(true);
    setErrorEnvio(null);

    // `randomUUID` pide contexto seguro (https o localhost). Si no está, se
    // manda sin clave: se pierde la protección contra el duplicado, pero la
    // compra sigue andando. Romper el checkout sería peor que el problema.
    if (!claveIntento.current) {
      claveIntento.current =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : null;
    }

    if (pedidoACambiar) {
      await confirmarCambioDeMedio(pedidoACambiar, cotizacion.total);
      return;
    }

    try {
      const res = await fetchConToken("/api/pedidos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: claveIntento.current ?? undefined,
          totalVisto: cotizacion.total,
          // El servidor lo vuelve a validar y aplicar; `totalVisto` ya lo incluye.
          cupon: cupon || undefined,
          items: items.map((i) => ({ id: i.id, qty: i.qty })),
          contactoNombre: contacto.nombre,
          contactoTelefono: contacto.telefono,
          entregaTipo: entrega,
          entregaCiudad: aDomicilio ? ciudadEntrega : undefined,
          entregaDireccion: aDomicilio ? direccionEntrega : undefined,
          pagoMetodo: pagoParaEnviar,
          // Sólo si el servidor ofreció cuotas: la cantidad elegida (1 = un pago). El monto no viaja.
          // Con "a_coordinar" (pedido a confirmar) el servidor no usa ni cuotas ni forma.
          cuotas: pideCuotas && opcionesCuotas.length > 0 ? 1 : undefined,
          ...(formaDelPedido ? { forma: formaDelPedido } : {}),
          // Armado a confirmar (sin paso Pago): si con el checkout abierto dejó de serlo, el servidor
          // responde 409 `pedido_ya_no_a_confirmar` (en vez del 400 de siempre) y se vuelve a Pago.
          ...(flujoCheckout === "a_confirmar" ? { flujoVisto: "a_confirmar" } : {}),
          notas,
          complementoFacturacion: complementoFacturacion ?? undefined,
          // Sólo con el flag `sucursales` (props presentes): local de retiro y provincia de entrega.
          sucursalRetiro: sucursales && entrega === "retiro" && localRetiro ? localRetiro : undefined,
          entregaProvincia: aDomicilio && provinciaEntrega ? provinciaEntrega : undefined,
          // Envío por zona: sólo con el flag (si no, el cuerpo es el de siempre).
          ...((envioPorZona || conTransportistas) && aDomicilio
            ? camposPedidoEnvioZona({
                entrada: entradaDestino,
                envioACoordinar,
                costoEnvioVisto: cotizacion?.costoEnvio,
                // La que rige en la cotización: es la que se vio y se cobra.
                envioOpcion: cotizacion?.envio.opcionId,
                envioSucursal: sucursalEnvio,
                ...(conTransportistas ? { piso, depto } : {}),
              })
            : {}),
          // Sólo el invitado: correo (dos veces), facturación en línea, desafío, tiempo y campo señuelo.
          ...(invitadoActivo
            ? camposDeInvitadoParaPedido(datosInv, entregaInvitado, {
                turnstile: turnstileToken ?? "",
                iniciado: iniciadoEn.current,
                trampa,
              })
            : {}),
        }),
      });

      if (res.status === 401 && !invitadoActivo) {
        // Sesión vencida: se recotiza para que el resumen muestre el enlace de ingreso.
        setErrorEnvio(TEXTO_SESION_VENCIDA);
        recotizar();
        return;
      }

      const json = await res.json();
      // El desafío sirve una sola vez: se pida lo que se pida, para reintentar hace falta otro.
      if (invitadoActivo) setReinicioTurnstile((n) => n + 1);
      if (invitadoActivo && res.status === 400 && Array.isArray(json?.campos)) {
        setErrorEnvio(json.error ?? r("Revise sus datos de facturación.", "Revisá tus datos de facturación."));
        irAPaso("entrega");
        return;
      }

      if (res.status === 409 && json?.motivo === "facturacion_incompleta") {
        // Faltan datos de facturación (p. ej. cambiaron en Alegra): se abre el
        // modal con lo que falta, sin recotizar.
        setErrorEnvio(
          json.error ?? r("Cargue sus datos de facturación para continuar.", "Cargá tus datos de facturación para continuar."),
        );
        setComplementoFacturacion(null);
        const faltantes: CampoFacturacion[] = Array.isArray(json.faltantes) ? json.faltantes : facturacion.faltantes;
        setFaltantes409(faltantes);
        if (facturacion.vinculado) setModalFacturacion(true);
        // Si sólo falta el domicilio fiscal (p. ej. eligió envío), al paso donde se carga.
        else irAPaso(soloFaltaDomicilio(faltantes) ? "entrega" : "datos");
        return;
      }
      if (res.status === 422 && json?.motivo === "sucursal_envio") {
        setErrorEnvio(json.error);
        irAPaso("entrega");
        return;
      }
      if (res.status === 409 && (json?.motivo === "direccion_sin_ubicar" || json?.motivo === "envio_cambio")) {
        // La dirección no se pudo ubicar, o el costo del envío cambió según la dirección o el origen: nada se
        // creó. Se recotiza para ver el costo nuevo y confirmarlo (o elegir una dirección de la lista).
        setErrorEnvio(json.error ?? TEXTOS_ENVIO_ZONA.precioCambio);
        irAPaso("entrega");
        recotizar();
        return;
      }
      if (res.status === 409 && json?.motivo === "cupon") {
        // El código se usó o se agotó entre la cotización y el pedido: nada se creó. Se recotiza (el
        // campo del cupón muestra el motivo) para que confirme el total nuevo.
        setErrorEnvio(
          json.error ??
            r(
              "No pudimos aplicar su cupón. Revise el total antes de confirmar.",
              "No pudimos aplicar tu cupón. Revisá el total antes de confirmar.",
            ),
        );
        recotizar();
        return;
      }
      if (res.status === 409 && json?.motivo === "facturacion_no_disponible") {
        setErrorEnvio(json.error);
        return;
      }
      if (res.status === 409 && json?.motivo === "pedido_a_confirmar") {
        // Con el checkout abierto el pedido pasó a confirmarse por contacto (venta sin stock): cambia
        // el flujo y se vuelve a Entrega. La cotización del 409 está a la lista del medio rechazado:
        // el total se vuelve a pedir a /api/carrito/cotizar (lista a confirmar) y ése es el
        // `totalVisto` del reintento. Nunca se usa el total del 409.
        setFlujoVisto("a_confirmar");
        setErrorEnvio(
          json.error ??
            r(
              "Su pedido incluye productos que se confirman por contacto. Revise el pedido para continuar.",
              "Tu pedido incluye productos que se confirman por contacto. Revisalo para continuar.",
            ),
        );
        recotizar();
        irAPaso("entrega");
        return;
      }
      if (res.status === 409 && json?.motivo === "pedido_ya_no_a_confirmar") {
        // Al revés: se armó a confirmar (sin Pago) y con el checkout abierto dejó de serlo (entró stock o
        // la modalidad pasó a en línea). Vuelve el flujo normal y el paso Pago; el total se vuelve a
        // pedir a /api/carrito/cotizar con el medio que se elija. Nunca se usa la cotización del 409.
        setFlujoVisto("normal");
        setErrorEnvio(
          json.error ??
            r(
              "Su pedido ya no se confirma por contacto: elija un medio de pago.",
              "Tu pedido ya no se confirma por contacto: elegí un medio de pago.",
            ),
        );
        recotizar();
        irAPaso("pago");
        return;
      }
      if (res.status === 409) {
        // El servidor recotizó y algo cambió. Se refresca la vista para que el
        // cliente vea QUÉ cambió en vez de un error suelto.
        setErrorEnvio(json?.error ?? r("El pedido cambió. Revíselo.", "El pedido cambió. Revisalo."));
        recotizar();
        return;
      }
      if (!res.ok) {
        setErrorEnvio(json?.error ?? "No pudimos registrar el pedido.");
        return;
      }
      if (invitadoActivo) {
        // Sin token no hay forma de seguir el pedido (el servidor lo niega a los bots): no se avanza.
        if (typeof json?.invitadoToken !== "string") {
          setErrorEnvio(ERRORES_INVITADO.verificacion);
          return;
        }
        fijarTokenInvitado(json.invitadoToken);
      }

      // El pedido ya existe. Sin pago en línea es una compra: el carrito se
      // vacía (con sesión de Clerk el servidor ya vació el suyo en la misma
      // transacción, `crearPedido`; acá sólo se limpia el local). Con pago en
      // línea el carrito sigue lleno hasta que el cobro se envía al procesador
      // (`alQuedarPendiente` / `onPagado` acá y `registrarCobroTx` en el servidor): quien vuelve sin pagar lo encuentra
      // igual. Volviendo al checkout el `useEffect` de arriba retoma el pedido,
      // sin duplicarlo, o lo cancela si el carrito cambió.
      const total = json.cotizacion?.total ?? cotizacion?.total ?? 0;
      setCarritoDelPedido(esPagoEnLinea(pagoParaEnviar));
      setEstadoCargado(true);
      setConfirmado({
        numero: json.numero,
        id: json.id,
        total,
        cuotas: typeof json.cuotas === "number" ? json.cuotas : null,
        pagoEnLinea: esPagoEnLinea(pagoParaEnviar),
        procesador: procesadorDeMedio(pagoParaEnviar),
        pagoMetodo: pagoParaEnviar,
        formaCobro: leerFormaCobro(json.formaCobro),
        formaElegida: opcionSel?.forma ?? null,
        ...(typeof json.mpPublicKey === "string" ? { mpPublicKey: json.mpPublicKey } : {}),
        ...(typeof json.mpCuenta === "string" ? { mpCuenta: json.mpCuenta } : {}),
        contacto: json.contacto ?? null,
        cuentaPago: json.cuentaPago ?? null,
        // A confirmar por modalidad con la misma regla que el mail y Mi cuenta: salió "a_coordinar" con
        // una línea a pedido a confirmar (también cuenta corriente sin su medio activo). Con su medio,
        // cuenta corriente sigue con su texto.
        aConfirmar: pedidoAConfirmarPorModalidad(pagoParaEnviar, json.cotizacion?.lineas ?? []),
      });
      // Conversión: al crear el pedido, también con Mercado Pago todavía impago. La del invitado se
      // mide en el servidor al registrar el cobro (sin datos personales ni el token en la URL).
      if (!invitadoActivo) {
        track({
          tipo: "pedido_confirmado",
          pedidoId: String(json.id),
          numero: json.numero,
          total,
          items: items.map((i) => itemDe(i, i.qty)),
          // El nombre de la promoción, nunca el código (un código único es casi un dato personal).
          ...(json.cotizacion?.cupon?.nombre ? { cupon: String(json.cotizacion.cupon.nombre) } : {}),
        });
      }
      if (!esPagoEnLinea(pagoParaEnviar)) vaciarTrasPedido();
    } catch {
      setErrorEnvio(r("No pudimos conectarnos. Revise su conexión e inténtelo de nuevo.", "No pudimos conectarnos. Revisá tu conexión y probá de nuevo."));
    } finally {
      setEnviando(false);
    }
  }

  // ------------------------------------------------------- pedido creado, a pagar
  //
  // El pedido YA existe cuando se llega acá (recién creado o rescatado por el
  // useEffect que busca pendientes) y el carrito sigue lleno hasta el cobro:
  // esta pantalla no depende de `items`. Si el cobro falla o el comprador se va, el
  // pendiente se reutiliza en vez de crear uno nuevo.
  async function cancelarYVolver() {
    if (!confirmado) return;
    setCancelando(true);
    setErrorCancelar(null);
    try {
      const res = await fetch(`/api/pedidos/${confirmado.id}/cancelar`, {
        method: "POST",
      });
      // 404: el pedido ya no está pendiente (lo canceló otra pestaña o ya se
      // cobró). No hay nada que cancelar: se vuelve al carrito sin error.
      if (res.ok || res.status === 404) {
        // El carrito sigue lleno hasta el cobro. Vacío (pedido creado antes de este
        // cambio, o retomado desde otro dispositivo): vuelven las líneas del pedido.
        const json = (await res.json().catch(() => null)) as { items?: CartItem[] } | null;
        const lineas = Array.isArray(json?.items) ? json.items : [];
        if (items.length === 0 && lineas.length > 0) addItems(lineas.map(({ qty, ...item }) => ({ item, qty })));
        setConfirmado(null);
        // La `claveIntento` era del pedido cancelado: sin resetearla, el
        // próximo confirmar reutilizaría la clave y traería el pedido viejo.
        claveIntento.current = null;
        router.push("/carrito");
        return;
      }
      // Un 409 dice por qué no se puede (pago en curso, ya pagado): se muestra.
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      setErrorCancelar(
        res.status === 409 && json?.error
          ? json.error
          : r(
              "No se pudo cancelar el pedido. Inténtelo de nuevo en un momento.",
              "No se pudo cancelar el pedido. Probá de nuevo en un momento.",
            ),
      );
    } catch {
      setErrorCancelar(r("No pudimos conectarnos. Revise su conexión e inténtelo de nuevo.", "No pudimos conectarnos. Revisá tu conexión y probá de nuevo."));
    } finally {
      setCancelando(false);
    }
  }

  /**
   * "Cambiar medio de pago": se vuelve SIEMPRE al paso Pago y el pedido pendiente queda anotado en
   * `pedidoACambiar`. Nada se cancela ni se crea: al confirmar, `POST /api/pedidos/:id/medio` le cambia
   * el medio al MISMO pedido (mismo número). Con un pedido retomado (sin el formulario cargado) se traen
   * su entrega y su contacto para precargarlo, y con el carrito vacío (el cobro ya lo había vaciado),
   * sus líneas para poder cotizar. Ver `lib/cambiar-medio-pago.ts`.
   */
  function precargarDelPedido(entrega: EntregaDelPedido, contacto?: { nombre?: string; telefono?: string }) {
    const p = precargaDeEntrega(
      entrega,
      direccionesGuardadas.map((d) => ({ id: d.id, ...entregaDesdeGuardada(d) })),
      sucursales?.locales.map((l) => l.slug) ?? [],
    );
    setOpcionEntrega(p.opcion);
    if (p.local) setLocalRetiro(p.local);
    if (p.opcion === "domicilio") {
      setAOtraDireccion(true);
      setEleccionDireccion(p.direccionGuardada ?? OTRA_DIRECCION);
      if (!p.direccionGuardada) {
        setCiudad(p.tipeada.ciudad);
        setDireccion(p.tipeada.direccion);
      }
    }
    if (contacto?.nombre && !nombre.trim()) setNombre(contacto.nombre);
    if (contacto?.telefono && !telefono.trim()) setTelefono(contacto.telefono);
  }

  async function cambiarMedio() {
    if (!confirmado) return;
    setCancelando(true);
    setErrorCancelar(null);
    try {
      if (items.length === 0 || !estadoCargado) {
        const res = await fetchConToken(`/api/pedidos/${confirmado.id}/medio`);
        if (!res.ok) {
          const json = (await res.json().catch(() => null)) as { error?: string } | null;
          setErrorCancelar(
          json?.error ??
            r(
              "No se pudo cambiar el medio de pago. Inténtelo de nuevo en un momento.",
              "No se pudo cambiar el medio de pago. Probá de nuevo en un momento.",
            ),
        );
          return;
        }
        const json = (await res.json().catch(() => null)) as {
          items?: CartItem[];
          entrega?: EntregaDelPedido;
          contacto?: { nombre?: string; telefono?: string };
        } | null;
        const lineas = Array.isArray(json?.items) ? json.items : [];
        if (items.length === 0 && lineas.length > 0) addItems(lineas.map(({ qty, ...item }) => ({ item, qty })));
        if (!estadoCargado && json?.entrega) precargarDelPedido(json.entrega, json.contacto);
      }
      setPedidoACambiar(confirmado);
      setConfirmado(null);
      setPagado(false);
      setPagoEnConfirmacion(false);
      setCarritoDelPedido(false);
      setErrorEnvio(null);
      irAPaso("pago");
    } catch {
      setErrorCancelar(r("No pudimos conectarnos. Revise su conexión e inténtelo de nuevo.", "No pudimos conectarnos. Revisá tu conexión y probá de nuevo."));
    } finally {
      setCancelando(false);
    }
  }

  /**
   * Rescate implícito: con el pedido ya cargado se dispara `cambiarMedio` (precarga entrega y contacto y
   * cae en el paso Pago). Si no se puede cambiar (409: cobro en vuelo), queda la pantalla de cobro con
   * el error, como al tocar el botón. La función del render se lee por ref para no re-disparar el efecto.
   */
  const cambiarMedioRef = useRef(cambiarMedio);
  useEffect(() => {
    cambiarMedioRef.current = cambiarMedio;
  });
  useEffect(() => {
    if (!cambiarAlRetomar || !confirmado) return;
    void cambiarMedioRef.current().finally(() => {
      setCambiarAlRetomar(false);
      setBuscandoPendiente(false);
    });
  }, [cambiarAlRetomar, confirmado]);

  /** Cobro aprobado: el servidor ya vació su carrito (`registrarCobroTx`); acá se limpia el local. */
  function alPagar() {
    setPagado(true);
    vaciarTrasPedido();
  }

  /**
   * El cobro ya está en manos del procesador y todavía no responde: la compra está hecha, así que el
   * carrito se vacía (el servidor ya vació el suyo al registrar el intento). Si se rechaza, el reintento
   * es sobre este mismo pedido y "Volver al carrito" devuelve sus líneas.
   */
  function alQuedarPendiente() {
    setPagoEnConfirmacion(true);
    // Sólo con el carrito de ESTE pedido y en su primer cobro: tras un rechazo o con un pedido retomado
    // el comprador pudo armar otro carrito, y no se le borra (igual que el servidor).
    if (carritoDelPedido) vaciarTrasPedido();
    setCarritoDelPedido(false);
  }

  if (confirmado && confirmado.pagoEnLinea && !pagado && !cambiarAlRetomar) {
    return (
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-10 lg:flex-row lg:items-start">
        <section className="min-w-0 flex-1 rounded-[28px] border border-border bg-surface p-5 sm:p-8">
          <h1 className="font-display text-[clamp(28px,3vw,36px)] font-medium tracking-tight text-text">
            {r("Complete su compra", "Completá tu compra")}
          </h1>
          <p className="mt-1 mb-6 text-sm text-muted">Pedido {confirmado.numero}</p>

          {/* Un componente de pago por procesador: sumar otro es un caso más acá. */}
          {confirmado.procesador === "payway" ? (
            <PagoPayway
              pedidoId={confirmado.id}
              numero={confirmado.numero}
              monto={confirmado.total}
              pagoMetodo={confirmado.pagoMetodo ?? SLUG_PAYWAY}
              cuotasPedido={confirmado.cuotas}
              formaCobroPedido={confirmado.formaCobro ?? null}
              onEleccionCuotas={setEleccionCuotas}
              onPedidoActualizado={alActualizarPedido}
              opcionesCobro={opcionesCobroDe(confirmado.procesador)}
              tarjetas={tarjetasDelConvenioPayway}
              formaFija={confirmado.formaElegida}
              onCobroEnCurso={setCobroEnCurso}
              onConfirmacionAgotada={alAgotarConfirmacion}
              onPagado={alPagar}
              onPendiente={alQuedarPendiente}
              onRechazado={() => {
                setPagoEnConfirmacion(false);
                setCarritoDelPedido(false);
              }}
              iniciarEnConfirmacion={pagoEnConfirmacion}
            />
          ) : confirmado.procesador === "nave" ? (
            <PagoNave
              pedidoId={confirmado.id}
              numero={confirmado.numero}
              monto={confirmado.total}
              pagoMetodo={confirmado.pagoMetodo ?? SLUG_NAVE}
              cuotasPedido={confirmado.cuotas}
              formaCobroPedido={confirmado.formaCobro ?? null}
              onEleccionCuotas={setEleccionCuotas}
              onPedidoActualizado={alActualizarPedido}
              onConfirmacionAgotada={alAgotarConfirmacion}
              onPagado={alPagar}
              onRechazado={() => {
                setPagoEnConfirmacion(false);
                setCarritoDelPedido(false);
              }}
              iniciarEnConfirmacion={pagoEnConfirmacion}
            />
          ) : confirmado.procesador === "mercadopago" ? (
            <PagoMercadoPago
              pedidoId={confirmado.id}
              numero={confirmado.numero}
              monto={confirmado.total}
              emailComprador={emailCliente}
              pagoMetodo={confirmado.pagoMetodo ?? SLUG_MERCADOPAGO}
              cuotasPedido={confirmado.cuotas}
              formaCobroPedido={confirmado.formaCobro ?? null}
              publicKey={confirmado.mpPublicKey}
              cuenta={confirmado.mpCuenta}
              onEleccionCuotas={setEleccionCuotas}
              onPedidoActualizado={alActualizarPedido}
              opcionesCobro={opcionesCobroDe(confirmado.procesador)}
              pagoMercadoPagoId={pagoMercadoPagoId}
              onCobroEnCurso={setCobroEnCurso}
              onConfirmacionAgotada={alAgotarConfirmacion}
              tarjetas={tarjetasMercadoPago}
              formaFija={confirmado.formaElegida}
              creditoEnCuotas={creditoEnCuotasDe(confirmado)}
              irDirecto={!pagoEnConfirmacion}
              onPagado={alPagar}
              onPendiente={alQuedarPendiente}
              onRechazado={() => {
                setPagoEnConfirmacion(false);
                setCarritoDelPedido(false);
              }}
              iniciarEnConfirmacion={pagoEnConfirmacion}
            />
          ) : (
            <p role="alert" className="text-center text-sm text-danger">
              {r(
                "Este medio de pago no está disponible en este momento. Vuelva al carrito y elija otro.",
                "Este medio de pago no está disponible en este momento. Volvé al carrito y elegí otro.",
              )}
            </p>
          )}
        </section>

        <aside className="flex flex-col gap-4 rounded-[28px] border border-border bg-surface p-6 lg:sticky lg:top-24 lg:w-80 lg:shrink-0">
          <h2 className="font-display text-lg font-medium text-text">Resumen</h2>
          <ResumenTotalPedido confirmado={confirmado} eleccion={eleccionCuotas} />
          <div className="flex flex-col items-stretch gap-2 border-t border-border pt-4">
            {/* Sin cobro aprobado ni en vuelo se puede elegir otro medio o cuotas; el servidor lo vuelve a validar.
                En vuelo cuenta también el envío y la validación del banco (`cobroEnCurso`). */}
            {puedeCambiarMedioPago({ pagado, pagoEnConfirmacion: pagoEnConfirmacion || cobroEnCurso }) && !esCuentaCorriente && (
              <Button variant="outline" onClick={cambiarMedio} disabled={cancelando}>
                {cancelando ? "Un momento…" : "Cambiar medio de pago"}
              </Button>
            )}
            {pagoEnConfirmacion || cobroEnCurso || invitadoActivo ? (
              // Con el cobro en confirmación no se cancela (el pago puede acreditarse) ni se cambia el
              // medio. Si se rechaza, vuelve el formulario y reaparecen las dos opciones.
              <Link href="/" className="self-center py-2 text-sm text-muted underline">
                Volver a la tienda
              </Link>
            ) : (
              <button
                type="button"
                onClick={cancelarYVolver}
                disabled={cancelando}
                className="self-center py-2 text-sm text-muted underline disabled:opacity-50"
              >
                {cancelando ? "Cancelando…" : "Volver al carrito"}
              </button>
            )}
            {errorCancelar && (
              <p role="alert" className="text-center text-sm text-danger">
                {errorCancelar}
              </p>
            )}
          </div>
        </aside>
      </main>
    );
  }

  // ------------------------------------- transferencia: los datos para transferir y el comprobante
  if (confirmado && !pagado && conCuenta) {
    const cuenta = confirmado.cuentaPago ?? null;
    return (
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-10 lg:flex-row lg:items-start">
        <section className="min-w-0 flex-1 rounded-[28px] border border-border bg-surface p-5 sm:p-8">
          <h1 className="font-display text-[clamp(28px,3vw,36px)] font-medium tracking-tight text-text">
            {comprobanteInformado
              ? r("Estamos revisando su pago", "Estamos revisando tu pago")
              : r("Transfiera para confirmar su pedido", "Transferí para confirmar tu pedido")}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Pedido {confirmado.numero} · Lo preparamos cuando registremos el pago.
          </p>
          <ol className="mt-8 flex flex-col gap-8">
            <PasoNumerado numero={1} titulo={r("Transfiera el importe exacto", "Transferí el importe exacto")}>
              <CuentaTransferencia cuenta={cuenta} importe={confirmado.total} />
            </PasoNumerado>
            {/* Sin cuenta todavía no hay a dónde transferir: el comprobante se pide recién con los datos. */}
            {cuenta && (
              <PasoNumerado numero={2} titulo={r("Envíenos el comprobante", "Mandanos el comprobante")} hecho={comprobanteInformado}>
                {invitadoActivo ? (
                  <p className="text-sm text-muted">{TEXTOS_INVITADO.transferenciaComprobante}</p>
                ) : comprobanteInformado ? (
                  <Alert tone="success">
                    {r(
                      "Recibimos su comprobante. Le avisaremos cuando registremos el pago.",
                      "Recibimos tu comprobante. Te avisamos cuando registremos el pago.",
                    )}
                  </Alert>
                ) : (
                  <div className="flex flex-col items-stretch gap-3">
                    <InformarPago
                      ultimos={[]}
                      pedido={{ id: confirmado.id, numero: confirmado.numero, total: confirmado.total }}
                      onInformado={() => setComprobanteInformado(true)}
                    />
                    <p className="text-sm text-muted">{textoPlazoComprobanteCheckout(r)}</p>
                  </div>
                )}
              </PasoNumerado>
            )}
            <PasoNumerado numero={cuenta ? 3 : 2} titulo={r("Le avisamos", "Te avisamos")}>
              <p className="text-sm text-muted">
                {r(
                  `Cuando registremos el pago le escribimos${emailCliente ? ` a ${emailCliente}` : ""} y preparamos su pedido.`,
                  `Cuando registremos el pago te escribimos${emailCliente ? ` a ${emailCliente}` : ""} y preparamos tu pedido.`,
                )}
              </p>
            </PasoNumerado>
          </ol>
        </section>

        <aside className="flex flex-col gap-4 rounded-[28px] border border-border bg-surface p-6 lg:sticky lg:top-24 lg:w-80 lg:shrink-0">
          <h2 className="font-display text-lg font-medium text-text">Resumen</h2>
          <dl className="flex flex-col gap-2 border-t border-border pt-4 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Medio de pago</dt>
              <dd className="font-semibold text-text">Transferencia</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 pt-2">
              <dt className="text-base font-semibold text-text">Total</dt>
              <dd className="font-display text-2xl font-medium tracking-tight text-text">{fmtPrecio(confirmado.total)}</dd>
            </div>
          </dl>
          <div className="flex flex-col items-stretch gap-2 border-t border-border pt-4">
            {!invitadoActivo && (
              <Button variant="outline" href="/mi-cuenta">
                Ver mis pedidos
              </Button>
            )}
            {/* Antes de informar el comprobante puede pasar a otro medio (el servidor lo vuelve a validar). */}
            {!comprobanteInformado && (
              <Button
                variant="ghost"
                onClick={() => {
                  omitirAvisoAlSalir();
                  void cambiarMedio();
                }}
                disabled={cancelando}
              >
                {cancelando ? "Un momento…" : "Cambiar medio de pago"}
              </Button>
            )}
            <Link href="/catalogo" className="self-center py-2 text-sm text-muted underline">
              Seguir comprando
            </Link>
            {errorCancelar && (
              <p role="alert" className="text-center text-sm text-danger">
                {errorCancelar}
              </p>
            )}
          </div>
          {confirmado.contacto && (
            <PedidoContacto contacto={confirmado.contacto} centrado enlaceChico mostrarPlazo={false} />
          )}
        </aside>
      </main>
    );
  }

  // ------------------------------------------------------------------ éxito
  if (confirmado) {
    return (
      <main className="mx-auto flex max-w-lg flex-1 flex-col items-center gap-5 px-4 py-20">
        <div className="w-full rounded-[28px] border border-border bg-surface p-8 text-center">
          <span className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success/10 text-success ${POP_EXITO}`}>
            <CheckCircleIcon />
          </span>
          <h1 className={`mt-4 text-2xl font-extrabold text-text ${ENTRADA_EXITO} delay-[120ms]`}>
            {pagado ? "¡Pago acreditado!" : "Pedido recibido"}
          </h1>
          <p className={`mt-2 text-sm font-semibold text-text ${ENTRADA_EXITO} delay-[180ms]`}>{confirmado.numero}</p>
          <p className={`mx-auto mt-3 max-w-md text-sm text-muted ${ENTRADA_EXITO} delay-[240ms]`}>
            {pagado ? (
              <>
                {r(
                  `Ya cobramos su pedido. Nos comunicaremos con usted para coordinar el ${entrega === "envio" ? "envío" : "retiro"}.`,
                  `Ya cobramos tu pedido. Te vamos a escribir para coordinar el ${entrega === "envio" ? "envío" : "retiro"}.`,
                )}
              </>
            ) : confirmado.aConfirmar ? (
              <>{TEXTO_PEDIDO_A_CONFIRMAR}</>
            ) : medioSel && esCuentaCorriente ? (
              <>
                {r(
                  "Su pedido quedó a confirmar; todavía no se realizó ningún cobro.",
                  "Tu pedido quedó a confirmar; todavía no se realizó ningún cobro.",
                )}{" "}
                {textoPagaConMedioCon(medioSel.nombre, r)}
              </>
            ) : !medioSel ? (
              // Sin medio elegido: ningún medio aplicaba a la entrega.
              <>
                {r(
                  `Un asesor se comunicará con usted para coordinar el ${entrega === "envio" ? "envío" : "retiro"} y el pago.`,
                  `Un asesor te va a escribir para coordinar el ${entrega === "envio" ? "envío" : "retiro"} y el pago.`,
                )}
              </>
            ) : null}
            {emailCliente && (
              <>
                {(pagado || confirmado.aConfirmar || esCuentaCorriente || !medioSel) && " "}
                {r(`Le enviamos el detalle a ${emailCliente}.`, `Te mandamos el detalle a ${emailCliente}.`)}
              </>
            )}
          </p>
          <div className={`mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center ${ENTRADA_EXITO} delay-[300ms]`}>
            {!invitadoActivo && (
              <Link href="/mi-cuenta" className="flex flex-col sm:block">
                <Button variant="outline">Ver mis pedidos</Button>
              </Link>
            )}
            <Link href="/catalogo" className="flex flex-col sm:block">
              <Button variant="ghost">Seguir comprando</Button>
            </Link>
          </div>
          {invitadoActivo && <CrearCuentaCta email={emailCliente} className={`mt-6 ${ENTRADA_EXITO} delay-[320ms]`} />}
          {!pagado && confirmado.contacto && (
            <PedidoContacto
              contacto={confirmado.contacto}
              centrado
              enlaceChico
              className={`mt-5 ${ENTRADA_EXITO} delay-[330ms]`}
            />
          )}
        </div>
      </main>
    );
  }

  // ------------------------- el pedido a reintentar ya no se puede cobrar
  if (errorReintento) {
    return (
      <main className="mx-auto flex w-full max-w-contenido flex-1 flex-col items-center justify-center gap-4 px-4 py-20 text-center">
        <p role="alert" className="text-lg font-semibold text-text">{errorReintento}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {pedidoReintento && !invitadoActivo && (
            <Link href={`/mi-cuenta/pedidos/${pedidoReintento}`}>
              <Button>Volver a comprar</Button>
            </Link>
          )}
          <Link href="/catalogo">
            <Button variant="outline">Ver catálogo</Button>
          </Link>
        </div>
      </main>
    );
  }

  // ------------------------- invitado que vuelve sin un token válido: nada del pedido
  if (invitado?.sinToken && pedidoReintento) {
    return (
      <main className="mx-auto flex w-full max-w-contenido flex-1 flex-col items-center justify-center gap-4 px-4 py-20 text-center">
        <h1 className="font-display text-2xl font-medium text-text">{TEXTOS_INVITADO.sinTokenTitulo}</h1>
        <p role="alert" className="max-w-md text-sm text-muted">{TEXTOS_INVITADO.sinToken}</p>
        <Link href="/catalogo">
          <Button variant="outline">Ver catálogo</Button>
        </Link>
      </main>
    );
  }

  // ------------------------------------------ buscando un pedido para retomar
  if ((ready && items.length === 0 && buscandoPendiente) || cambiarAlRetomar) {
    return (
      <main className="mx-auto flex max-w-contenido flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <Spinner label={r("Buscando su pedido", "Buscando tu pedido")} />
      </main>
    );
  }

  // ---------------------------------------------------------- carrito vacío
  if (ready && items.length === 0) {
    return (
      <main className="mx-auto flex w-full max-w-contenido flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <p className="text-2xl font-bold text-text">El carrito está vacío</p>
        <Link href="/catalogo">
          <Button>Ver catálogo</Button>
        </Link>
      </main>
    );
  }

  const etiquetaPaso: Record<PasoCheckout, string> = {
    datos: r("Sus datos", "Tus datos"),
    entrega: seccionFacturacion ? "Domicilio y entrega" : "Entrega",
    pago: "Pago",
  };

  // Los pasos van dentro de la primera card de cada paso, arriba del título:
  // afuera quedaban flotando lejos del formulario que ordenan.
  const pasoAnterior = pasos[pasos.indexOf(pasoActual) - 1];
  const cabeceraPasos = (
    <div className="-mx-5 mb-5 border-b border-border/60 px-5 pb-5">
      {/* Celular: "Volver" arriba del paso; el pie queda para el botón que sigue (barra fija). */}
      {pasoAnterior && (
        <button
          type="button"
          onClick={() => irAPaso(pasoAnterior)}
          className="-mt-1 mb-3 inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-primary lg:hidden"
        >
          <span aria-hidden>←</span> Volver
        </button>
      )}
      <Stepper
        ariaLabel="Pasos del pedido"
        size="sm"
        steps={pasos.map((p, i) => {
          const actual = pasos.indexOf(pasoActual);
          return {
            label: etiquetaPaso[p],
            state: i < actual ? "done" : i === actual ? "current" : "pending",
          };
        })}
        stateLabels={{ done: "completo", current: "paso actual", pending: "pendiente" }}
      />
    </div>
  );

  // Subtexto de "Envío a domicilio": lo evalúa el servidor (cotización con la provincia de entrega);
  // sin cotización todavía se evalúa acá con la config mostrada, sin el monto.
  // Con envío por zona, el costo ya resuelto o el anticipado por la localidad («Envío rápido desde $X»), así la
  // opción no dice «a coordinar» mientras el resumen muestra la tarifa.
  const descripcionEnvio = cotizacion
    ? cotizacion.envio.gratis
      ? "Gratis"
      : cotizacion.envio.costo !== undefined
        ? fmtPrecio(cotizacion.envio.costo)
        : cotizacion.envioEstimado
          ? textoPrecioEstimado(cotizacion.envioEstimado.metodo, cotizacion.envioEstimado.tipo, cotizacion.envioEstimado.precio)
          : "Costo de envío a coordinar"
    : descripcionEnvioLocal(
        evaluarEnvio(Number.POSITIVE_INFINITY, provinciaEntrega || null, configEnvio, {
          destino: { provinciaClave: provinciaEntrega || null, localidad: ciudadEntrega || null },
        }),
        r,
      );

  /** Opciones de entrega: en su sección o dentro del paso del domicilio fiscal. */
  const bloqueEntrega = (
    <>
            <div
              className={`grid gap-3 ${envioOfrecido ? "sm:grid-cols-2" : ""}`}
            >
              <RadioCard
                selected={opcionEntrega === "retiro"}
                onClick={() => setOpcionEntrega("retiro")}
                title={ENTREGA_LABEL.retiro}
                description={r("Retire su pedido en el local que elija", "Retirá tu pedido en el local que elijas")}
              />
              {envioOfrecido && (
                <RadioCard
                  selected={aDomicilio}
                  onClick={() => setOpcionEntrega("domicilio")}
                  title={ENTREGA_LABEL.envio}
                  description={descripcionEnvio}
                />
              )}
            </div>
            {sucursales && entrega === "retiro" && sucursales.locales.length > 0 && (
              <div className="mt-4">
                <Field label="Local de retiro">
                  <Select
                    options={sucursales.locales.map((l) => ({
                      label: `${l.nombre} · ${l.direccion}`,
                      value: l.slug,
                    }))}
                    value={localRetiro}
                    onValueChange={setLocalRetiro}
                    placeholder="Seleccionar local"
                  />
                </Field>
              </div>
            )}
            {configEnvio.domicilioActivo && !admiteEnvio && (
              <p className="mt-3 text-sm text-muted">
                El envío a domicilio solo está disponible para compradores de Argentina.
              </p>
            )}

            {aDomicilio && (
              <>
                {ofrecerFiscal && (
                  <div className="mt-4 rounded-lg bg-bg p-3 text-sm">
                    {!aOtraDireccion && (
                      <p className="mb-2 text-text">
                        Se envía a: {fiscalCalle}, {fiscalCiudad}, {fiscalProvincia}.
                      </p>
                    )}
                    <label className="flex items-center gap-2 text-text">
                      <Checkbox
                        checked={aOtraDireccion}
                        onCheckedChange={(c) => setAOtraDireccion(c)}
                      />
                      La dirección de envío es distinta de la de facturación
                    </label>
                  </div>
                )}
                {!usarFiscal && direccionesGuardadas.length > 0 && (
                  <SelectorDireccionEnvio
                    direcciones={direccionesGuardadas}
                    valor={eleccionDireccion}
                    onCambiar={setEleccionDireccion}
                  />
                )}
                {!guardada && !usarFiscal && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {/* La dirección va primero: elegir una sugerencia completa la ciudad y la
                    provincia. Las dos quedan editables abajo, porque Nominatim no tiene todas
                    las calles y el autocompletado no puede ser la única forma de cargarlas. */}
                  <div className="sm:col-span-2">
                    <DireccionAutocomplete
                      value={direccion}
                      onChange={setDireccion}
                      // Acota la búsqueda a la localidad ya elegida (el servidor lo respeta sólo con el flag).
                      {...(envioPorZona && ciudad.trim()
                        ? { ciudad, provincia: PROVINCIAS_SELECTOR.find((p) => p.clave === provinciaManual)?.nombre }
                        : {})}
                      onSeleccionar={(s) => {
                        setUbicacionSel(
                          s.geoToken ? { geoToken: s.geoToken, calle: s.calle, cp: s.cp, precision: s.precision } : null,
                        );
                        setDireccion(s.calle);
                        // Solo se pisa lo que la sugerencia trae resuelto.
                        if (s.ciudad) setCiudad(s.ciudad);
                        // El CP de la sugerencia completa el campo vacío o reemplaza el de la sugerencia anterior;
                        // uno escrito a mano no se toca.
                        const cpAnterior = cpDeSugerencia(ubicacionSel?.cp);
                        const cpSugerido = cpDeSugerencia(s.cp);
                        if (cpSugerido) setDatosInv((d) => (d.cp.trim() && d.cp !== cpAnterior ? d : { ...d, cp: cpSugerido }));
                        const clave = claveProvincia(s.provincia);
                        if (clave) setProvinciaManual(clave);
                      }}
                      placeholder="Av. San Martín 1234"
                    />
                  </div>
                  <Field label="Provincia">
                    <Select
                      options={PROVINCIAS_SELECTOR.map((p) => ({ label: p.nombre, value: p.clave }))}
                      // Siempre controlado: con `undefined` al principio React avisa que el
                      // Select pasa de no controlado a controlado al elegir. Radix muestra
                      // el placeholder igual con "" (lo que no admite "" son las opciones).
                      value={provinciaManual}
                      onValueChange={setProvinciaManual}
                      placeholder="Seleccionar provincia"
                    />
                  </Field>
                  <Field label="Ciudad">
                    <Input
                      placeholder="Ciudad o localidad"
                      value={ciudad}
                      onChange={(e) => setCiudad(e.target.value)}
                    />
                  </Field>
                </div>
                )}

                {(usarFiscal || guardada) && provinciaEntrega === "" && (
                  <p className="mt-3 text-xs text-muted">
                    {r(
                      "Esta dirección no tiene una provincia válida. Elija otra dirección o cárguela de nuevo.",
                      "Esta dirección no tiene una provincia válida. Elegí otra dirección o cargala de nuevo.",
                    )}
                  </p>
                )}
                {/* Sin calle escrita todavía (la localidad puede venir precargada de «Enviar a») no se avisa que
                    falta elegirla de la lista: el campo vacío ya lo pide. */}
                {conTransportistas && (
                  <div className="mt-4 grid max-w-md grid-cols-3 gap-4">
                    {/* El invitado carga el código postal abajo, con su domicilio. */}
                    {!guardada && !invitadoActivo && !(usarFiscal && fiscalCp) && (
                      <Field label="Código postal">
                        <Input
                          autoComplete="postal-code"
                          maxLength={10}
                          value={datosInv.cp}
                          onChange={(e) => setDatosInv((d) => ({ ...d, cp: e.target.value }))}
                        />
                      </Field>
                    )}
                    <Field label="Piso (opcional)">
                      <Input value={piso} maxLength={10} onChange={(e) => setPiso(e.target.value)} />
                    </Field>
                    <Field label="Depto (opcional)">
                      <Input value={depto} maxLength={10} onChange={(e) => setDepto(e.target.value)} />
                    </Field>
                  </div>
                )}
                {envioPorZona && cotizacion && (                  sinCalleEscrita && cotizacion.envio.sinUbicar ? null : (
                    <AvisoEnvioZona
                      envio={cotizacion.envio}
                      pagaEnLinea={pagaEnLinea}
                      envioACoordinar={envioACoordinar}
                      onCoordinar={() => setCoordinarPara(claveDestino)}
                      onUbicar={() => setCoordinarPara(null)}
                    />
                  )
                )}
                {cotizacion && !envioDisponible && (
                  <p className="mt-3 flex items-start gap-2 rounded-lg bg-warning/10 p-3 text-xs text-text">
                    <span className="mt-px text-warning"><AlertIcon /></span>
                    {r(
                      "El envío a domicilio no está disponible. Elija retiro en el local.",
                      "El envío a domicilio no está disponible. Elegí retiro en el local.",
                    )}
                  </p>
                )}
              </>
            )}
            {invitadoActivo && (
              <DomicilioInvitado
                datos={datosInv}
                errores={erroresInv}
                onCambiar={cambiarDatosInvitado}
                aDomicilio={aDomicilio}
              />
            )}
            {aDomicilio && conTransportistas && ultimasOpcionesEnvio && ultimasOpcionesEnvio.length > 0 && (
              <OpcionesEnvio
                opciones={ultimasOpcionesEnvio}
                // Mientras recotiza se marca la recién elegida.
                elegida={cotizacion ? (cotizacion.envio.opcionId ?? null) : envioOpcion || null}
                onElegir={setEnvioOpcion}
                cp={cpEntrega}
                provincia={provinciaEntrega}
                sucursal={sucursalEnvio}
                onSucursal={(codigo) => {
                  // Sin haber tocado las opciones rige la primera: al elegir su sucursal queda elegida.
                  if (cotizacion?.envio.opcionId) setEnvioOpcion(cotizacion.envio.opcionId);
                  setEnvioSucursal(codigo);
                  setSucursalPara(claveSucursal);
                }}
              />
            )}
            {/* Aclaraciones de la entrega, en una línea: abajo de la dirección o del local de retiro. */}
            <div className="mt-5">
              <Field label="Aclaraciones (opcional)">
                <Input
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  maxLength={500}
                  placeholder={
                    entrega === "retiro"
                      ? r("Horario en que pasará a retirar, quién retira, etc.", "Horario en que vas a pasar a retirar, quién retira, etc.")
                      : "Horario de entrega, referencia del domicilio, etc."
                  }
                />
              </Field>
            </div>
      {errorPaso && <p className="mt-4 text-sm text-danger">{errorPaso}</p>}
    </>
  );

  const textoBotonConfirmar = enviando ? "Confirmando…" : pasoActual === "pago" ? textoConfirmar(opcionSel) : "Confirmar pedido";
  const motivoNoConfirmar =
    !puedeConfirmar && !enviando
      ? estado === "no_auth" && !invitadoActivo
                ? r("Inicie sesión para confirmar el pedido.", "Iniciá sesión para confirmar el pedido.")
                : invitadoActivo && turnstileToken === null && datosCompletos
                  ? TEXTOS_INVITADO.verificacionPendiente
                : !facturacionCompleta
                ? r("Cargue sus datos de facturación para continuar.", "Cargá tus datos de facturación para continuar.")
                : pasoActual !== pasoFinal
                  ? r("Complete los pasos para confirmar el pedido.", "Completá los pasos para confirmar el pedido.")
                : cotizacion?.hayProblemas
                  ? r("Revise los productos marcados en rojo.", "Revisá los productos marcados en rojo.")
                  : !datosCompletos
                    ? r("Complete todos los campos para continuar.", "Completá todos los campos para continuar.")
                    : aDomicilio && !envioDisponible
                      ? r("Elija retiro en el local: el envío no está disponible.", "Elegí retiro en el local: el envío no está disponible.")
                      : sinUbicarPendiente
                        ? TEXTOS_ENVIO_ZONA.sinUbicar
                      : "Confirmando precios y stock…"
      : null;
  // A confirmar (venta sin stock): no se cobra, el pie no habla de ningún medio.
  const pieConfirmar = sinPasoPago
    ? TEXTO_CARRITO_A_CONFIRMAR
    : conCuenta
      ? pieTransferencia(r)
      : opcionSel?.forma === "cuenta_mp"
        ? pieCuentaMp(r)
        : pieDelMedioCon(medioSel, r);

  /**
   * Pedido a confirmar (venta sin stock): el paso Entrega es el último y termina en "Confirmar
   * pedido", con el aviso de que no se cobra encima del botón.
   */
  function confirmarSinPago() {
    if (validarEntrega()) void confirmar();
  }
  // Con la sección de facturación el botón es el del formulario ("Guardar y confirmar pedido"):
  // encima, el aviso de que no se cobra y el error del envío.
  const avisoConfirmarSinPago = (
    <div className="mt-5">
      {errorEnvio && estado !== "no_auth" && (
        <p className="mb-3 rounded-lg bg-danger/5 p-3 text-xs text-danger">{errorEnvio}</p>
      )}
      <p className="text-sm text-text">{TEXTO_CARRITO_A_CONFIRMAR}</p>
    </div>
  );
  // Lo que exige `puedeConfirmar` salvo la facturación, que se acaba de guardar (la página todavía
  // no la releyó) y los datos de contacto y entrega, que el formulario ya validó.
  const listoParaConfirmarTrasGuardar =
    estado === "ok" && !!cotizacion && !cotizacion.hayProblemas && cotizacion.lineas.length > 0 && (!aDomicilio || envioDisponible) && !enviando;
  const motivoTrasGuardar =
    estado === "no_auth"
      ? r("Inicie sesión para confirmar el pedido.", "Iniciá sesión para confirmar el pedido.")
      : cotizacion?.hayProblemas
        ? r(
            "Sus datos se guardaron. Revise los productos marcados en rojo para confirmar el pedido.",
            "Tus datos se guardaron. Revisá los productos marcados en rojo para confirmar el pedido.",
          )
        : aDomicilio && !envioDisponible
          ? r(
              "Sus datos se guardaron. Elija retiro en el local: el envío no está disponible.",
              "Tus datos se guardaron. Elegí retiro en el local: el envío no está disponible.",
            )
          : r(
              "Sus datos se guardaron. Estamos confirmando precios y stock: inténtelo de nuevo en unos segundos.",
              "Tus datos se guardaron. Estamos confirmando precios y stock: probá de nuevo en unos segundos.",
            );
  const bloqueConfirmarSinPago = (
    <div className="mt-5">
      {/* El error del paso ya lo muestra `bloqueEntrega`. */}
      {errorEnvio && estado !== "no_auth" && (
        <p className="mb-3 rounded-lg bg-danger/5 p-3 text-xs text-danger">{errorEnvio}</p>
      )}
      <p className="mb-3 text-sm text-text">{TEXTO_CARRITO_A_CONFIRMAR}</p>
      <div className="flex items-center gap-3">
        <Button variant="ghost" className="hidden lg:inline-flex" onClick={() => irAPaso("datos")}>
          Volver
        </Button>
        <div className="lg:ml-auto">
          <BarraFija total={cotizacion?.total} nota={motivoNoConfirmar}>
            <Button size="lg" className="w-full lg:w-auto" disabled={!puedeConfirmar} onClick={confirmarSinPago}>
              {textoBotonConfirmar}
              <IconoFlechaConfirmar />
            </Button>
          </BarraFija>
        </div>
      </div>
    </div>
  );
  const nombreOpcionSel = opcionSel ? tituloEnFrase(opcionSel, medioSel?.nombre ?? "") : null;
  // Resumen: subtotal e impuestos de antes del cupón (la línea del cupón cierra en el total).
  const resumenAntesDelCupon = cotizacion ? montosAntesDelCupon(cotizacion) : null;
  // Cambio de medio a una opción que no acepta el cupón del pedido: se avisa ANTES de confirmar.
  const avisoCuponCambio =
    pedidoACambiar && cotizacion?.cuponError?.motivo === "opcion_no_elegible" && nombreOpcionSel
      ? textoCuponNoAplicaEnCambio(nombreOpcionSel, pedidoACambiar.total, cotizacion.total)
      : null;

  return (
    <main className={`mx-auto w-full max-w-contenido flex-1 px-4 py-8 ${pasoActual === "pago" ? "pb-56" : "pb-40"} lg:pb-8`}>
      <nav className="mb-6 text-sm text-muted">
        <Link href="/carrito" className="hover:text-primary">Carrito</Link>
        {" / "}
        <span className="text-text">Finalizar pedido</span>
      </nav>

      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h1 className="font-display text-[clamp(30px,3.4vw,46px)] font-medium tracking-tight text-text">
          Finalizar pedido
        </h1>
        {/* Celular: no compite con el "← Volver" de los pasos; para salir está la miga "Carrito". */}
        <Link href="/catalogo" className="hidden text-sm text-muted hover:text-primary lg:inline">
          ← Seguir comprando
        </Link>
      </div>


      {estadoFacturacion.aviso === "faltan_datos" && !seccionFacturacion && (
        <div className="mb-6 rounded-xl border border-warning/40 bg-warning/5 p-4">
          <p className="text-sm font-semibold text-text">
            {r("Faltan sus datos de facturación", "Faltan tus datos de facturación")}
          </p>
          <p className="mt-1 text-sm text-muted">
            {r(
              "Los necesitamos para emitirle la factura de esta compra. Se cargan una sola vez.",
              "Los necesitamos para emitirte la factura de esta compra. Se cargan una sola vez.",
            )}
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-3"
            aria-haspopup="dialog"
            onClick={() => setModalFacturacion(true)}
          >
            Cargar mis datos →
          </Button>
        </div>
      )}
      {estadoFacturacion.aviso === "no_disponible" && (
        <div className="mb-6 rounded-xl border border-warning/40 bg-warning/5 p-4">
          <p className="text-sm text-text">
            {r(
              "No pudimos obtener sus datos de facturación. Inténtelo de nuevo en unos minutos.",
              "No pudimos obtener tus datos de facturación. Probá de nuevo en unos minutos.",
            )}
          </p>
        </div>
      )}
      <CompletarFacturacionDialog
        abierto={modalFacturacion}
        onOpenChange={(abrir) => {
          setModalFacturacion(abrir);
          // Guardado (o cerrado): la página se relee con los datos nuevos.
          if (!abrir) setFaltantes409(null);
        }}
        facturacion={facturacionVista}
        perfil={perfilFacturacion}
        nombreSugerido={nombreSugerido}
        onEnPedido={(c) => {
          setComplementoFacturacion(c);
          setErrorEnvio(null);
        }}
      />

      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        {/* ------------------------------------------------------ formulario */}
        <div ref={refPasos} className="scroll-mt-24 space-y-6">

          {/*
            Su documento ya es de un cliente de Alegra y no vinculó: se vincula
            acá mismo (código al email de Alegra), sin salir del checkout. Al
            terminar, la página se relee ya vinculada (precios y datos de su
            cuenta).
          */}
          {sugerirVincular && pasoActual === "datos" && (
            <section className="rounded-[20px] border border-border/50 bg-surface px-5 py-3">
              {vinculando ? (
                <div>
                  <VincularClient
                    embebido
                    enviarAlAbrir
                    documentoSugerido={perfilFacturacion?.nroDoc ?? ""}
                    onVinculado={() => {
                      setVinculando(false);
                      router.refresh();
                      recotizar();
                    }}
                  />
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <p className="text-sm text-muted">
                    {r(
                      "Su documento figura como cliente. Vincule su cuenta para registrar esta compra en ella.",
                      "Tu documento figura como cliente. Vinculá tu cuenta para registrar esta compra en ella.",
                    )}
                  </p>
                  <Button size="sm" onClick={() => setVinculando(true)}>
                    Vincular mi cuenta
                  </Button>
                </div>
              )}
            </section>
          )}

          {seccionFacturacion && (pasoActual === "datos" || pasoActual === "entrega") && (
            <section className="rounded-[20px] border border-border/50 bg-surface p-5">
              {cabeceraPasos}
              <h2 className="font-display text-2xl font-medium text-text">
                {pasoActual === "datos" ? "Datos de facturación" : "Domicilio y entrega"}
              </h2>
              <p className="mb-5 mt-1 text-sm text-muted">
                {pasoActual === "entrega"
                  ? domicilioFiscalOpcional(fiscalEnCurso?.condicionIva, entrega)
                    ? TEXTOS_INVITADO.domicilioIntroOpcional
                    : "El domicilio fiscal va en la factura."
                  : facturacionVista.completo
                    ? r("Revise que sus datos estén correctos.", "Revisá que tus datos estén correctos.")
                    : r(
                        "Los necesitamos para emitirle la factura. Se cargan una sola vez.",
                        "Los necesitamos para emitirte la factura. Se cargan una sola vez.",
                      )}
              </p>
              <FacturacionForm
                pasos
                pasoInicial={pasoActual === "entrega" ? 1 : 0}
                perfil={perfilFacturacion}
                nombreSugerido={nombreSugerido}
                onPaso={(i) => irAPaso(i === 0 ? "datos" : "entrega")}
                onCambio={setFiscalEnCurso}
                entrega={entrega}
                extraDomicilio={
                  <div className="mt-2 border-t border-border pt-5">
                    <h3 className="mb-3 text-base font-semibold text-text">Entrega</h3>
                    {bloqueEntrega}
                    {sinPasoPago && avisoConfirmarSinPago}
                  </div>
                }
                antesDeGuardar={validarEntrega}
                totalBarraFija={cotizacion?.total}
                barraFija
                // A confirmar no hay paso Pago: el guardado es la única acción del paso y confirma
                // el pedido con lo recién guardado (sin otro botón que confirme sin guardar).
                {...(sinPasoPago ? { textoGuardar: "Guardar y confirmar pedido", ocupado: enviando } : {})}
                onGuardado={(d) => {
                  // Lo cargado acá precarga los datos de contacto del pedido.
                  const contactoGuardado = {
                    nombre: d.condicionIva === "consumidor_final" ? d.razonSocial : nombre,
                    telefono: d.telefono || telefono,
                  };
                  setNombre(contactoGuardado.nombre);
                  setTelefono(contactoGuardado.telefono);
                  setFaltantes409(null);
                  setErrorEnvio(null);
                  const siguiente = trasGuardarFacturacion({ sinPasoPago, listoParaConfirmar: listoParaConfirmarTrasGuardar });
                  if (siguiente === "pago") irAPaso("pago");
                  else if (siguiente === "confirmar") {
                    contactoRecienGuardado.current = contactoGuardado;
                    void confirmar();
                  } else setErrorEnvio(motivoTrasGuardar);
                  router.refresh();
                }}
              />
            </section>
          )}

          {invitadoActivo && pasoActual === "datos" && (
            <section className="rounded-[20px] border border-border/50 bg-surface p-5">
              {cabeceraPasos}
              <h2 className="mb-4 font-display text-2xl font-medium text-text">{TEXTOS_INVITADO.tituloDatos}</h2>
              {actualizandoSesion ? (
                <p role="status" className="py-8 text-center text-sm text-muted">
                  {TEXTOS_INVITADO.cargandoCuenta}
                </p>
              ) : (
                <>
                  <FormularioInvitado
                    datos={datosInv}
                    errores={erroresInv}
                    onCambiar={cambiarDatosInvitado}
                    trampa={trampa}
                    onTrampa={setTrampa}
                  />
                  <NavPaso error={errorPaso} onContinuar={continuarDesdeInvitado} total={cotizacion?.total} />
                </>
              )}
            </section>
          )}

          {/* Con la sección de facturación, nombre y teléfono se piden ahí. */}
          {!seccionFacturacion && !invitadoActivo && pasoActual === "datos" && (
          <section className="rounded-[20px] border border-border/50 bg-surface p-5">
            {cabeceraPasos}
            {/* Vinculado: los datos vienen de Alegra y no se editan desde la tienda. */}
            {facturacionCompleta && <ResumenFacturacion datos={facturacion.datos} />}
            <h2 className="mb-4 font-display text-2xl font-medium text-text">Datos de contacto</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nombre y apellido">
                <Input
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                />
              </Field>
              <Field
                label="Teléfono"
                hint={
                  facturacion.telefonoAlegra
                    ? r("Es el de su cuenta. Puede cambiarlo sólo para esta compra.", "Es el de tu cuenta. Podés cambiarlo sólo para esta compra.")
                    : undefined
                }
              >
                <Input
                  type="tel"
                  placeholder="Código de área y número"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                />
              </Field>
            </div>
            <NavPaso error={errorPaso} onContinuar={continuarDesdeContacto} total={cotizacion?.total} />
          </section>
          )}

          {!seccionFacturacion && pasoActual === "entrega" && (
          <section className="rounded-[20px] border border-border/50 bg-surface p-5">
            {cabeceraPasos}
            <h2 className="mb-4 font-display text-2xl font-medium text-text">Entrega</h2>
            {bloqueEntrega}
            {sinPasoPago ? (
              bloqueConfirmarSinPago
            ) : (
              <NavPaso
                onVolver={() => irAPaso("datos")}
                onContinuar={continuarDesdeEntrega}
                total={cotizacion?.total}
              />
            )}
          </section>
          )}

          {pasoActual === "pago" && (
          <>
          <section className="rounded-[20px] border border-border/50 bg-surface p-5">
            {cabeceraPasos}
            {medioSel ? (
              <>
                <h2 className="mb-1 font-display text-2xl font-medium text-text">{esCuentaCorriente ? "Medio de pago" : r("¿Cómo quiere pagar?", "¿Cómo querés pagar?")}</h2>
                {!esCuentaCorriente && (
                  <p className="mb-4 text-sm text-muted">
                    {r("Cada opción muestra el total que pagará con ese medio.", "Cada opción muestra el total que vas a pagar con ese medio.")}
                  </p>
                )}
                {esCuentaCorriente ? (
                  // Cuenta corriente: un único medio, sin elección.
                  <>
                    <p className="text-sm font-semibold text-text">{textoPagaConMedioCon(medioSel.nombre, r)}</p>
                    {conPreciosDeCliente && (
                      <p className="mt-1 text-sm text-muted">{TEXTOS_PRECIOS_CLIENTE.checkoutPago}</p>
                    )}
                  </>
                ) : (
                  <div role="radiogroup" aria-label="Medio de pago" className="flex flex-col gap-3">
                    {opcionesPago.map((o) => {
                      const m = mediosParaElegir.find((x) => x.slug === o.slug)!;
                      return (
                        <CardOpcionPago
                          key={o.clave}
                          opcion={o}
                          medio={m}
                          selected={opcionSel?.clave === o.clave}
                          onClick={() => setOpcionClave(o.clave)}
                          total={totalesOpciones[o.clave]}
                          cuponNoAplica={cupon && !pedidoACambiar ? cotizacion?.cuponPorOpcion?.[o.clave] === false : undefined}
                          textoAhorro={ahorroDe(o)?.texto ?? null}
                          titulo={tituloOpcion(o, m.nombre)}
                          bajada={bajadaOpcion(o, r)}
                          logos={
                            o.forma && o.forma !== "cuenta_mp"
                              ? (o.slug === SLUG_PAYWAY ? tarjetasDelConvenioPayway : tarjetasMercadoPago)?.[
                                  tipoDeForma(o.forma) as "credito" | "debito"
                                ]?.map((t) => ({ name: t.nombre, src: t.logo }))
                              : undefined
                          }
                        />
                      );
                    })}
                  </div>
                )}
                {esCuentaCorriente && medioSel.instrucciones.trim() && (
                  <p className="mt-3 whitespace-pre-line text-sm text-text">{medioSel.instrucciones.trim()}</p>
                )}
                {pagaEnLinea && <MetaCuotas progreso={cotizacion?.progresoCuotas} />}
              </>
            ) : (
              <>
                <h2 className="mb-2 font-display text-2xl font-medium text-text">Pago</h2>
                <p className="text-sm text-muted">{AVISO_PAGO_A_COORDINAR}</p>
              </>
            )}
            <div className="mt-5 flex items-center gap-3">
              <Button variant="ghost" className="hidden lg:inline-flex" onClick={() => irAPaso("entrega")}>
                Volver
              </Button>
              <div className="lg:ml-auto">
                {avisoCuponCambio && <p className="mb-2 text-sm font-semibold text-warning">{avisoCuponCambio}</p>}
                <BarraFija
                  total={cotizacion?.total}
                  ahorro={ahorroSel?.monto}
                  error={errorEnvio && estado !== "no_auth" ? errorEnvio : null}
                  nota={motivoNoConfirmar ?? pieConfirmar}
                >
                  <Button size="lg" className="w-full lg:w-auto" disabled={!puedeConfirmar} onClick={confirmar}>
                    {textoBotonConfirmar}
                    <IconoFlechaConfirmar />
                  </Button>
                </BarraFija>
              </div>
            </div>
          </section>
          </>
          )}

          {/* Verificación anti-bots del invitado (Cloudflare Turnstile). Sin ella no se confirma. */}
          {invitadoActivo && pedidoACambiar === null && (
            <div data-verificacion-invitado>
              <TurnstileWidget
                siteKey={invitado?.turnstileSiteKey ?? ""}
                onToken={setTurnstileToken}
                reinicio={reinicioTurnstile}
              />
              {!invitado?.turnstileSiteKey && (
                <p role="alert" className="text-sm text-danger">
                  {TEXTOS_INVITADO.verificacionFallida}
                </p>
              )}
            </div>
          )}
        </div>

        {/* --------------------------------------------------------- resumen */}
        <div className="h-fit rounded-[24px] border border-border bg-surface p-6 lg:sticky lg:top-24">
          <h2 className="mb-4 text-base font-bold text-text">Resumen</h2>

          {estado === "cargando" && !cotizacion && (
            <p className="mb-4 text-sm text-muted">Confirmando precios y stock…</p>
          )}

          {estado === "no_auth" && (
            <div className="mb-4 rounded-lg bg-danger/5 p-3 text-xs">
              <p className="text-danger">{TEXTO_SESION_VENCIDA}</p>
              <Link href={rutaIngreso("/checkout")} className="mt-1 inline-block font-semibold text-primary hover:underline">
                Iniciar sesión
              </Link>
            </div>
          )}

          {estado === "error" && (
            <div className="mb-4 rounded-lg bg-danger/5 p-3 text-xs">
              <p className="text-danger">{error}</p>
              <button onClick={recotizar} className="mt-1 font-semibold text-primary hover:underline">
                Reintentar
              </button>
            </div>
          )}

          <ul className="mb-4 space-y-3">
            {cotizacion?.lineas.map((linea) => (
              <li key={linea.id} className="flex justify-between gap-2 text-sm">
                <span className={linea.problema ? "text-danger" : "text-muted"}>
                  {nombreConMarca(linea.name, linea.brand ? formatMarca(linea.brand) : undefined).nombre}
                  {!linea.problema && (
                    <span className="mt-0.5 block text-xs">
                      {linea.qty} × {fmtPrecio(linea.precioUnitario)}
                    </span>
                  )}
                  {!linea.problema && linea.campaniaEtiqueta && (
                    <span className="mt-0.5 block text-xs font-semibold text-success">{frasePrecio(linea.campaniaEtiqueta, true)}</span>
                  )}
                  {linea.problema && (
                    <span className="mt-0.5 block text-xs">{linea.detalle}</span>
                  )}
                  {/* Flag `disponibilidad-sucursal`: aviso sólo si ESTE producto no se puede entregar
                      en la modalidad elegida; el estado del pedido va una vez, debajo de la lista. */}
                  {!linea.problema && disponibilidadElegida(linea.id) && entregaPedido.sinEntrega.includes(linea.id) && (
                    <DisponibilidadLineas
                      disponibilidad={disponibilidadElegida(linea.id)!}
                      locales={cotizacion?.disponibilidad?.locales ?? []}
                      envio={configEnvio.domicilioActivo}
                      className="mt-1"
                    />
                  )}
                </span>
                <span className="shrink-0 font-medium text-text">
                  {linea.problema ? "—" : fmtPrecio(linea.subtotal)}
                </span>
              </li>
            ))}
          </ul>

          {entregaPedido.resumen && (
            <div className="mb-4">
              <ListaLineas lineas={[entregaPedido.resumen]} />
              {entregaPedido.aclaracion && (
                <p className="mt-1 text-xs text-muted">{entregaPedido.aclaracion}</p>
              )}
            </div>
          )}

          <div className="space-y-2 border-t border-border pt-4 text-sm">
            <div className="flex justify-between">
              <span className="text-muted">Subtotal</span>
              <span className="font-medium">{fmtPrecio(resumenAntesDelCupon?.subtotal ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Impuestos</span>
              <span className="font-medium">{fmtPrecio(resumenAntesDelCupon?.iva ?? 0)}</span>
            </div>
            {cotizacion?.cupon && (
              <dl>
                <LineaCupon cupon={cotizacion.cupon} onQuitar={pedidoACambiar ? undefined : () => setCupon(null)} />
              </dl>
            )}
            {!pedidoACambiar && (
              <CampoCupon
                cupon={cupon}
                aplicado={cotizacion?.cupon ?? null}
                error={cotizacion?.cuponError ?? null}
                cargando={estado === "cargando"}
                onAplicar={setCupon}
                onQuitar={() => setCupon(null)}
              />
            )}
            {entrega === "envio" && (envioPorZona || conTransportistas) && cotizacion?.envio.costo !== undefined ? (
              <FilaEnvioResumen envio={cotizacion.envio} pagaEnLinea={pagaEnLinea} />
            ) : entrega === "envio" && (
              <div className="flex justify-between">
                <span className="text-muted">Envío</span>
                {cotizacion?.envio.gratis ? (
                  <span className="font-medium text-success">Sin cargo</span>
                ) : (
                  <span className="font-medium text-muted">A coordinar</span>
                )}
              </div>
            )}
            <div className="flex justify-between pt-2">
              <span className="font-bold text-text">
                Total{pasoActual === "pago" && nombreOpcionSel ? ` con ${nombreOpcionSel}` : ""}
              </span>
              <span className="text-lg font-extrabold text-text">
                {fmtPrecio(cotizacion?.total ?? 0)}
              </span>
            </div>
            {pasoActual === "pago" && ahorroSel && (
              <p className="text-right text-[13px] font-bold text-success">Ahorra {fmtPrecio(ahorroSel.monto)}</p>
            )}
            {cotizacion && ahorroCampania(cotizacion.lineas) > 0 && (
              <p className="text-right text-[13px] font-bold text-success">
                Ahorro: {fmtPrecio(ahorroCampania(cotizacion.lineas))}
              </p>
            )}
            <p className="text-xs text-muted">
              Precio sin impuestos {fmtPrecio(cotizacion?.subtotal ?? 0)}
            </p>
          </div>

          {/* En el último paso el botón va al pie de la sección (en el paso Pago, en el celular, en la barra fija). */}
          {/* En el celular cada paso tiene su barra fija con el botón que sigue: acá sólo en escritorio. */}
          {pasoActual !== pasoFinal && (
            <div className="hidden lg:block">
              {errorEnvio && estado !== "no_auth" && (
                <p className="mt-4 rounded-lg bg-danger/5 p-3 text-xs text-danger">{errorEnvio}</p>
              )}
              <Button className="mt-5 w-full" disabled={!puedeConfirmar} onClick={confirmar}>
                {textoBotonConfirmar}
              </Button>
              {motivoNoConfirmar && <p className="mt-2 text-center text-xs text-muted">{motivoNoConfirmar}</p>}
              <p className="mt-3 text-center text-xs text-muted">{pieConfirmar}</p>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

/**
 * Subtexto de «Envío a domicilio» antes de la primera cotización, evaluado con la config mostrada (sin monto):
 * gratis según el monto, pedir la localidad (hay reglas por localidad en la provincia) o costo a coordinar.
 */
function descripcionEnvioLocal(e: EnvioEvaluado, r: ElegirTexto): string {
  if (e.gratis) return r("Gratis según el monto de su compra", "Gratis según el monto de tu compra");
  if (e.motivo === "sin_localidad") {
    return r("Indique su localidad para saber si el envío es gratis", "Indicá tu localidad para saber si el envío es gratis");
  }
  return "Costo de envío a coordinar";
}
