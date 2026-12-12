import { NextResponse } from "next/server";
import { resolverPrincipal } from "@/lib/invitado-respuesta";
import { procesadorDeMedio } from "@/lib/medios-pago";
import { getPedidoParaPago } from "@/lib/pedidos";
import { cuentaParaCobrar } from "@/lib/pagos/cuentas-sucursales";
import { paywayConfigPublica } from "@/lib/pagos/payway";
import { getMarca } from "@/lib/marca";
import { elegirRegistro } from "@/lib/registro";

/**
 * Trato de la marca (`lib/registro.ts`) en los mensajes que ve el comprador: `await rv(usted, vos)`.
 * Se lee recién al responder (la marca está cacheada).
 */
async function rv(usted: string, vos: string): Promise<string> {
  return elegirRegistro((await getMarca()).registro, usted, vos);
}

const SIN_CACHE = { "Cache-Control": "no-store" };

/**
 * GET /api/pagos/payway-config?pedido=<id> — lo que el formulario de tarjeta necesita para tokenizar en
 * el navegador con la cuenta de Payway que cobra ESE pedido (la de su sucursal): la cuenta, su API key
 * PÚBLICA (sirve sólo para crear tokens) y la base de la API.
 *
 * Sale del servidor en cada request en vez de una variable `NEXT_PUBLIC_*`: no exige otra variable ni
 * un rebuild al rotarla. Pide sesión y que el pedido sea de quien consulta (un pedido ajeno es 404, sin
 * revelar nada). Nunca devuelve la key privada. El invitado la pide con el token de ESE pedido
 * (`X-Pedido-Token`).
 */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("pedido")?.trim().slice(0, 60) ?? "";
  const r = await resolverPrincipal(req, id || null, SIN_CACHE);
  if ("respuesta" in r) return r.respuesta;
  const noEncontrado = () =>
    NextResponse.json({ error: "No encontramos ese pedido." }, { status: 404, headers: SIN_CACHE });
  if (!id) return noEncontrado();

  const pedido = await getPedidoParaPago(id, r.principal.dueno);
  if (!pedido || procesadorDeMedio(pedido.pagoMetodo) !== "payway") return noEncontrado();

  const elegida = await cuentaParaCobrar("payway", pedido);
  const config = elegida.ok ? paywayConfigPublica(elegida.cuenta) : null;
  if (!config) {
    return NextResponse.json(
      { error: await rv("Los pagos en línea no están disponibles en este momento. Un asesor coordinará el pago con usted.", "Los pagos en línea no están disponibles en este momento. Un asesor coordina el pago con vos.") },
      { status: 409, headers: SIN_CACHE },
    );
  }
  return NextResponse.json(config, { headers: SIN_CACHE });
}
