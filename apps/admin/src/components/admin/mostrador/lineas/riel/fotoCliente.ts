// La foto que saca el vendedor en lo del cliente (o que le mandan). Queda sólo en este dispositivo: no se
// sube ni se guarda, y se pierde al cerrar el Mostrador.

import { marcasIniciales, resolver, TECHO, type Camara, type Lugar, type Marcas, type Mueble, type P2, type Tamano } from "@/lib/mostrador/foto"

export interface FotoCliente {
  imagen: HTMLCanvasElement
  tamano: Tamano
  marcas: Marcas
  camara: Camara
  /** null hasta que se aceptan las esquinas. */
  lugar: Lugar | null
  muebles: Mueble[]
  /** Cuánta de la luz que ya tenía la foto se deja, de 0 a 1. */
  luz: number
}

/** Alcanza para una tablet y no la hace lenta. */
const LADO = 2000

export async function leerFoto(archivo: Blob): Promise<FotoCliente> {
  const original = await createImageBitmap(archivo)
  const k = Math.min(1, LADO / Math.max(original.width, original.height))
  const tamano = { w: Math.round(original.width * k), h: Math.round(original.height * k) }
  const imagen = lienzo(tamano.w, tamano.h)
  imagen.getContext("2d")!.drawImage(original, 0, 0, tamano.w, tamano.h)
  original.close()
  const marcas = marcasIniciales(tamano)
  return { imagen, tamano, marcas, camara: resolver(marcas, tamano, TECHO.usual), lugar: null, muebles: [], luz: 0.45 }
}

export function lienzo(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas")
  c.width = w
  c.height = h
  return c
}

/** Marca un mueble y mide qué tan oscuro sale en la foto. */
export function muebleDe(f: FotoCliente, borde: P2[], alto: number): Mueble {
  const [xs, ys] = [borde.map((p) => p[0]), borde.map((p) => p[1])]
  const [x, y, w, h] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]
  const chico = lienzo(24, 24).getContext("2d", { willReadFrequently: true })!
  chico.scale(24 / w, 24 / h)
  chico.translate(-x, -y)
  contorno(chico, borde)
  chico.clip()
  chico.drawImage(f.imagen, 0, 0)
  const { data } = chico.getImageData(0, 0, 24, 24)
  let [suma, n] = [0, 0]
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { suma += (0.21 * data[i] + 0.72 * data[i + 1] + 0.07 * data[i + 2]) / 255; n++ }
  const claro = n > 0 ? suma / n : 0.5
  return { id: `mueble-${Date.now()}`, borde, alto, oscuro: Math.min(1, Math.max(0, (0.42 - claro) / 0.27)) }
}

export function contorno(g: CanvasRenderingContext2D, borde: P2[]) {
  g.beginPath()
  borde.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.closePath()
}
