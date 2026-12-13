import { NextResponse } from "next/server";
import { HEADER_TOKEN_PEDIDO } from "@/lib/invitado-acceso";
import { clienteDe, resolverPrincipal } from "@/lib/invitado-respuesta";
import {
  VENTANA_PAGO_MS,
  getPedidoParaPago,
  iniciarPagoPreferencia,
  motivoNoCobrable,
  registrarCuentaRechazada,
} from "@/lib/pedidos";
import { procesadorDeMedio } from "@/lib/medios-pago";
import { permitirAsync } from "@/lib/rate-limit";
import { crearPreferencia } from "@/lib/pagos/mercadopago";
import { procesadorConfigurado } from "@/lib/pagos";
import { candidatasDelPedido } from "@/lib/pagos/cuentas-sucursales";
import { esCredencialRechazada, mensajesRechazo } from "@/lib/pagos/tipos";
import { armarPreferencia } from "@/lib/pagos/mercadopago-preferencia";
import { getMarca } from "@/lib/marca";
import { rechazoPorOpcionDeCobro } from "@/lib/pagos/opcion-cobro-guard";
import { elegirRegistro, textosDe } from "@/lib/registro";
import { textosRevalidacion } from "@/lib/revalidacion-textos";

/**
 * Trato de la marca (`lib/registro.ts`) en los mensajes que ve el comprador: `await rv(usted, vos)`.
 * Se lee recién al responder (la marca está cacheada).
 */
async function rv(usted: string, vos: string): Promise<string> {
  return elegirRegistro((await getMarca()).registro, usted, vos);
}

const MAX_PEDIDOS = 20;
const VENTANA_MS = 5 * 60_000;

/**
 * POST /api/pagos/mercadopago/preferencia — crea la preferencia para pagar con la cuenta de Mercado Pago
 * un pedido propio ya creado, y devuelve la URL de Mercado Pago a la que se lleva al comprador.
 *
 * No cobra nada: el comprador paga en el flujo de Mercado Pago, vuelve a `/checkout?pedido=<id>` y el
 * webhook (o la consulta del sondeo) registra el cobro por `registrarCobro`, por `external_reference`.
 * Monto y referencia salen SIEMPRE del pedido persistido, nunca del body. La preferencia se crea con
 * la cuenta de Mercado Pago del pedido (la de su sucursal) o, si no se puede, con otra configurada; el
 * webhook identifica la cuenta por su firma.
 */
