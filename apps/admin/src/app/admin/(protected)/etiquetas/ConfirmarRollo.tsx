"use client"

import { Alert, Button, Dialog } from "@myd-org/ui"
import { lugaresVacios, textoSinEtiqueta, textoVacios } from "@/lib/etiquetas/aviso-impresion"
import { ROLLOS, type Omitido, type TipoEtiqueta } from "@/lib/etiquetas/trabajos"

interface Props {
  tipo: TipoEtiqueta
  abierto: boolean
  etiquetas: number
  /** Productos que quedan sin etiqueta (sin precio en la tienda elegida, etc.): se avisan antes. */
  omitidos?: Omitido[]
  /** Tienda de la que salen los precios (con varias tiendas). */
  tienda?: string | null
  onCancelar: () => void
  onConfirmar: () => void
}

/**
 * Confirmación obligatoria del rollo antes de cada impresión: sin confirmar no se envía nada. Avisa
 * también qué productos quedan sin etiqueta y los lugares vacíos de la última fila u hoja.
 */
export function ConfirmarRollo({ tipo, abierto, etiquetas, omitidos = [], tienda = null, onCancelar, onConfirmar }: Props) {
  const rollo = ROLLOS[tipo]
  const sinEtiqueta = textoSinEtiqueta(omitidos, tienda)
  const vacios = textoVacios(tipo, lugaresVacios(tipo, etiquetas))
  return (
    <Dialog
      open={abierto}
      onOpenChange={(o) => {
        if (!o) onCancelar()
      }}
      title={rollo.titulo}
      description={rollo.detalle}
      footer={
        <>
          <Button variant="secondary" onClick={onCancelar}>
            Cancelar
          </Button>
          <Button onClick={onConfirmar}>Imprimir</Button>
        </>
      }
    >
      <p className="text-sm">
        {etiquetas === 1
          ? "Se va a imprimir 1 etiqueta."
          : `Se van a imprimir ${etiquetas} etiquetas.`}{" "}
        Verifique que el rollo correcto esté cargado antes de continuar.
      </p>
      {sinEtiqueta && (
        <Alert tone="warning">
          <p>{sinEtiqueta}</p>
          <ul className="list-disc pl-5">
            {omitidos.map((o) => (
              <li key={o.alegraId}>
                {o.nombre}: {o.motivo}
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {vacios && <Alert tone="neutral">{vacios}</Alert>}
    </Dialog>
  )
}
