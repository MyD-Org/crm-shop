/** Quien se desplaza en el CRM es un contenedor, no la ventana. null: la ventana. */
export function contenedorDe(el: Element | null): Element | null {
  for (let e = el?.parentElement ?? null; e; e = e.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return e
  }
  return null
}
