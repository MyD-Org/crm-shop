// Lo que lee la cámara del Mostrador (puro, para probarlo sin cámara). Mismo criterio que el escáner
// del Shop (apps/clientes/src/lib/escaneo.ts): los QR del local son los de las etiquetas del CRM y
// llevan a `<tienda>/producto/<id>`. Se mira el camino y no el dominio: el QR impreso con la dirección
// de una tienda sirve en cualquier entorno.

export type Lectura = { tipo: "producto"; id: string } | { tipo: "codigo"; codigo: string } | { tipo: "invalido" }

const RUTA_PRODUCTO = /^\/producto\/([^/]+)\/?$/
const MAX_CODIGO = 64
const INVALIDO: Lectura = { tipo: "invalido" }

export function interpretarLectura(leido: string): Lectura {
  const texto = leido.trim()
  if (/^https?:\/\//i.test(texto)) {
    try {
      const id = RUTA_PRODUCTO.exec(new URL(texto).pathname)?.[1]
      return id ? { tipo: "producto", id: decodeURIComponent(id) } : INVALIDO
    } catch {
      return INVALIDO
    }
  }
  // Un código no tiene saltos de línea ni es un párrafo: el QR de un contacto o de un wifi no lo es.
  if (!texto || texto.length > MAX_CODIGO || /\s{2,}|[\r\n]/.test(texto) || /^[a-z]+:/i.test(texto)) return INVALIDO
  return { tipo: "codigo", codigo: texto }
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Qué parte del cuadro de la cámara se ve dentro del visor, en píxeles del cuadro. El video cubre
 * `pantalla` recortado (`object-fit: cover`). Se lee sólo eso: en una estantería hay varios códigos
 * a la vista y tiene que ganar el que se apunta. null: todavía no hay imagen.
 */
export function recorteDelVisor(cuadro: { width: number; height: number }, pantalla: Rect, visor: Rect): Rect | null {
  if (!cuadro.width || !cuadro.height || !pantalla.width || !pantalla.height) return null
  const escala = Math.max(pantalla.width / cuadro.width, pantalla.height / cuadro.height)
  const enCuadro = (v: number, inicio: number, lado: number, total: number) => (v - inicio - lado / 2) / escala + total / 2
  const acotar = (v: number, max: number) => Math.round(Math.min(Math.max(v, 0), max))
  const x = acotar(enCuadro(visor.x, pantalla.x, pantalla.width, cuadro.width), cuadro.width)
  const y = acotar(enCuadro(visor.y, pantalla.y, pantalla.height, cuadro.height), cuadro.height)
  const x2 = acotar(enCuadro(visor.x + visor.width, pantalla.x, pantalla.width, cuadro.width), cuadro.width)
  const y2 = acotar(enCuadro(visor.y + visor.height, pantalla.y, pantalla.height, cuadro.height), cuadro.height)
  return x2 > x && y2 > y ? { x, y, width: x2 - x, height: y2 - y } : null
}

const RUTA_MOSTRADOR = /^\/admin\/mostrador(\/|$)/

/**
 * El permiso de cámara (`Permissions-Policy`) queda fijado por la página con la que se cargó el
 * documento: si se entró al CRM por otra sección, hay que volver a cargar para poder usarla.
 */
export function cargadoConCamara(urlDeCarga: string | undefined): boolean {
  if (!urlDeCarga) return true
  try {
    return RUTA_MOSTRADOR.test(new URL(urlDeCarga).pathname)
  } catch {
    return true
  }
}
