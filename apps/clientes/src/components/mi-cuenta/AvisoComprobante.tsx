import { Alert } from "@myd-org/ui";
import { textosAvisoComprobante, type AvisoComprobante as TipoAviso } from "@/lib/comprobantes/aviso-card";
import { hrefPedido } from "@/lib/mi-cuenta-nav";
import { textosDe, type Registro } from "@/lib/registro";
import { BotonEnlace } from "./BotonEnlace";
import { QUERY_SUBIR_COMPROBANTE } from "./InformarPagoPedido";

/**
 * Aviso del comprobante de transferencia (card y detalle del pedido). "falta" ofrece cargarlo
 * (detalle con el formulario ya abierto); "en revisión" sólo informa. El DS 0.40 no tiene
 * `Alert tone="info"`: se usa `neutral` hasta que exista. Server-safe: el trato de la marca llega
 * por prop (`registro`, `lib/registro.ts`).
 */
export function AvisoComprobante({
  aviso,
  pedidoId,
  conEnlace = true,
  registro,
}: {
  aviso: TipoAviso;
  pedidoId: string;
  conEnlace?: boolean;
  registro: Registro;
}) {
  const textos = textosAvisoComprobante(textosDe(registro));
  if (aviso === "en_revision") {
    return (
      <Alert tone="neutral">
        <p>{textos.en_revision}</p>
      </Alert>
    );
  }
  return (
    <Alert tone="warning">
      <p>{textos.falta}</p>
      {conEnlace && (
        <div className="mt-3">
          {/* Abre el formulario de una vez (antes llevaba al detalle y había que volver a tocar). */}
          <BotonEnlace size="sm" href={`${hrefPedido(pedidoId)}?${QUERY_SUBIR_COMPROBANTE}#comprobante`}>
            Cargar comprobante
          </BotonEnlace>
        </div>
      )}
    </Alert>
  );
}
