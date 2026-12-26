import { code128bLargo } from "@/lib/etiquetas/code128"

const MARGEN = 10
const PUNTO = 2

/** Code128 en pantalla, para leerlo con el lector de la caja. Fondo blanco siempre: si no, no se lee. */
export function CodigoBarras({ codigo }: { codigo: string }) {
  const patron = code128bLargo(codigo)
  if (!patron) return <p className="text-sm">Este código no se puede mostrar como código de barras.</p>
  const anchos = [...patron].map(Number)
  const barras: { x: number; w: number }[] = []
  let x = MARGEN
  anchos.forEach((w, i) => {
    if (i % 2 === 0) barras.push({ x, w })
    x += w
  })
  const ancho = x + MARGEN
  return (
    <figure className="flex flex-col items-center gap-1 rounded-lg bg-white p-3" style={{ border: "1px solid var(--border)", color: "#000" }}>
      <svg
        role="img"
        aria-label={`Código de barras ${codigo}`}
        viewBox={`0 0 ${ancho} 40`}
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        style={{ width: ancho * PUNTO, maxWidth: "100%", height: 84 }}
      >
        {barras.map((b) => <rect key={b.x} x={b.x} y={0} width={b.w} height={40} fill="#000" />)}
      </svg>
      <figcaption className="font-mono text-sm">{codigo}</figcaption>
    </figure>
  )
}
