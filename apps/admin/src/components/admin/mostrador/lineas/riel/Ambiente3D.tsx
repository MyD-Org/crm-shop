"use client"

import { useEffect, useRef } from "react"
import { EscenaRiel, type AvisosRiel, type Cuadro } from "./escena3d"
import { useEscena } from "./useEscena"

interface Ambiente3DProps extends AvisosRiel {
  cuadro: Cuadro
  descripcion: string
}

/** El ambiente en 3D. Todo lo que se puede hacer tocándolo también está en el panel. */
export function Ambiente3D({ cuadro, descripcion, ...avisos }: Ambiente3DProps) {
  const ultimos = useRef<AvisosRiel>(avisos)
  useEffect(() => { ultimos.current = avisos })
  const { lienzo, falla } = useEscena((l) => new EscenaRiel(l, {
    onElegir: (id) => ultimos.current.onElegir(id),
    onArrastrar: (id, tramo, en) => ultimos.current.onArrastrar(id, tramo, en),
    onRiel: (tramo, en) => ultimos.current.onRiel(tramo, en),
  }), cuadro)

  if (falla) return <p className="absolute inset-0 flex items-center justify-center p-10 text-center text-white/75">Este dispositivo no puede mostrar el ambiente en 3D. La lista de materiales funciona igual.</p>
  return <canvas ref={lienzo} role="img" aria-label={descripcion} className="absolute inset-0 h-full w-full touch-none select-none" />
}
