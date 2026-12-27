import { Alert, Button } from "@myd-org/ui"

interface AvisoFallaProps {
  motivo: "sesion" | "no_existe" | "error"
  noExiste: string
  /** Lo que se quiso consultar. */
  que?: string
  onReintentar: () => void
}

export function AvisoFalla({ motivo, noExiste, que = "los productos", onReintentar }: AvisoFallaProps) {
  if (motivo === "no_existe") return <Alert tone="warning">{noExiste}</Alert>
  if (motivo === "sesion") {
    return (
      <Alert tone="warning">
        La sesión venció. <a href="/admin/login" className="underline">Ingrese nuevamente</a> para seguir consultando.
      </Alert>
    )
  }
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert tone="danger">No pudimos consultar {que}. Revise la conexión e inténtelo nuevamente.</Alert>
      <Button variant="secondary" onClick={onReintentar}>Reintentar</Button>
    </div>
  )
}
