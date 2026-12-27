import { Fragment } from "react"
import { avisoAlegra, detalleCliente, type ClienteMostrador } from "@/lib/mostrador/clientes"

/** Nombre y datos de un cliente. Cada dato se mantiene en una sola línea: un CUIT partido no se lee. */
export function DatosCliente({ c }: { c: ClienteMostrador }) {
  const detalle = detalleCliente(c)
  const aviso = avisoAlegra(c.alegra)
  return (
    <span className="flex min-w-0 flex-col">
      <span className="font-medium leading-snug break-words">{c.nombre}</span>
      {detalle.length > 0 && (
        <span className="text-sm" style={{ color: "var(--ink-soft)" }}>
          {detalle.map((d, i) => <Fragment key={i}>{i > 0 && " · "}<span className="whitespace-nowrap">{d}</span></Fragment>)}
        </span>
      )}
      {aviso && <span className="text-sm" style={{ color: "var(--amber)" }}>{aviso}</span>}
    </span>
  )
}
