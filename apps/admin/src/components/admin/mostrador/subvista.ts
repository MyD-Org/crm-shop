import { useEffect, useRef } from "react"
import { useSearchParams } from "next/navigation"

type Clave = "p" | "cliente"

/**
 * Lo que se abre encima de un pedido: la ficha de un producto (`p`) o elegir el cliente (`cliente`).
 * Va en la dirección para que el botón Atrás del celular vuelva al pedido, y al volver queda en el
 * elemento desde el que se abrió.
 */
export function useSubvista(vista: "pedido" | "caja") {
  const params = useSearchParams()
  const producto = params.get("p")
  const eligiendo = params.has("cliente")
  const abierta = producto !== null || eligiendo
  const abiertaAca = useRef(false)
  const origen = useRef<string | null>(null)

  useEffect(() => {
    if (abierta) {
      document.getElementById(ID_SUBVISTA)?.scrollIntoView({ block: "start" })
      return
    }
    const el = origen.current && document.getElementById(origen.current)
    origen.current = null
    if (!el) return
    el.focus({ preventScroll: true })
    el.scrollIntoView({ block: "center" })
  }, [abierta])

  function abrir(clave: Clave, valor: string, desde: string) {
    abiertaAca.current = true
    origen.current = desde
    window.history.pushState(null, "", `?${new URLSearchParams({ v: vista, [clave]: valor })}`)
  }

  function cerrar() {
    if (abiertaAca.current) {
      abiertaAca.current = false
      return window.history.back()
    }
    window.history.replaceState(null, "", `?v=${vista}`)
  }

  return { producto, eligiendo, abrir, cerrar }
}

/** Id del contenedor de lo que se abre. */
export const ID_SUBVISTA = "mostrador-subvista"
