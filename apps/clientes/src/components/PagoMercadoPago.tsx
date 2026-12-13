"use client";

import { fetchConToken } from "@/lib/invitado-token-cliente";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CardPayment, StatusScreen, initMercadoPago } from "@mercadopago/sdk-react";
import { Alert, Button, PaymentLogos, Spinner, type RadioOption } from "@myd-org/ui";
import { PagoEnConfirmacion } from "@/components/PagoEnConfirmacion";
import { fmtPrecio } from "@/lib/format";
import { customizacionBrick, type CustomizacionSdk, type TipoTarjeta } from "./pago-brick";
import {
  formaDeOpcionMercadoPago,
  opcionDeFormaMercadoPago,
  opcionesMercadoPagoHabilitadas as opcionesHabilitadas,
  tipoTarjetaDeOpcion,
  type OpcionMercadoPago,
} from "./pago-opciones";
import type { FormaPrecio, OpcionCobro } from "@/lib/pagos/opciones-cobro";
import { AvisoProcesador } from "./AvisoProcesador";
import { IconoBilletera, IconoCandado, IconoTarjeta, IconoTarjetaDebito, OpcionElegida } from "./PagoIconos";
import { PagoCuentaMercadoPago } from "./PagoCuentaMercadoPago";
import type { TarjetasAceptadas } from "@/lib/pagos/tarjetas-aceptadas";
import { asegurarCuotasDelPedido, avisoCuotasNoDisponiblesCon } from "@/lib/checkout-cuotas-cliente";
import {
  avisoSinCuotas,
  claveDelPedido,
  eleccionSoloCuotas,
  eleccionVigente,
  opcionesDeRespaldo,
  opcionesSoloCuotas,
  textoBotonPagar,
  type EleccionCuotas,
} from "@/lib/cuotas-formulario";
import { SelectorCuotas } from "./checkout/SelectorCuotas";
import { binValido } from "./checkout/consultor-cuotas";
import { useOpcionesCuotas } from "./checkout/useOpcionesCuotas";
import { alEstarListo, alFallarBrick, alVencerPlazo, iniciarPlazoCarga } from "./pago-mp-carga";
import { cargarSeguridadMP, deviceIdMP } from "./pago-mp-seguridad";
import { AvisoFormularioNoCargo, AvisoPagoRechazado, AvisoSinConfigurar } from "./PagoMercadoPagoAvisos";
import { cambioDeCuenta } from "@/lib/pagos/cuenta-rechazada-cliente";
import { useMarca } from "@/components/MarcaProvider";
import { textosDe } from "@/lib/registro";
import { textosCuotas } from "@/lib/cuotas-textos";

/**
 * Cobro con Mercado Pago: "¿Cómo quiere pagar?" con tarjeta de crédito, de débito o la cuenta de
 * Mercado Pago (`RadioGroup` del DS). Cada opción muestra lo suyo adentro: el formulario de tarjeta
 * (Card Payment Brick) o el botón "Ir a Mercado Pago".
 *
 * Los datos de la tarjeta viven en iframes de Mercado Pago y nunca tocan
 * nuestro código: acá solo llega un token de un solo uso. Eso es lo que nos
 * deja en el nivel más liviano de PCI.
 *
 * Las cuotas se eligen en nuestro desplegable "Cuotas" (`SelectorCuotas`), según la tarjeta cargada:
 * las sin interés de la tienda y las con interés de Mercado Pago sobre el precio en 1 pago. El monto
 * que se muestra es informativo: el que se cobra sale del pedido persistido en el servidor (que vuelve a
 * validar las cuotas) — ver /api/pagos/mercadopago.
 */

/** Procesador que financia las cuotas con interés de este medio (aviso del desplegable). */
const PROCESADOR = "Mercado Pago";

let iniciadoCon: string | null = null;

/** La public key de la cuenta del pedido; si cambia (otra cuenta), se vuelve a iniciar el SDK. */
function inicializar(key: string | undefined) {
  if (!key || iniciadoCon === key) return;
  // `locale` acá y no en cada brick: si no, los textos salen en portugués.
  initMercadoPago(key, { locale: "es-AR" });
  iniciadoCon = key;
}

type Opcion = OpcionMercadoPago;

type Estado =
  | { fase: "cargando" }
  | { fase: "error_formulario" }
  | { fase: "formulario" }
  | { fase: "procesando" }
  | { fase: "pagado" }
  | { fase: "pendiente"; detalle?: string }
  | { fase: "desafio3ds"; referencia: string; url: string; creq: string }
  /** `noCobrable`: el pedido ya no se puede pagar (vencido o cancelado): sin formulario. */
  | { fase: "rechazado"; mensaje: string; reintentable: boolean; noCobrable?: boolean };

