// Separa «Av. Ejemplo 1234, piso 2» en calle y altura para precargar el despacho. Es una AYUDA: el operador
// ve y corrige el resultado antes de cargar. Ante la duda deja la altura vacía. Módulo puro.

const RESTO = /\s*(?:,|;|\s[-–]\s|\b(?:piso|p\.|depto|dpto|departamento|dto|unidad|uf|entre|esq|esquina)(?=[\s.\d]|$)).*$/i
/** «Calle 12», «Ruta 88»: el número es el nombre, no la altura. */
const SOLO_TIPO = /^(?:calle|c\.|av\.?|avda\.?|avenida|diagonal|diag\.?|ruta(?: (?:nacional|provincial))?|pasaje|pje\.?|km\.?)$/i

export function separarDireccion(direccion: string | null | undefined): { calle: string; altura: string } {
  const limpia = (direccion ?? "").replace(/\s+/g, " ").trim()
  const base = limpia.replace(RESTO, "").trim() || limpia
  const m = /^(.*?\S)\s+(?:n(?:ro|[°º])?\.?\s*)?(\d{1,6})$/i.exec(base)
  if (!m || SOLO_TIPO.test(m[1])) return { calle: base, altura: "" }
  return { calle: m[1], altura: m[2] }
}
