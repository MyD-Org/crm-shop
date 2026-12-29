import { headers } from "next/headers";
import Link from "next/link";
import { Button } from "@myd-org/ui";
import { ipDelRequest } from "@/lib/ip-cliente";
import { acuñarTokenCompra, verificarToken } from "@/lib/pedido-token";
import { getPedidoParaLink } from "@/lib/pedidos";
import { permitirAsync } from "@/lib/rate-limit";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";
import { TEXTOS_PAGAR, textosPagar } from "@/lib/pagar-textos";
import { PedidoPendienteInvitado } from "@/components/pagar/PedidoPendienteInvitado";

/**
 * «Pagar su pedido»: el link firmado de los mails al invitado (change `compra-como-invitado`, S3).
 *
 * El link (token de propósito `pago`, ver `pedido-link-pago.ts`) NO se acepta en la API: esta página lo
 * verifica y, si el pedido sigue pendiente de pago en línea, ofrece dos cosas: pagarlo (canjea el link
 * por un token de `compra` de vida corta y enlaza a `/checkout?pedido=<id>&t=<token>`, que retoma el
 * cobro de ESE pedido; el checkout saca `t` de la barra de direcciones y no lo mide) o cancelarlo
 * (`POST /api/pagar/cancelar` con el mismo token del link, con confirmación). Nunca lista pedidos.
 * FUNCIONA CON EL FLAG `compra-invitado` APAGADO: el flag gobierna crear pedidos nuevos, no pagar ni
 * cancelar uno que ya existe.
 *
 * Una sola respuesta para todo lo que no se puede pagar (firma alterada, vencido, pedido inexistente,
 * ajeno, con cuenta, en otro medio): no revela si el pedido existe. «Ya pagado» y «Cancelado» sólo
 * aparecen con un link firmado válido y no muestran el pedido. Sin DNI, CUIT, teléfono ni domicilio.
 * Headers (sin referrer, sin caché, noindex) y exclusión del tracking: `headers-seguridad.ts` y
 * `tracking/url.ts`.
 */
const POR_MINUTO_Y_IP = 20;

/** Con el trato de la marca (`lib/registro.ts`): sólo hace falta al mostrar un aviso. */
async function textos() {
  return textosPagar(textosDe((await getMarca()).registro));
}

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <main className="mx-auto flex w-full max-w-contenido flex-1 flex-col items-center justify-center gap-4 px-4 py-20 text-center">
      <h1 className="font-display text-2xl font-medium text-text">{titulo}</h1>
      <p role="alert" className="max-w-md text-sm text-muted">
        {texto}
      </p>
      <Link href="/catalogo">
        <Button variant="outline">{TEXTOS_PAGAR.verCatalogo}</Button>
      </Link>
    </main>
  );
}

export default async function PagarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  // Límite por IP (nunca por token): un link adivinado a ciegas no se prueba a ritmo de máquina.
  const ip = ipDelRequest(new Request("http://localhost", { headers: await headers() }));
  if (!(await permitirAsync(`pagar:ip:${ip ?? "desconocida"}`, POR_MINUTO_Y_IP, 60_000))) {
    const T = await textos();
    return <Aviso titulo={T.limiteTitulo} texto={T.limite} />;
  }

  const link = verificarToken(token, "pago");
  if (!link.ok) {
    const T = await textos();
    return <Aviso titulo={T.noDisponibleTitulo} texto={T.noDisponible} />;
  }

  const estado = await getPedidoParaLink(link.orderId);
  if (estado === "no_disponible") {
    const T = await textos();
    return <Aviso titulo={T.noDisponibleTitulo} texto={T.noDisponible} />;
  }
  if (estado === "pagado") return <Aviso titulo={TEXTOS_PAGAR.pagadoTitulo} texto={TEXTOS_PAGAR.pagado} />;
  if (estado === "cancelado") {
    const T = await textos();
    return <Aviso titulo={T.canceladoTitulo} texto={T.cancelado} />;
  }

  const { token: tokenCompra } = acuñarTokenCompra(link.orderId);
  const pagarHref = `/checkout?pedido=${encodeURIComponent(link.orderId)}&t=${encodeURIComponent(tokenCompra)}`;
  return <PedidoPendienteInvitado token={token} pagarHref={pagarHref} />;
}
