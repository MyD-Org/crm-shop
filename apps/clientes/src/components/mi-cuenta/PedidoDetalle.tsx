import { Badge, Card, Stepper } from "@myd-org/ui";
import type { Order } from "@/data/orders";
import { estadoPedidoPill } from "@/lib/estado-pedido-pill";
import { fmtFecha, fmtPrecio } from "@/lib/format";
import { esPagoEnLinea } from "@/lib/medios-pago";
import { pagoEstadoVista, puedeReintentarPago } from "@/lib/pago-estado-visible";
import { seguimientoPedido } from "@/lib/pedido-seguimiento";
import { puedeCancelarPedido } from "@/lib/pedido-cancelable";
import { CuentaTransferencia } from "@/components/CuentaTransferencia";
import { PedidoContacto } from "@/components/PedidoContacto";
import type { ContactoPedidoVista } from "@/lib/contacto-pedido";
import { cuentaDelPedido } from "@/lib/pedido-cuenta-vista";
import { puedeSubirComprobante, textoPlazoComprobante } from "@/lib/comprobantes/pedido";
import { textosDe, type Registro } from "@/lib/registro";
import { ActualizarPagoPedido } from "./ActualizarPagoPedido";
import { AvisoComprobante } from "./AvisoComprobante";
import { BotonEnlace } from "./BotonEnlace";
import { InformarPagoPedido } from "./InformarPagoPedido";
import { CancelarPedido } from "./CancelarPedido";
import { PedidoAcciones } from "./PedidoAcciones";
import { PedidoLinea } from "./PedidoLinea";
import { SeguimientoEnvio } from "./SeguimientoEnvio";
import { TEXTOS_ENVIO_ZONA, textoEntregaPedido } from "@/lib/envio-zona-textos";

function Fila({ label, valor, fuerte = false }: { label: string; valor: string; fuerte?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className={fuerte ? "font-semibold text-text" : "text-muted"}>{label}</dt>
      <dd className={fuerte ? "text-base font-semibold text-text" : "font-medium text-text"}>{valor}</dd>
    </div>
  );
}

/**
 * Detalle de un pedido: cabecera con una pill, seguimiento (salvo cancelado),
 * entrega, pago, productos con unitario y totales. El envío sólo aparece si
 * tuvo costo. Un pedido pendiente, sin pagar ni facturar, se puede cancelar.
 * El trato de la marca llega por prop (`registro`, `lib/registro.ts`).
 */