interface Props {
  pedidoId: string;
  numero: string;
  monto: number;
  emailComprador?: string;
  /** Medio de pago del pedido (slug): va en el `POST /medio` que re-congela las cuotas antes de cobrar. */
  pagoMetodo: string;
  /** Cuotas congeladas hoy en el pedido (null = sin elegir, cuenta como 1 pago). */
  cuotasPedido: number | null;
  /**
   * Public key de la cuenta que cobra el pedido (la manda el servidor). Sin ella no se monta el
   * formulario: nunca se tokeniza con una key supuesta (sería la cuenta de otra sucursal).
   */
  publicKey?: string;
  /** Esa cuenta (slug de la sucursal): va en el POST de cobro para que el servidor la valide. */
  cuenta?: string;
  /** Lo elegido en el desplegable, para el resumen lateral (null al salir del formulario). Estable. */
  onEleccionCuotas?: (e: EleccionCuotas | null) => void;
  /**
   * Forma de pago congelada en el pedido (crédito, crédito en 1 pago, débito, cuenta MP); null = el medio
   * no tiene precios por forma.
   */
  formaCobroPedido?: FormaPrecio | null;
  /** El pedido pasó a otras cuotas, otra forma de pago (y otro total) antes de cobrar. */
  onPedidoActualizado?: (p: { cuotas: number | null; total: number; formaCobro?: FormaPrecio | null }) => void;
  /**
   * El medio separa el crédito en 1 pago del crédito en cuotas (split, change `credito-un-pago`): suma la
   * opción "Crédito en 1 pago" (sin desplegable, 1 pago) y "Crédito en cuotas" ofrece solo 2 o más cuotas.
   */
  creditoEnCuotas?: boolean;
  /**
   * Formas de pago habilitadas para el medio en el admin (migración 0073 del CRM). Sin valor, todas.
   * Las deshabilitadas no se muestran; el servidor igual las rechaza.
   */
  opcionesCobro?: readonly OpcionCobro[];
  /** Se llama cuando el cobro quedó confirmado. */
  onPagado: () => void;
  /** Se llama cuando el procesador todavía no confirmó el cobro (queda "Estamos confirmando"). */
  onPendiente?: () => void;
  /** Mientras se confirmaba, el procesador lo rechazó: vuelve el formulario para pagar este mismo pedido. */
  onRechazado?: () => void;
  /** El pedido ya tiene un cobro en curso (se retomó): arranca en "Estamos confirmando su pago". */
  iniciarEnConfirmacion?: boolean;
  /** `payment_id` con el que volvió de Mercado Pago (cuenta de Mercado Pago): se consulta ese pago. */
  pagoMercadoPagoId?: string;
  /**
   * Hay un cobro en vuelo (enviando o en la validación del banco): el checkout oculta "Cambiar medio de
   * pago" y "Volver al carrito", que desmontarían este formulario a mitad del cobro.
   */
  onCobroEnCurso?: (enCurso: boolean) => void;
  /** "Estamos confirmando" se agotó sin resultado: el checkout vuelve a ofrecer otras salidas. */
  onConfirmacionAgotada?: () => void;
  /** Tarjetas que acepta Mercado Pago: sus logos van arriba del formulario (crédito o débito, según la opción). */
  tarjetas?: TarjetasAceptadas;
  /**
   * Forma elegida en el paso Pago del checkout: abre directo en ella, sin "¿Cómo quiere pagar?". Sin
   * valor (pedido retomado), las opciones de siempre.
   */
  formaFija?: FormaPrecio | null;
  /** Con la cuenta de Mercado Pago fija: lleva al comprador a Mercado Pago sin esperar el clic. */
  irDirecto?: boolean;
}

interface RespuestaPago {
  estado?: "pagado" | "pendiente" | "fallido";
  mensaje?: string;
  reintentable?: boolean;
  referencia?: string;
  desafio?: { externalResourceUrl: string; creq: string };
  error?: string;
  /** Pendiente porque el procesador no respondió: no se sabe si el pago se creó. */
  sinConfirmar?: boolean;
}

