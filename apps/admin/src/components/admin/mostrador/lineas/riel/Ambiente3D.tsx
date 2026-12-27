"use client"

import { useEffect, useRef, useState } from "react"
import { EscenaRiel, type AvisosRiel, type Cuadro } from "./escena3d"

interface Ambiente3DProps extends AvisosRiel {
  cuadro: Cuadro
  descripcion: string
}

/** El ambiente en 3D. Todo lo que se puede hacer tocándolo también está en el panel. */
export function Ambiente3D({ cuadro, descripcion, ...avisos }: Ambiente3DProps) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const escena = useRef<EscenaRiel | null>(null)
  const ultimos = useRef<AvisosRiel>(avisos)
  const [falla, setFalla] = useState(false)

  useEffect(() => { ultimos.current = avisos })

  useEffect(() => {
    const l = lienzo.current!
    let e: EscenaRiel
    try {
      e = new EscenaRiel(l, {
        onElegir: (id) => ultimos.current.onElegir(id),
        onArrastrar: (id, tramo, en) => ultimos.current.onArrastrar(id, tramo, en),
        onRiel: (tramo, en) => ultimos.current.onRiel(tramo, en),
      })
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sólo se sabe al pedirle el 3D al dispositivo
      setFalla(true)
      return
    }
    escena.current = e
    const medidas = new ResizeObserver(() => e.medir())
    medidas.observe(l)
    return () => {
      medidas.disconnect()
      e.dispose()
      escena.current = null
    }
  }, [])

  useEffect(() => { escena.current?.pintar(cuadro) }, [cuadro])

  if (falla) return <p className="absolute inset-0 flex items-center justify-center p-10 text-center text-white/75">Este dispositivo no puede mostrar el ambiente en 3D. La lista de materiales funciona igual.</p>
  return <canvas ref={lienzo} role="img" aria-label={descripcion} className="absolute inset-0 h-full w-full touch-none select-none" />
}
