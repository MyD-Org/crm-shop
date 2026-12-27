// Asociar un código de barras a un producto desde el Mostrador (puro, compartido con la pantalla).

import { codigoAsociable } from "./barras"
import { esUuid } from "./pedido"

export type EstadoAlegra = "pendiente" | "ok" | "omitido" | "error"

/** Por qué un código no se cargó en Alegra. */
export type MotivoAlegra = "otro_codigo" | "bulto" | "no_editable" | "no_existe" | "entorno" | "sin_cuenta" | "fallo"

export interface Asociacion {
  /** Quién lo asoció; null si ese usuario ya no existe. */
  por: string | null
  al: string
  alegra: { estado: EstadoAlegra; motivo: MotivoAlegra | null }
}

export interface EntradaAsociar {
  id: string
  codigo: string
  /** null: el código no es de ningún producto. */
  producto: string | null
  /** El producto que abría hasta ahora, o null si no abría ninguno. */
  desde: string | null
}

const esIdProducto = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 100

export function validarEntradaAsociar(body: unknown): EntradaAsociar | null {
  if (!body || typeof body !== "object") return null
  const { id, codigo, producto, desde } = body as Record<string, unknown>
  const c = typeof codigo === "string" ? codigoAsociable(codigo) : null
  if (!esUuid(id) || !c) return null
  if (producto !== null && !esIdProducto(producto)) return null
  if (desde !== null && !esIdProducto(desde)) return null
  if (producto === null && desde === null) return null
  return { id, codigo: c.codigo, producto, desde }
}

const OMITIDO: Record<MotivoAlegra, string> = {
  otro_codigo: "En Alegra este producto conserva otro código de barras.",
  bulto: "Es el código de un bulto cerrado: en Alegra no se carga.",
  no_editable: "Alegra no permite cargar códigos en este producto.",
  no_existe: "El producto ya no está en Alegra.",
  entorno: "En Alegra no se modificó: es un entorno de prueba.",
  sin_cuenta: "No se pudo ingresar a la cuenta de Alegra.",
  fallo: "Alegra no aceptó el cambio.",
}

/** Cómo quedó en Alegra, para mostrar. */
export function textoAlegra({ estado, motivo }: Asociacion["alegra"]): string {
  if (estado === "ok") return "También está actualizado en Alegra."
  if (estado === "pendiente") return "Falta actualizarlo en Alegra: se hace solo."
  return OMITIDO[motivo ?? "fallo"]
}
