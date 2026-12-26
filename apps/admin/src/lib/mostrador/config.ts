// Configuración del Mostrador (puro): los papeles que puede cumplir una lista de precios de Alegra y
// la validación de lo que manda la pantalla. Sin I/O: lo usan el servidor, el schema y la tarjeta.

export const PAPELES_LISTA = ["lista", "transferencia_debito", "efectivo", "mayorista"] as const

export type PapelLista = (typeof PAPELES_LISTA)[number]

export const ROTULO_PAPEL: Record<PapelLista, string> = {
  lista: "Precio de lista",
  transferencia_debito: "Transferencia o débito",
  efectivo: "Efectivo",
  mayorista: "Mayorista",
}

/** Lista de precios de Alegra: id en la cuenta y nombre al momento de guardar. */
export interface ListaElegida {
  id: string
  nombre: string
}

export type ListasMostrador = { lista: ListaElegida } & Partial<Record<Exclude<PapelLista, "lista">, ListaElegida>>

export interface EntradaConfig {
  activo: boolean
  ids: { lista: string } & Partial<Record<Exclude<PapelLista, "lista">, string>>
}

export type EntradaValidada = { ok: true; valor: EntradaConfig } | { ok: false; campo: string; error: string }

/** Cuerpo: `{ activo, listas: { lista, transferencia_debito?, efectivo?, mayorista? } }` (ids). */
export function validarEntradaConfig(body: unknown): EntradaValidada {
  const datos = body && typeof body === "object" ? (body as { activo?: unknown; listas?: unknown }) : null
  if (!datos || typeof datos.activo !== "boolean" || !datos.listas || typeof datos.listas !== "object") {
    return { ok: false, campo: "body", error: "Los datos enviados no son válidos." }
  }
  const listas = datos.listas as Record<string, unknown>
  const ids: Partial<Record<PapelLista, string>> = {}
  for (const papel of PAPELES_LISTA) {
    const v = listas[papel]
    if (v === undefined || v === null || v === "") continue
    if (typeof v !== "string") return { ok: false, campo: papel, error: "Seleccione una lista válida." }
    ids[papel] = v
  }
  if (!ids.lista) return { ok: false, campo: "lista", error: "Seleccione la lista del precio de lista." }
  return { ok: true, valor: { activo: datos.activo, ids: ids as EntradaConfig["ids"] } }
}
