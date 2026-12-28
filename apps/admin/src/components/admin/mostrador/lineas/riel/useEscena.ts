import { useEffect, useRef, useState } from "react"

interface Escena<C> {
  pintar: (c: C) => void
  medir: () => void
  dispose: () => void
}

/** Une un lienzo con una escena 3D: la crea, la acomoda al tamaño, le pasa cada cuadro y la libera. */
export function useEscena<C>(crear: (l: HTMLCanvasElement) => Escena<C>, cuadro: C) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const escena = useRef<Escena<C> | null>(null)
  const alCrear = useRef(crear)
  const [falla, setFalla] = useState(false)

  useEffect(() => {
    const l = lienzo.current!
    let e: Escena<C>
    try {
      e = alCrear.current(l)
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
  return { lienzo, falla }
}
