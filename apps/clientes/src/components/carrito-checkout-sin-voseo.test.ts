import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { REGISTRO as REGISTRO_COMUN, infracciones as infraccionesDe } from "@/test/registro-usted";

/**
 * Guarda estática del registro (CLAUDE.md raíz, «Registro por marca») para el carrito, el checkout
 * y el pago: los textos que ve quien compra. El voseo sólo vale acompañado de su versión de usted,
 * dentro de `r(…)` / `elegirRegistro(…)` o como valor de una clave `vos:` (`test/registro-usted.ts`);
 * un voseo suelto le hablaría de vos a una tienda que trata de usted.
 */

const SRC = fileURLToPath(new URL("..", import.meta.url));

const ARCHIVOS = [
  "components/CarritoClient.tsx",
  "components/CartPreview.tsx",
  "components/CheckoutClient.tsx",
  "components/PagoMercadoPago.tsx",
  "components/PagoPayway.tsx",
  "components/PagoNave.tsx",
  "lib/pagos/cobro-redireccion.ts",
  "lib/pagos/payway-tarjeta.ts",
  "lib/pagos/payway-token.ts",
  "lib/pagos/payway-cobro-cliente.ts",
  "components/BotonCompartirLista.tsx",
  "components/mi-cuenta/PedidoAcciones.tsx",
  "lib/pedido-compartir.ts",
  "components/carrito/CargarCompartido.tsx",
  "components/favoritos/FavoritosCompartidosLista.tsx",
  "components/favoritos/ProductoFavCard.tsx",
  "components/mi-cuenta/FavoritosLista.tsx",
  "context/FavoritosContext.tsx",
  "lib/favoritos-cliente.ts",
  "lib/favoritos-compartidos.ts",
  "lib/favoritos-compartidos-datos.ts",
  "app/favoritos/compartido/page.tsx",
  "app/favoritos/compartido/loading.tsx",
  "app/api/mi-cuenta/favoritos/lote/route.ts",
  "app/carrito/compartido/page.tsx",
  "app/carrito/compartido/loading.tsx",
  "hooks/useCotizacion.ts",
  "components/CapturaCupon.tsx",
  "components/checkout/CampoCupon.tsx",
  "components/checkout/LineaCupon.tsx",
  "components/checkout/CardOpcionPago.tsx",
  "lib/cupones/ui.ts",
  "lib/cupones/mensajes.ts",
  "lib/pagos/tipos.ts",
  "lib/cuotas-textos.ts",
  "lib/checkout-cuotas-cliente.ts",
  "components/PrecioMedio.tsx",
  "lib/metas-carrito.ts",
  "components/carrito/MetasCarrito.tsx",
  "components/carrito/TextoConEnfasis.tsx",
  "lib/envio.ts",
  "lib/invitado-textos.ts",
  "lib/invitado-form.ts",
  "components/FormularioInvitado.tsx",
  "components/TurnstileWidget.tsx",
  "components/BarraCarritoMobile.tsx",
  "components/PagoCuentaMercadoPago.tsx",
  "components/PagoEnConfirmacion.tsx",
  "components/PagoMercadoPagoAvisos.tsx",
  "components/CuentaTransferencia.tsx",
  "components/FacturacionForm.tsx",
  "components/PedidoContacto.tsx",
  "components/DireccionAutocomplete.tsx",
  "components/AvisoInvitado.tsx",
  "components/CrearCuentaCta.tsx",
  "components/carrito/FilaEnvioZona.tsx",
  "components/checkout/EnvioZona.tsx",
  "components/checkout/MetaCuotas.tsx",
  "components/checkout/SelectorCuotas.tsx",
  "components/checkout/CompletarFacturacionForm.tsx",
  "components/checkout/CompletarFacturacionDialog.tsx",
  "lib/envio-zona-textos.ts",
  "lib/opciones-pago.ts",
  "lib/invitado-mensajes.ts",
  "lib/invitado-guarda.ts",
  "lib/invitado-respuesta.ts",
  "lib/pagar-textos.ts",
  "lib/carrito-cliente.ts",
  "lib/cuotas-formulario.ts",
  "lib/pagos/cobrar.ts",
  "lib/pagos/sondeo-pago.ts",
  "lib/pagos/cuenta-rechazada-cliente.ts",
  "lib/pagos/opcion-cobro-guard.ts",
  "lib/pagos/estado-pago-pedido.ts",
  "app/pagar/[token]/page.tsx",
  "app/carrito/loading.tsx",
  "app/api/pedidos/route.ts",
  "app/api/pedidos/[id]/medio/route.ts",
  "app/api/pedidos/[id]/cuotas/route.ts",
  "app/api/pedidos/[id]/cancelar/route.ts",
  "app/api/pedidos/[id]/avisos/route.ts",
  "app/api/pedidos/[id]/pago/route.ts",
  "app/api/pedidos/pendiente/route.ts",
  "app/api/pagos/mercadopago/preferencia/route.ts",
  "app/api/pagos/cuenta-rechazada/route.ts",
  "app/api/pagos/payway-config/route.ts",
  "app/api/carrito/cotizar/route.ts",
  "app/api/geocode/route.ts",
  "app/api/ubicacion/route.ts",
  "app/api/ubicacion/coordenadas/route.ts",
  "app/api/ubicacion/localidades/route.ts",
  "lib/ubicacion.ts",
];

// Los verbos de voseo que ya aparecieron en estas pantallas, además de los de la regla común.
const REGISTRO = new RegExp(
  `${REGISTRO_COMUN.source}|\\b(?:querés|pagás|pagá|retirás|recargá|completá|llamá|llamalos|usá|esperá|intentá|volvé|pedí)\\b`,
  "i",
);

const infracciones = (texto: string) => infraccionesDe(texto, REGISTRO);

describe("carrito, checkout y pago: sin voseo suelto", () => {
  it.each(ARCHIVOS)("%s no tiene voseo suelto", (archivo) => {
    expect(infracciones(readFileSync(join(SRC, archivo), "utf8"))).toEqual([]);
  });

  it("la guarda detecta voseo", () => {
    expect(infracciones('const t = "Retirás en el local o lo coordinamos con vos";')).not.toEqual([]);
    expect(infracciones("<p>Revise sus datos</p>")).toEqual([]);
    expect(infracciones('r("Revise sus datos", "Revisá tus datos")')).toEqual([]);
    expect(infracciones('const t = "Completá tus datos";')).not.toEqual([]);
  });
});