export function PagoMercadoPago({
  pedidoId,
  numero,
  monto,
  emailComprador,
  pagoMetodo,
  cuotasPedido,
  formaCobroPedido = null,
  publicKey,
  cuenta,
  onEleccionCuotas,
  onPedidoActualizado,
  opcionesCobro,
  onPagado,
  onPendiente,
  onRechazado,
  iniciarEnConfirmacion = false,
  pagoMercadoPagoId,
  onCobroEnCurso,
  onConfirmacionAgotada,
  tarjetas,
  formaFija = null,
  irDirecto = false,
  creditoEnCuotas = false,
}: Props) {
  // Trato de la marca (`lib/registro.ts`). `rv` y no `r`: `r` es el resultado de asegurar las cuotas.
  // Memoizado: lo usan callbacks estables (`onSubmit`) y `useRegistro()` cambia en cada render.
  const { registro } = useMarca();
  const rv = useMemo(() => textosDe(registro), [registro]);
  const habilitadas = opcionesHabilitadas(opcionesCobro, creditoEnCuotas);
  // La forma la eligió el comprador en el paso Pago (la card) y el pedido la congela: el formulario abre
  // directo en ella, sin volver a preguntar. Para cambiarla está "Cambiar medio de pago". Un pedido viejo
  // sin forma abre en la primera habilitada (el débito y la cuenta pasan el pedido a 1 pago al cobrar).
  const [opcion] = useState<Opcion>(
    () => opcionDeFormaMercadoPago(formaFija ?? formaCobroPedido, habilitadas) ?? habilitadas[0] ?? "credito",
  );
  const [estado, setEstado] = useState<Estado>(
    iniciarEnConfirmacion ? { fase: "pendiente" } : opcion === "cuenta" ? { fase: "formulario" } : { fase: "cargando" },
  );
  const [intento, setIntento] = useState(0);
  const cobroEnCurso = estado.fase === "procesando" || estado.fase === "desafio3ds";
  useEffect(() => {
    onCobroEnCurso?.(cobroEnCurso);
  }, [cobroEnCurso, onCobroEnCurso]);

  /**
   * Cuenta con la que se cobra después de un `409 cuenta_rechazada` / `cuenta_no_valida`: la manda el
   * servidor y pisa la de la prop mientras la prop siga siendo la misma (`base`); si el pedido trae otra
   * key, vuelve a regir la del pedido.
   */
  const [cuentaVigente, setCuentaVigente] = useState<{ base?: string; publicKey: string; cuenta: string } | null>(null);
  const reemplazo = cuentaVigente && cuentaVigente.base === publicKey ? cuentaVigente : null;
  // Sólo la key del servidor para ESTE pedido. Si cambia (otra cuenta), se reinicia el SDK y el Brick
  // se remonta (su `key` la incluye).
  const key = reemplazo?.publicKey ?? (publicKey || undefined);
  const cuentaCobro = reemplazo?.cuenta ?? cuenta;
  useEffect(() => {
    inicializar(key);
  }, [key]);

  const faltaKey = !key;

  /**
   * Cuotas: las opciones del pedido para la tarjeta cargada (BIN del Brick). Sin respuesta del servidor
   * queda lo que el pedido ya tiene congelado, que el cobro acepta tal cual.
   */
  const [bin, setBin] = useState<string | null>(null);
  /** El Brick vuelve a montarse vacío (el token es de un solo uso): sin tarjeta, sin BIN. */
  function remontarBrick() {
    setIntento((n) => n + 1);
    setBin(null);
  }
  // Crédito en 1 pago no tiene cuotas (el servidor respondería 400): no se consultan.
  const cuotas = useOpcionesCuotas(pedidoId, { bin: opcion === "credito" ? bin : null }, !faltaKey && opcion !== "credito_1pago");
  const datosCuotas = cuotas.datos;
  // Crédito en cuotas con el 1 pago aparte (split): solo 2 o más cuotas y sin elección por defecto.
  const soloCuotas = opcion === "credito" && (creditoEnCuotas || datosCuotas?.soloCuotas === true);
  const opcionesCuotas = useMemo(() => {
    const todas =
      datosCuotas && datosCuotas.opciones.length > 0 ? datosCuotas.opciones : opcionesDeRespaldo({ cuotas: cuotasPedido, total: monto });
    return soloCuotas ? opcionesSoloCuotas(todas) : todas;
  }, [datosCuotas, cuotasPedido, monto, soloCuotas]);
  const precioUnPago = datosCuotas?.precioUnPago ?? monto;
  const unPago = useMemo(
    () => opcionesCuotas.find((o) => o.tipo === "un_pago") ?? opcionesDeRespaldo({ cuotas: null, total: precioUnPago })[0],
    [opcionesCuotas, precioUnPago],
  );
  const [claveCuotas, setClaveCuotas] = useState<string | null>(null);
  // Si la elegida deja de ofrecerse (otra tarjeta), vuelve a 1 pago. Débito y cuenta: siempre 1 pago.
  // Sin elegir todavía, arranca en lo que el pedido ya tiene congelado (un pedido retomado en N cuotas).
  // Con split, hasta que el comprador elija no hay elección (`undefined`): "Pagar" queda deshabilitado.
  const eleccion =
    opcion !== "credito"
      ? unPago
      : soloCuotas
        ? eleccionSoloCuotas(opcionesCuotas, claveCuotas ?? claveDelPedido(cuotasPedido))
        : (eleccionVigente(opcionesCuotas, claveCuotas ?? claveDelPedido(cuotasPedido)) ?? unPago);
  const faltaElegirCuotas = soloCuotas && !eleccion;
  // Con split y la tarjeta cargada sin planes de 2 o más cuotas: a pagar con Crédito en 1 pago.
  const sinCuotas = soloCuotas ? avisoSinCuotas(opcionesCuotas, datosCuotas?.marca ?? null, rv) : null;
  // La elegida no está con la tarjeta cargada: se avisa que quedó 1 pago (con split no hay 1 pago).
  const noDisponible =
    opcion === "credito" && !soloCuotas ? avisoCuotasNoDisponiblesCon(
          opcionesCuotas,
          claveCuotas ?? claveDelPedido(cuotasPedido),
          datosCuotas?.marca ?? null,
          textosCuotas(rv),
        ) : null;

  useEffect(() => {
    onEleccionCuotas?.(eleccion ? { opcion: eleccion, precioUnPago } : null);
  }, [eleccion, precioUnPago, onEleccionCuotas]);
  // Al salir del formulario (otro medio, pagado), el resumen vuelve al total del pedido.
  useEffect(() => () => onEleccionCuotas?.(null), [onEleccionCuotas]);

  /**
   * Antes de cobrar, el pedido queda en las cuotas de la opción (N sin interés de la tienda; 1 para el
   * resto). Devuelve el error a mostrar, o null. Un 409/422 vuelve a pedir las opciones.
   */
  async function asegurarCuotas(cuotasDelPedido: number, totalOpcion: number): Promise<string | null> {
    const r = await asegurarCuotasDelPedido({
      pedidoId,
      pagoMetodo,
      cuotas: cuotasDelPedido,
      // Siempre el total que se ve (sin opciones del servidor, el de respaldo: el del pedido): si el
      // servidor recotiza otro, 409 y no se cobra un total distinto del mostrado.
      totalVisto: cuotasDelPedido > 1 ? totalOpcion : precioUnPago,
      actual: { cuotas: cuotasPedido, total: monto, formaCobro: formaCobroPedido },
      // La forma que se va a cobrar: sin ella el servidor volvería a la forma por defecto del medio.
      forma: formaDeOpcionMercadoPago(opcion),
      r: rv,
    });
    if (!r.ok) {
      cuotas.recargar();
      return r.error;
    }
    if (r.cambio) onPedidoActualizado?.({ cuotas: r.cuotas, total: r.total, formaCobro: r.formaCobro });
    return null;
  }

  /**
   * `initialization` y `customization` DEBEN tener identidad estable.
   *
   * Eran objetos literales, o sea nuevos en cada render. Al apretar "Pagar" el
   * estado pasa a "procesando", React vuelve a renderizar, el SDK ve props
   * distintas y **reinicia el brick**: el comprador volvía a la pantalla de
   * elegir medio de pago, con los datos de la tarjeta perdidos, y recién
   * después le aparecía el error. Parecía que el pago no se había enviado.
   *
   * El remontado a propósito —cuando conviene reintentar— se sigue haciendo con
   * `key={intento}`, que es explícito y controlado por nosotros.
   */
  // El monto del Brick queda congelado: elegir otras cuotas cambia el total del pedido, pero un monto
  // nuevo remontaría el Brick y borraría la tarjeta. El Brick no cobra: cobra el servidor con el pedido.
  const [montoBrick] = useState(monto);
  const initialization = useMemo(
    () => ({
      amount: montoBrick,
      payer: emailComprador ? { email: emailComprador } : undefined,
    }),
    [montoBrick, emailComprador],
  );

  /**
   * La tarjeta elegida (ver `pago-brick.ts`): la identidad sólo cambia si cambia la tarjeta, nunca con
   * las cuotas (test de regresión #21).
   */
  const tipoTarjeta: TipoTarjeta = tipoTarjetaDeOpcion(opcion);
  const customization = useMemo(() => customizacionBrick(tipoTarjeta) as CustomizacionSdk, [tipoTarjeta]);

  /** El BIN de la tarjeta (6 u 8 dígitos): recarga las cuotas. Estable, como el resto de las props del Brick. */
  const onBinChange = useCallback((b: string) => {
    setBin(binValido(b));
  }, []);

  /**
   * El brick espera una promesa: mientras no se resuelva, mantiene el botón en
   * "procesando" y bloquea un segundo envío. Por eso el `await` del fetch va
   * adentro y no se dispara en background.
   */
  async function enviar(formData: unknown, tipoTarjeta?: string) {
    // Las cuotas son las de nuestro desplegable (el Brick va en un pago). Débito, cuenta y crédito en 1
    // pago: siempre 1. Con split, sin cuotas elegidas no se cobra (el botón ya está deshabilitado).
    const elegida = opcion === "credito" ? eleccion : unPago;
    if (!elegida) return;
    setEstado({ fase: "procesando" });

    const datos = formData as {
      token?: string;
      payment_method_id?: string;
      issuer_id?: string | number;
    };
    // Id de dispositivo del script de seguridad de Mercado Pago, si ya lo generó (opcional).
    const deviceId = deviceIdMP();

    const errorCuotas = await asegurarCuotas(elegida.pedidoCuotas, elegida.total);
    if (errorCuotas) {
      // Sin remontar el Brick: la tarjeta cargada sigue ahí para volver a intentar.
      setEstado({ fase: "rechazado", mensaje: errorCuotas, reintentable: true });
      return;
    }

    try {
      const res = await fetchConToken("/api/pagos/mercadopago", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pedidoId,
          medio: "tarjeta",
          token: datos?.token,
          cuotas: elegida.cuotas,
          metodoPagoId: datos?.payment_method_id,
          ...(bin ? { bin } : {}),
          // Emisor de la tarjeta e id de dispositivo: ayudan a Mercado Pago a aprobar el pago. El
          // servidor los sanea y no deciden monto, cuenta ni cuotas.
          ...(datos?.issuer_id ? { issuerId: datos.issuer_id } : {}),
          ...(deviceId ? { deviceId } : {}),
          // La cuenta con la que se tokenizó: el servidor la valida contra la del pedido.
          ...(cuentaCobro ? { cuenta: cuentaCobro } : {}),
          // Tipo real que identificó Mercado Pago (credit_card, debit_card, prepaid_card): una prepaga
          // con id `master` o `visa` es débito, no crédito.
          ...(tipoTarjeta ? { tipoTarjeta } : {}),
        }),
      });

      const json = (await res.json()) as RespuestaPago;

      if (!res.ok) {
        // Hay que tokenizar con otra cuenta: el Brick se remonta con SU key (cambia la `key` del Brick)
        // y el comprador vuelve a cargar la tarjeta. Un rechazo del pago nunca llega por acá.
        const cambio = cambioDeCuenta(json, rv);
        if (cambio) {
          setCuentaVigente({ base: publicKey, publicKey: cambio.config.publicKey, cuenta: cambio.config.cuenta });
          remontarBrick();
          setEstado({ fase: "rechazado", mensaje: cambio.mensaje, reintentable: true });
          return;
        }
        remontarBrick();
        setEstado({
          fase: "rechazado",
          mensaje: json?.error ?? "No pudimos procesar el pago.",
          reintentable: true,
        });
        return;
      }

      if (json.desafio && json.referencia) {
        // 3DS: el banco quiere validar al titular. No es un rechazo.
        setEstado({
          fase: "desafio3ds",
          referencia: json.referencia,
          url: json.desafio.externalResourceUrl,
          creq: json.desafio.creq,
        });
        return;
      }

      if (json.estado === "pagado") {
        setEstado({ fase: "pagado" });
        onPagado();
        return;
      }

      if (json.estado === "fallido") {
        remontarBrick();
        setEstado({
          fase: "rechazado",
          mensaje: json.mensaje ?? "No pudimos procesar el pago.",
          reintentable: json.reintentable ?? false,
        });
        return;
      }

      setEstado({ fase: "pendiente" });
      // `sinConfirmar`: Mercado Pago no respondió y no se sabe si el pago existe. Se espera el resultado,
      // pero el cobro no quedó enviado: no se avisa al checkout (que vaciaría el carrito).
      if (!json.sinConfirmar) onPendiente?.();
    } catch {
      remontarBrick();
      setEstado({
        fase: "rechazado",
        mensaje: rv(
          "No pudimos conectarnos. Revise su conexión e inténtelo de nuevo.",
          "No pudimos conectarnos. Revisá tu conexión y probá de nuevo.",
        ),
        reintentable: true,
      });
    }
  }

  /**
   * `onSubmit` también tiene que ser estable, por el mismo motivo que las props
   * de arriba. Se guarda `enviar` en una ref en vez de memoizarla: depende de
   * `onPagado`, que el padre pasa como función nueva en cada render, así que un
   * `useCallback` volvería a cambiar de identidad y no resolvería nada.
   */
  const enviarRef = useRef(enviar);
  // La asignación va en un efecto y no en el render: React prohíbe tocar refs
  // durante el render. Corre después de cada uno, y `onSubmit` solo se invoca
  // por interacción del comprador — siempre posterior.
  useEffect(() => {
    enviarRef.current = enviar;
  });

  // El Card Payment Brick llama `onSubmit(formData)` directo (el Payment Brick lo envolvía).
  const onSubmit = useCallback(async (formData: unknown, adicionales?: { paymentTypeId?: string }) => {
    await enviarRef.current(formData, adicionales?.paymentTypeId);
  }, []);

  /**
   * `onReady` y `onError` también tienen que ser estables. El `useEffect` del
   * SDK depende de `[initialization, customization, onReady, onError, onSubmit,
   * onBinChange]` y, cuando cambia cualquiera, DESMONTA y vuelve a crear el
   * brick.
   *
   * Eran funciones inline. Al apretar "Pagar" el estado pasa a "procesando", el
   * componente se re-renderiza, estas dos cambian de identidad y el comprador
   * vuelve a la pantalla de elegir medio de pago mientras su pago se procesa.
   * El arreglo anterior estabilizó las otras tres props y dejó estas dos.
   *
   * Solo usan `setEstado`, que React garantiza estable: sin dependencias.
   */
  const onReady = useCallback(() => {
    // El SDK puede recuperarse de un error de carga. Esto nunca borra un
    // rechazo real ni modifica un pago que ya se está procesando.
    setEstado(alEstarListo);
    // Con el formulario de tarjeta listo, el script de seguridad de Mercado Pago (una sola vez; si el
    // SDK ya lo cargó, no se duplica). El id que genera se lee al enviar el pago.
    cargarSeguridadMP();
  }, []);

  /**
   * El SDK distingue `critical` de `non_critical`: sólo los críticos dejan el
   * formulario inutilizable y piden "Reintentar". Los no críticos (p. ej. datos de
   * tarjeta inválidos) ya los muestra el Brick en sus campos: acá sólo se loguean.
   */
  const onError = useCallback((error: unknown) => {
    console.error("[brick mp]", error);
    setEstado((e) => alFallarBrick(e, error));
  }, []);

  /**
   * Tiempo límite de carga: si el Brick montado no avisa `onReady` en
   * `PLAZO_CARGA_MS`, se pasa a `error_formulario` con "Reintentar" (ver el plazo
   * en `pago-mp-carga.ts`). Corre sólo mientras se está cargando.
   * Se limpia al llegar `onReady`, al fallar, al desmontar y al reintentar, y cada
   * intento (`intento`) arranca su propio plazo.
   */
  const cargandoConBrick = !faltaKey && opcion !== "cuenta" && estado.fase === "cargando";
  useEffect(() => {
    if (!cargandoConBrick) return;
    return iniciarPlazoCarga(() => setEstado(alVencerPlazo));
  }, [cargandoConBrick, intento]);

  /** Remonta el Brick (`key`) y vuelve a cargar: el token de MP es de un solo uso. */
  function reintentar() {
    remontarBrick();
    setEstado({ fase: "cargando" });
  }

  /**
   * "Pagar $ X" es nuestro `Button` (el Brick va con `hidePaymentButton`): le pide al Brick los datos
   * de la tarjeta ya tokenizados. Si falta o está mal un campo, el Brick lo marca y no devuelve nada.
   */
  async function pagarConTarjeta() {
    if (estado.fase === "procesando") return;
    const controlador = (
      window as {
        cardPaymentBrickController?: {
          getFormData: () => Promise<unknown>;
          getAdditionalData?: () => Promise<{ paymentTypeId?: string } | null | undefined>;
        };
      }
    ).cardPaymentBrickController;
    if (!controlador) return;
    let datos: unknown;
    try {
      datos = await controlador.getFormData();
    } catch {
      return;
    }
    if (!datos) return;
    // Sin el tipo, el servidor lo deduce por el id del método (como antes).
    let tipoTarjeta: string | undefined;
    try {
      tipoTarjeta = (await controlador.getAdditionalData?.())?.paymentTypeId;
    } catch {
      tipoTarjeta = undefined;
    }
    await enviarRef.current(datos, tipoTarjeta);
  }

  if (faltaKey) {
    return <AvisoSinConfigurar />;
  }

  // ------------------------------------------------------------------ pagado
  if (estado.fase === "pagado") {
    return (
      <div className="rounded-xl border border-success/30 bg-success/5 p-5 text-center">
        <p className="text-sm font-bold text-text">Pago acreditado</p>
        <p className="mt-1 text-sm text-muted">
          Cobramos {fmtPrecio((eleccion ?? unPago).total)} para el pedido {numero}.
        </p>
      </div>
    );
  }

  // ---------------------------------------------------------------- 3DS
  // La validación del banco la explica la propia pantalla de Mercado Pago: sin texto ni recuadro
  // nuestro alrededor (se desarmaba). Debajo, sin mostrar nada, se consulta el resultado: al aprobarse
  // o rechazarse la pantalla avanza sola (antes quedaba la de Mercado Pago, sin volver al checkout).
  if (estado.fase === "desafio3ds") {
    return (
      <div className="w-full min-w-0 overflow-hidden">
        <StatusScreen
          initialization={{
            paymentId: estado.referencia,
            additionalInfo: {
              externalResourceURL: estado.url,
              creq: estado.creq,
            },
          }}
          onReady={() => {}}
        />
        <PagoEnConfirmacion
          pedidoId={pedidoId}
          silencioso
          onPagado={() => {
            setEstado({ fase: "pagado" });
            onPagado();
          }}
          onRechazado={(mensaje, cobrable) => {
            remontarBrick();
            setEstado({ fase: "rechazado", mensaje, reintentable: true, noCobrable: !cobrable });
            onRechazado?.();
          }}
        />
      </div>
    );
  }

  // ------------------------------------------------------------- pendiente
  if (estado.fase === "pendiente") {
    return (
      <PagoEnConfirmacion
        pedidoId={pedidoId}
        pagoMercadoPagoId={pagoMercadoPagoId}
        onAgotado={onConfirmacionAgotada}
        onPagado={() => {
          setEstado({ fase: "pagado" });
          onPagado();
        }}
        onRechazado={(mensaje, cobrable) => {
          // Se vuelve al formulario sobre el mismo pedido: remontar el brick (el token es de un solo uso).
          // Si el pedido ya no se puede pagar (vencido, cancelado), sin "Probar de nuevo".
          remontarBrick();
          setEstado({ fase: "rechazado", mensaje, reintentable: true, noCobrable: !cobrable });
          onRechazado?.();
        }}
      />
    );
  }

  const procesando = estado.fase === "procesando";

  // Pedido que ya no se puede pagar (vencido o cancelado mientras se pagaba): sólo el aviso. Con el
  // formulario a la vista el comprador reintentaba y el servidor lo rechazaba una y otra vez.
  if (estado.fase === "rechazado" && estado.noCobrable) {
    return <AvisoPagoRechazado mensaje={estado.mensaje} />;
  }

  const textoBoton = textoBotonPagar(eleccion ?? unPago);
  const formularioTarjeta = (
    <div className="relative min-h-48" aria-busy={estado.fase === "cargando"}>
      {estado.fase === "cargando" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface">
          <Spinner label="Cargando el formulario de pago" />
          <p className="text-sm text-muted">Cargando el formulario de pago…</p>
        </div>
      )}
      {/* Sigue montado para que el SDK pueda terminar de cargar. Sus estados
          intermedios no son un error ni deben pedir que se cambie de medio. */}
      {/* Mientras se procesa el pago, la tarjeta no se puede tocar (como el desplegable y las otras opciones). */}
      <div
        aria-hidden={estado.fase === "cargando"}
        inert={procesando}
        className={estado.fase === "cargando" ? "invisible" : procesando ? "opacity-60" : undefined}
      >
        <CardPayment
          key={`${key}-${tipoTarjeta}-${intento}`}
          initialization={initialization}
          customization={customization}
          onSubmit={onSubmit}
          onReady={onReady}
          onError={onError}
          onBinChange={onBinChange}
        />
      </div>
      {estado.fase !== "cargando" && opcion === "credito" && (
        <div className="mt-4">
          {soloCuotas && opcionesCuotas.length === 0 ? (
            sinCuotas ? (
              <Alert tone="warning">{sinCuotas}</Alert>
            ) : (
              <p className="text-sm text-muted">{textosCuotas(rv).formularioCuotasConTarjeta}</p>
            )
          ) : (
            <SelectorCuotas
              opciones={opcionesCuotas}
              elegida={eleccion}
              onElegir={setClaveCuotas}
              marca={datosCuotas?.marca ?? null}
              restringidas={datosCuotas?.restringidas ?? []}
              procesador={PROCESADOR}
              noDisponible={noDisponible}
              deshabilitado={procesando}
              avisoCupon={datosCuotas?.avisoCupon ?? null}
              {...(soloCuotas ? { placeholder: textosCuotas(rv).formularioElegirCuotas } : {})}
            />
          )}
        </div>
      )}
      {estado.fase !== "cargando" && (
        <div className="mt-4 flex flex-col">
          <Button size="lg" onClick={pagarConTarjeta} loading={procesando} disabled={procesando || faltaElegirCuotas}>
            <IconoCandado />
            {procesando ? (
              rv("Procesando su pago…", "Procesando tu pago…")
            ) : (
              <>
                {/* En el celular, la versión corta ("Pagar 6 × $X") para que entre en una línea. */}
                <span className="sm:hidden">{textoBoton.corto}</span>
                <span className="hidden sm:inline">{textoBoton.largo}</span>
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  );

  // Logos de las tarjetas que acepta Mercado Pago, bajo el título de cada opción (sin lista, el texto de siempre).
  const logosCredito = (tarjetas?.credito ?? []).map((t) => ({ name: t.nombre, src: t.logo }));
  const logosDebito = (tarjetas?.debito ?? []).map((t) => ({ name: t.nombre, src: t.logo }));

  const todas: RadioOption[] = [
    {
      value: "credito_1pago",
      label: "Crédito en 1 pago",
      ...(logosCredito.length > 0
        ? { media: <PaymentLogos aria-label="Tarjetas de crédito aceptadas" logos={logosCredito} /> }
        : { description: "Visa, Mastercard, American Express y más" }),
      icon: <IconoTarjeta />,
      content: formularioTarjeta,
      disabled: procesando && opcion !== "credito_1pago",
    },
    {
      value: "credito",
      label: creditoEnCuotas ? "Crédito en cuotas" : "Tarjeta de crédito",
      ...(logosCredito.length > 0
        ? { media: <PaymentLogos aria-label="Tarjetas de crédito aceptadas" logos={logosCredito} /> }
        : { description: "Visa, Mastercard, American Express y más" }),
      icon: <IconoTarjeta />,
      content: formularioTarjeta,
      disabled: procesando && opcion !== "credito",
    },
    {
      value: "debito",
      label: "Tarjeta de débito",
      ...(logosDebito.length > 0
        ? { media: <PaymentLogos aria-label="Tarjetas de débito aceptadas" logos={logosDebito} /> }
        : { description: "Visa Débito, Maestro y más" }),
      icon: <IconoTarjetaDebito />,
      content: formularioTarjeta,
      disabled: procesando && opcion !== "debito",
    },
    {
      value: "cuenta",
      label: "Cuenta de Mercado Pago",
      description: rv("Con el dinero disponible en su cuenta", "Con el dinero disponible en tu cuenta"),
      icon: <IconoBilletera />,
      content: (
        <PagoCuentaMercadoPago
          pedidoId={pedidoId}
          antesDeIr={() => asegurarCuotas(1, unPago.total)}
          irAlMontar={formaFija === "cuenta_mp" && irDirecto}
        />
      ),
      disabled: procesando,
    },
  ];
  const opciones = todas.filter((o) => habilitadas.includes(o.value as Opcion));
  const elegida = opciones.find((o) => o.value === opcion) ?? opciones[0];

  return (
    <div className="flex flex-col gap-4">
      {estado.fase === "error_formulario" && <AvisoFormularioNoCargo onReintentar={reintentar} />}
      {estado.fase === "rechazado" && (
<AvisoPagoRechazado mensaje={estado.mensaje} />
      )}

      {elegida && <OpcionElegida opcion={elegida} />}

      <AvisoProcesador>
        {rv(
          "Mercado Pago procesa el pago. Los datos de su tarjeta no pasan por nuestro sitio.",
          "Mercado Pago procesa el pago. Los datos de tu tarjeta no pasan por nuestro sitio.",
        )}
      </AvisoProcesador>
    </div>
  );
}