export function PedidoDetalle({
  pedido,
  medioPago,
  contacto,
  registro,
}: {
  pedido: Order;
  /** Medio del CRM que eligió el comprador (nombre e instrucciones). */
  medioPago?: { nombre: string; instrucciones: string | null };
  /** Pedido a confirmar por modalidad: plazo de contacto y WhatsApp de la sucursal. */
  contacto?: ContactoPedidoVista | null;
  registro: Registro;
}) {
  const r = textosDe(registro);
  const pill = estadoPedidoPill(pedido);
  const pasos = seguimientoPedido(pedido);
  // "Pago pendiente" sólo se muestra en un pedido que se cobra en línea (Mercado Pago, Payway).
  const estadoPago = pagoEstadoVista(pedido, r);
  const enLinea = esPagoEnLinea(pedido.pagoMetodoSlug ?? "");
  // Con el pago en línea pendiente se consulta al procesador, por si ya se resolvió.
  const consultarPago = enLinea && pedido.estado === "pendiente" && pedido.pagoEstado === "pendiente";
  const puedeReintentar = puedeReintentarPago(pedido);
  // Transferencia pendiente: la cuenta congelada al pedir (sin snapshot, el mensaje neutro).
  const cuentaVisible = cuentaDelPedido(pedido);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="font-display text-xl font-medium tracking-tight text-text">Pedido {pedido.numero}</h2>
        <div className="mt-1 flex items-center justify-between gap-3">
          <p className="text-sm text-muted">{fmtFecha(pedido.fecha)}</p>
          <Badge tone={pill.tone}>{pill.label}</Badge>
        </div>

        {pasos && (
          <div className="mt-5">
            <Stepper ariaLabel={`Seguimiento del pedido ${pedido.numero}`} steps={pasos} size="sm" />
          </div>
        )}
      </Card>

      <div className="flex flex-col gap-4">
        <Card title="Pago">
          <p className="text-sm text-muted">{medioPago?.nombre ?? pedido.metodoPago}</p>
          {medioPago?.instrucciones && pedido.estado === "pendiente" && (
            <p className="mt-1 whitespace-pre-line text-sm text-text">{medioPago.instrucciones}</p>
          )}
          {estadoPago && (
            <div role="status" className="mt-1">
              <p className="text-sm font-semibold text-text">{estadoPago.label}</p>
              {estadoPago.detalle && <p className="mt-1 text-sm text-muted">{estadoPago.detalle}</p>}
            </div>
          )}
          {pedido.aConfirmar && pedido.estado === "pendiente" && (
            <p className="mt-1 text-sm text-text">
              {r(
                "A confirmar: no se realizó ningún cobro. Nos comunicaremos con usted para confirmar el pedido.",
                "A confirmar: no se realizó ningún cobro. Te contactamos para confirmar el pedido.",
              )}
            </p>
          )}
          {pedido.aConfirmar && contacto && (
            <PedidoContacto contacto={contacto} mostrarPlazo={pedido.estado === "pendiente"} className="mt-3" />
          )}
          {consultarPago && <ActualizarPagoPedido pedidoId={pedido.id} />}
          {puedeReintentar && (
            <div className="mt-3">
              <BotonEnlace size="sm" href={`/checkout?pedido=${pedido.id}`}>
                Reintentar el pago
              </BotonEnlace>
            </div>
          )}
          {cuentaVisible.mostrar && (
            <CuentaTransferencia cuenta={cuentaVisible.cuenta} importe={cuentaVisible.cuenta ? pedido.total : undefined} className="mt-3" />
          )}
          {puedeSubirComprobante(pedido) && (
            <div id="comprobante" className="mt-3 scroll-mt-24">
              {/* Con el comprobante ya recibido solo queda el aviso: no se ofrece subir otro. */}
              {pedido.comprobanteInformado ? (
                <AvisoComprobante aviso="en_revision" pedidoId={pedido.id} conEnlace={false} registro={registro} />
              ) : (
                <>
                  <p className="mb-2 text-sm text-muted">{textoPlazoComprobante(r)}</p>
                  <InformarPagoPedido pedido={{ id: pedido.id, numero: pedido.numero, total: pedido.total }} />
                </>
              )}
            </div>
          )}
        </Card>
        <Card title="Entrega">
          <p className="text-sm text-muted">{pedido.metodoEntrega}</p>
          {pedido.entregaDireccion && (
            <p className="mt-1 text-sm text-text">
              {pedido.entregaDireccion}
              {pedido.entregaCiudad ? `, ${pedido.entregaCiudad}` : ""}
            </p>
          )}
          {pedido.envio && (
            <div className="mt-2 text-sm" data-envio-zona="pedido">
              <p className="text-text">{TEXTOS_ENVIO_ZONA.enElDia} · {pedido.envio.zona}</p>
              {textoEntregaPedido(pedido.envio) && <p className="text-muted">{textoEntregaPedido(pedido.envio)}</p>}
              {pedido.envio.avisoFeriados && <p className="text-xs text-muted">{pedido.envio.avisoFeriados}</p>}
            </div>
          )}
          {pedido.transporte && <SeguimientoEnvio transporte={pedido.transporte} />}
        </Card>
      </div>

      <Card title="Productos">
        <ul className="flex flex-col gap-3">
          {pedido.items.map((item) => (
            <PedidoLinea key={item.id} item={item} detalle />
          ))}
        </ul>
        <dl className="mt-4 flex flex-col gap-2 border-t border-border pt-4 text-sm">
          {/* Con cupón, subtotal e impuestos de antes del cupón: la línea del cupón cierra en el total. */}
          <Fila label="Subtotal" valor={fmtPrecio(pedido.cupon?.subtotalAntes ?? pedido.subtotal)} />
          <Fila label="Impuestos" valor={fmtPrecio(pedido.cupon?.ivaAntes ?? pedido.iva)} />
          {pedido.cupon && pedido.cupon.descuento > 0 && (
            <Fila label={pedido.cupon.texto} valor={`−${fmtPrecio(pedido.cupon.descuento)}`} />
          )}
          {pedido.costoEnvio > 0 && <Fila label="Envío" valor={fmtPrecio(pedido.costoEnvio)} />}
          <Fila label="Total" valor={fmtPrecio(pedido.total)} fuerte />
        </dl>
        <PedidoAcciones
          pedidoId={pedido.id}
          items={pedido.items}
          facturaId={pedido.facturaId}
          facturaNumero={pedido.facturaNumero}
          mostrarDetalle={false}
          alPie
          compartir
          extra={puedeCancelarPedido(pedido) ? <CancelarPedido pedidoId={pedido.id} numero={pedido.numero} /> : undefined}
        />
      </Card>
    </div>
  );
}
