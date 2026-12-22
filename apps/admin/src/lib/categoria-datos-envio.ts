import { validarDatosEnvioManual } from "@/lib/catalogo-datos-envio"

// Peso y medidas típicos por categoría (tabla `categoria_datos_envio`, 0122). Módulo puro: validación y
// herencia. El Shop aplica la misma regla de herencia al cotizar (apps/clientes/src/lib/envios/datos-producto.ts).

/** Unidad de venta EMBALADA. Los cuatro datos van siempre juntos: medio juego no sirve para cotizar. */
export interface ValoresTipicos {
  pesoKg: number
  altoCm: number
  anchoCm: number
  largoCm: number
}

export interface CategoriaArbol {
  id: string
  parentId: string | null
  nombre: string
}

/** Tope de saltos al subir por el árbol: corta un ciclo por datos corruptos. */
const MAX_NIVELES = 10

export function validarValoresTipicos(
  body: unknown,
): { ok: true; valores: ValoresTipicos } | { ok: false; error: string; campo: string } {
  const v = validarDatosEnvioManual(body)
  if (!v.ok) return v
  const { pesoKg, altoCm, anchoCm, largoCm } = v.datos
  if (pesoKg === null || altoCm === null || anchoCm === null || largoCm === null) {
    return { ok: false, error: "Indique el peso y las tres medidas.", campo: pesoKg === null ? "pesoKg" : "medidas" }
  }
  return { ok: true, valores: { pesoKg, altoCm, anchoCm, largoCm } }
}

/** Ascendientes de una categoría, de la más cercana a la raíz. */
export function ascendientes(id: string, porId: Map<string, CategoriaArbol>): CategoriaArbol[] {
  const out: CategoriaArbol[] = []
  let actual = porId.get(id)
  for (let i = 0; i < MAX_NIVELES && actual?.parentId; i++) {
    actual = porId.get(actual.parentId)
    if (!actual) break
    out.push(actual)
  }
  return out
}

/** Categoría de la que hereda (la ascendiente más cercana con valores); null si ninguna tiene. */
export function heredaDe(id: string, porId: Map<string, CategoriaArbol>, conValores: ReadonlySet<string>): CategoriaArbol | null {
  return ascendientes(id, porId).find((c) => conValores.has(c.id)) ?? null
}