export async function POST(req: Request) {
  // El cuerpo se lee ANTES de autorizar: el invitado se autoriza por el pedido que nombra (su token es
  // de un solo pedido). Con un cuerpo ilegible, quien tiene sesión recibe el mismo 400 de siempre.
  let pedidoId = "";
  let cuerpoValido = true;
  try {
    const body = (await req.json()) as { pedidoId?: unknown };
    pedidoId = typeof body.pedidoId === "string" ? body.pedidoId.trim().slice(0, 60) : "";
  } catch {
    cuerpoValido = false;
  }

  const r = await resolverPrincipal(req, pedidoId || null);
  if ("respuesta" in r) return r.respuesta;
  const { principal } = r;
  const cliente = clienteDe(principal);

  const sinCuenta = () =>
    NextResponse.json(
      { error: "Los pagos en línea no están disponibles en este momento.", motivo: "mp_no_configurado" },
      { status: 409 },
    );
  if (!procesadorConfigurado("mercadopago")) return sinCuenta();

  if (!await permitirAsync(`pago-pref:${principal.clave}`, MAX_PEDIDOS, VENTANA_MS)) {
    return NextResponse.json({ error: await rv("Demasiados intentos. Espere unos minutos.", "Demasiados intentos. Esperá unos minutos.") }, { status: 429 });
  }

  if (!cuerpoValido) return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  if (!pedidoId) return NextResponse.json({ error: "Falta el pedido." }, { status: 400 });

  const pedido = await getPedidoParaPago(pedidoId, principal.dueno);
  if (!pedido || procesadorDeMedio(pedido.pagoMetodo) !== "mercadopago") {
    return NextResponse.json({ error: "No encontramos ese pedido." }, { status: 404 });
  }
  if (pedido.pagoEstado === "pagado") {
    return NextResponse.json({ error: "Este pedido ya está pagado.", motivo: "pagado" }, { status: 409 });
  }
  if (motivoNoCobrable(pedido)) {
    return NextResponse.json(
      { error: "Este pedido ya no se puede pagar en línea.", motivo: "pedido_no_cobrable" },
      { status: 409 },
    );
  }
  // La cuenta de Mercado Pago puede estar deshabilitada para el medio en el admin (migración 0073).
  const rechazoOpcion = await rechazoPorOpcionDeCobro(pedido.pagoMetodo, "mercadopago", "cuenta_mp");
  if (rechazoOpcion) return rechazoOpcion;
  // Forma congelada (listas de precio por forma): la cuenta de Mercado Pago solo cobra un pedido
  // cotizado con esa forma (o sin forma congelada). Con crédito/débito congelado, no.
  if (pedido.formaCobro && pedido.formaCobro !== "cuenta_mp") {
    return NextResponse.json(
      { error: mensajesRechazo(textosDe((await getMarca()).registro)).forma_distinta, motivo: "forma_distinta" },
      { status: 409 },
    );
  }
  /**
   * Cuentas usables, la prevista primero (`candidatasDelPedido`). Acá no hay tarjeta tokenizada: si Mercado
   * Pago rechaza las credenciales de una cuenta (401/403), se prueba la siguiente en el mismo request, sin
   * que el comprador tenga que hacer nada. Cualquier otro error corta (no se repite con otra cuenta).
   */
  const { prevista, candidatas } = await candidatasDelPedido("mercadopago", pedido);
  const usables = candidatas.filter((c) => c.configurada && !c.rechazada).map((c) => c.cuenta);
  if (usables.length === 0) return sinCuenta();
  const marca = await getMarca();
  /**
   * El comprador se va a Mercado Pago: con el lock del pedido se revalidan stock, unidades de campaña y
   * cupón si el pedido ya no reservaba (pago abandonado que se retoma), y se marca `pago_iniciado_en`.
   * Si no alcanza, no se crea la preferencia.
   */
  const inicio = await iniciarPagoPreferencia(pedido.id);
  if (inicio === "no_cobrable") {
    return NextResponse.json(
      { error: "Este pedido ya no se puede pagar en línea.", motivo: "pedido_no_cobrable" },
      { status: 409 },
    );
  }
  if (inicio !== "ok") {
    const t = textosRevalidacion(textosDe(marca.registro));
    return inicio === "cupon_no_vigente"
      ? NextResponse.json({ error: t.cuponNoVigente, motivo: "cupon_no_vigente" }, { status: 409 })
      : NextResponse.json({ error: t.sinStock, motivo: "sin_stock", ids: inicio.sinStock }, { status: 409 });
  }
  for (const cuenta of usables) {
    try {
      const url = await crearPreferencia(
        cuenta,
        armarPreferencia({
          cuenta,
          pedidoId: pedido.id,
          numero: pedido.numero,
          total: pedido.total,
          origen: new URL(req.url).origin,
          // El del pedido (siempre está en el de un invitado); el de la sesión sólo como respaldo de los viejos.
          emailComprador:
            pedido.clienteEmail ?? (principal.tipo === "cuenta" ? (cliente?.email ?? principal.email) : undefined) ?? undefined,
          // El invitado vuelve de Mercado Pago, quizá a otro navegador: su token de compra (del header,
          // nunca del cuerpo) viaja en la URL de retorno. Quien tiene cuenta no lo necesita.
          ...(principal.tipo === "invitado" ? { tokenRetorno: req.headers.get(HEADER_TOKEN_PEDIDO) ?? undefined } : {}),
          marca,
          venceEn: new Date(pedido.creadoEn.getTime() + VENTANA_PAGO_MS),
        }),
      );
      if (cuenta !== prevista) {
        console.warn(`[pagos] preferencia con otra cuenta pedido=${pedido.id} prevista=${prevista} cuenta=${cuenta}`);
      }
      return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      if (esCredencialRechazada(err)) {
        console.error(`[pagos] cuenta_rechazada procesador=mercadopago cuenta=${cuenta} pedido=${pedido.id} status=${err.status}`);
        // Evidencia en el pedido: el cobro con tarjeta tampoco vuelve a probar esta cuenta.
        await registrarCuentaRechazada(pedido.id, "mercadopago", cuenta, prevista, "servidor").catch((e) =>
          console.error("[/api/pagos/mercadopago/preferencia] no se pudo registrar la cuenta rechazada:", e),
        );
        continue;
      }
      console.error("[/api/pagos/mercadopago/preferencia] error:", err);
      break;
    }
  }
  return NextResponse.json(
    { error: await rv("No pudimos habilitar el pago con cuenta de Mercado Pago. Puede pagar con tarjeta.", "No pudimos habilitar el pago con cuenta de Mercado Pago. Podés pagar con tarjeta.") },
    { status: 502 },
  );
}
