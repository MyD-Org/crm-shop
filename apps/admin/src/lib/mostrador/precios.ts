// Precios del Mostrador (puro): las listas configuradas de la cuenta de Alegra, con IVA. No se
// aplican precios propios de la web (campañas, precio fijo, ajustes): la caja cobra la lista.

import type { ListasMostrador, PapelLista } from "./config"

export interface Precio {
  /** Con IVA, 2 decimales. */
  monto: number
  /** Contra el precio de lista, un decimal. null: no es más barato o no hay precio de lista. */
  descuentoPct: number | null
}

export interface PreciosMostrador {
  lista: number | null
  transferenciaDebito: Precio | null
  efectivo: Precio | null
  mayorista: Precio | null
}

export interface ResultadoPrecios {
  precios: PreciosMostrador
  /** true: no se conoce el IVA del producto y no hay precio que mostrar. */
  sinIva: boolean
}

const redondear = (n: number, decimales: number) => Math.round((n + Number.EPSILON) * 10 ** decimales) / 10 ** decimales

export function armarPrecios(
  espejo: { idPriceList: string; price: number }[],
  listas: ListasMostrador,
  iva: number | null,
): ResultadoPrecios {
  const neto = (papel: PapelLista): number | null => {
    const id = listas[papel]?.id
    const precio = id === undefined ? undefined : espejo.find((p) => String(p.idPriceList) === id)?.price
    return precio !== undefined && Number.isFinite(precio) && precio > 0 ? precio : null
  }
  if (iva === null) {
    return { sinIva: true, precios: { lista: null, transferenciaDebito: null, efectivo: null, mayorista: null } }
  }
  const final = (n: number) => redondear(n * (1 + iva / 100), 2)
  const lista = neto("lista")
  const otro = (papel: PapelLista): Precio | null => {
    const n = neto(papel)
    if (n === null) return null
    return { monto: final(n), descuentoPct: lista !== null && n < lista ? redondear((1 - n / lista) * 100, 1) : null }
  }
  return {
    sinIva: false,
    precios: {
      lista: lista === null ? null : final(lista),
      transferenciaDebito: otro("transferencia_debito"),
      efectivo: otro("efectivo"),
      mayorista: otro("mayorista"),
    },
  }
}
