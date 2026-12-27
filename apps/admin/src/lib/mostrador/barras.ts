// Normalización de códigos de barras del Mostrador (puro). La misma función se usa para lo que
// llega de Alegra (espejo de la cuenta secundaria) y para lo que lee el celular: así se comparan
// iguales. Numérico: EAN-8/13, UPC-A (12, se completa a 13) y 14 dígitos (0 inicial = la unidad;
// 1 a 8 = bulto), siempre con dígito verificador válido. Alfanumérico de 4 a 48 (p. ej. una
// referencia en Code128): en mayúsculas. Lo demás da null: se puede buscar, pero no vale como código.

export interface CodigoBarras {
  codigo: string
  tipo: "unidad" | "bulto" | "texto"
}

const TEXTO = /^(?=.*[A-Z0-9])[A-Z0-9._/+-]{4,48}$/

/** Dígito verificador GS1 (módulo 10): desde la derecha, sin contarlo, pesos 3 y 1 alternados. */
function verificadorValido(digitos: string): boolean {
  let suma = 0
  for (let i = 0; i < digitos.length - 1; i++) {
    suma += Number(digitos[digitos.length - 2 - i]) * (i % 2 === 0 ? 3 : 1)
  }
  return (10 - (suma % 10)) % 10 === Number(digitos[digitos.length - 1])
}

export function normalizarCodigoBarras(texto: string): CodigoBarras | null {
  const valor = texto.trim()
  if (!/^[0-9]+$/.test(valor)) {
    const codigo = valor.toUpperCase()
    return TEXTO.test(codigo) ? { codigo, tipo: "texto" } : null
  }
  if (![8, 12, 13, 14].includes(valor.length) || !verificadorValido(valor)) return null
  if (valor.length === 12) return { codigo: `0${valor}`, tipo: "unidad" }
  if (valor.length !== 14) return { codigo: valor, tipo: "unidad" }
  if (valor[0] === "0") return { codigo: valor.slice(1), tipo: "unidad" }
  return valor[0] === "9" ? null : { codigo: valor, tipo: "bulto" }
}

/**
 * Lo que se puede asociar a un producto desde el Mostrador: además de lo anterior, cualquier código
 * sin espacios que se haya leído (hay fabricantes con numeraciones propias). null: no se puede.
 */
export function codigoAsociable(texto: string): CodigoBarras | null {
  const valor = texto.trim().toUpperCase()
  return normalizarCodigoBarras(valor) ?? (/^(?=.*[A-Z0-9])[!-~]{4,64}$/.test(valor) ? { codigo: valor, tipo: "texto" } : null)
}
