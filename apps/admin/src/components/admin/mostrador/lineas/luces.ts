// Qué luces de cada escena están encendidas y de qué color. Se acuerda de cada escena al ir y volver.

import { useMemo, useState } from "react"
import type { Escena } from "@/lib/mostrador/lineas"
import { tinteBlanco, type EstadoLuz } from "./motorLuz"

interface Tablero {
  apagadas: string[]
  /** Zona → color elegido. */
  colores: Record<string, string>
  nivel: number
  kelvin: number | null
}

const DE_ENTRADA: Tablero = { apagadas: [], colores: {}, nivel: 1, kelvin: null }

export function useLuces(escena: Escena) {
  const [tableros, setTableros] = useState<Record<string, Tablero>>({})
  const t = tableros[escena.id] ?? DE_ENTRADA
  const cambiar = (f: (t: Tablero) => Tablero) => setTableros((todos) => ({ ...todos, [escena.id]: f(todos[escena.id] ?? DE_ENTRADA) }))

  const ids = escena.luces.map((z) => z.id)
  const prendida = (id: string) => !t.apagadas.includes(id)
  const algunaPrendida = ids.some(prendida)

  const estados = useMemo<EstadoLuz[]>(() => {
    const zonas = escena.luces.map((z): EstadoLuz => {
      const elegido = t.colores[z.id]
      const c = elegido === undefined || elegido === z.color ? undefined : z.colores?.find((x) => x.id === elegido)
      return { fuerza: t.apagadas.includes(z.id) ? 0 : t.nivel, color: c?.muestra ?? null }
    })
    // Lo que no es de ninguna zona acompaña a la más encendida.
    return [...zonas, { fuerza: Math.max(0, ...zonas.map((z) => z.fuerza)), color: null }]
  }, [escena, t])

  const kelvin = t.kelvin ?? escena.tono?.inicial ?? null
  const blanco = useMemo<[number, number, number]>(
    () => (escena.tono && kelvin !== null ? tinteBlanco(kelvin, escena.tono.inicial) : [1, 1, 1]),
    [escena, kelvin],
  )

  return {
    estados,
    blanco,
    kelvin,
    nivel: t.nivel,
    prendida,
    algunaPrendida,
    color: (id: string) => t.colores[id] ?? escena.luces.find((z) => z.id === id)?.color ?? null,
    alternar: (id: string) =>
      cambiar((x) => ({ ...x, apagadas: x.apagadas.includes(id) ? x.apagadas.filter((o) => o !== id) : [...x.apagadas, id] })),
    todas: (prender: boolean) => cambiar((x) => ({ ...x, apagadas: prender ? [] : ids })),
    /** Elegir un color también la enciende. */
    pintar: (id: string, color: string) =>
      cambiar((x) => ({ ...x, apagadas: x.apagadas.filter((o) => o !== id), colores: { ...x.colores, [id]: color } })),
    intensidad: (nivel: number) => cambiar((x) => ({ ...x, nivel })),
    temperatura: (k: number) => cambiar((x) => ({ ...x, kelvin: k })),
  }
}

export type Luces = ReturnType<typeof useLuces>
