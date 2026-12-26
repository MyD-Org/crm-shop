// Cómo se escriben en la ficha del Mostrador las características y la descripción (puro).

import { formatNombreProducto } from "@/lib/formato-nombre"

export interface Dato {
  etiqueta: string
  valor: string
}

const VALORES: Readonly<Record<string, string>> = {
  din: "Riel DIN", calido: "Cálido", ambar: "Ámbar", marron: "Marrón", rgb: "RGB", rgbw: "RGBW", si: "Sí",
}
const EN_MAYUSCULA = new Set(["curva", "zocalo"])
/** Unidades de la etiqueta que no se escriben al lado del número. */
const SIN_UNIDAD = new Set(["Ra"])

const primeraMayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** «Corriente (A)» + «20» → «Corriente» + «20 A». */
export function datoTecnico({ clave, etiqueta, valor }: { clave: string; etiqueta: string; valor: string }): Dato {
  if (clave === "ip") return { etiqueta: "Protección", valor: `IP${valor}` }
  const m = /^(.*) \(([^)]+)\)$/.exec(etiqueta)
  const nombre = m ? m[1] : etiqueta
  let texto = valor
  if (EN_MAYUSCULA.has(clave)) texto = valor.toUpperCase()
  else if (clave === "medidas_mm") texto = valor.replace(/x/gi, " × ")
  else if (/^\d{5,}$/.test(valor)) texto = Number(valor).toLocaleString("es-AR")
  else if (/^\p{L}/u.test(valor)) texto = Object.hasOwn(VALORES, valor) ? VALORES[valor] : primeraMayuscula(valor)
  const unidad = m && !SIN_UNIDAD.has(m[2]) ? m[2] : null
  if (unidad === null) return { etiqueta: nombre, valor: texto }
  return { etiqueta: nombre, valor: unidad === "°" ? `${texto}°` : `${texto} ${unidad}` }
}

export type Bloque =
  | { tipo: "parrafo"; texto: string }
  | { tipo: "puntos"; items: string[] }
  | { tipo: "datos"; filas: Dato[] }

const VINETA = /^[-•✔*]\s+/
const SEPARADOR = /\s+-\s+/
const DATO = /^([^:]{2,40}):\s+(.{1,80})$/

/** «A - B - C» en un solo renglón es una lista escrita de corrido; un único guion puede ser un rango. */
function renglones(linea: string): { texto: string; vineta: boolean }[] {
  const vineta = VINETA.test(linea)
  const limpia = linea.replace(VINETA, "").replace(/\s+-$/, "")
  const partes = limpia.split(SEPARADOR).filter(Boolean)
  if (partes.length >= 3) return partes.map((texto) => ({ texto, vineta: true }))
  return limpia ? [{ texto: limpia, vineta }] : []
}

/** El formato oración baja las letras sueltas: «CURVA C» quedaba «Curva c». */
const conLetraDeCurva = (s: string) =>
  s.replace(/\b(curva|clase) ([a-z])(?![\p{L}\p{N}])/giu, (_, palabra, letra) => `${palabra} ${letra.toUpperCase()}`)

/** La descripción de Alegra o de la tienda, partida en párrafos, listas y tablas «dato: valor». */
export function bloquesDescripcion(descripcion: string, marca?: string | null): Bloque[] {
  const bloques: Bloque[] = []
  for (const linea of descripcion.split("\n").map((l) => l.trim()).filter(Boolean)) {
    for (const { texto: crudo, vineta } of renglones(linea)) {
      const texto = conLetraDeCurva(formatNombreProducto(crudo, marca))
      const ultimo = bloques.at(-1)
      const dato = DATO.exec(texto)
      if (dato) {
        const fila = { etiqueta: primeraMayuscula(dato[1].trim()), valor: primeraMayuscula(dato[2].replace(/\.$/, "")) }
        if (ultimo?.tipo === "datos") ultimo.filas.push(fila)
        else bloques.push({ tipo: "datos", filas: [fila] })
      } else if (vineta) {
        const item = primeraMayuscula(texto)
        if (ultimo?.tipo === "puntos") ultimo.items.push(item)
        else bloques.push({ tipo: "puntos", items: [item] })
      } else {
        bloques.push({ tipo: "parrafo", texto })
      }
    }
  }
  return bloques
}
