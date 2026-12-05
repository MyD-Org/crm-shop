/**
 * Enlace `https://wa.me/<número internacional>` para escribirle por WhatsApp al cliente de un pedido.
 *
 * El cliente tipea el teléfono como le sale ("11 5976-9264", "011 15 5976 9264", "+54 9 223 …").
 * wa.me necesita el número internacional sin signos; para un celular argentino es 54 + 9 + código
 * de área (sin 0) + número (sin 15). Devuelve null si no se puede armar un número confiable, para
 * mostrar el teléfono como texto en vez de un enlace que abre otra conversación.
 */
export function whatsappClienteLink(telefono: string | null | undefined): string | null {
  const crudo = (telefono ?? "").trim()
  let digitos = crudo.replace(/\D/g, "")
  if (!digitos) return null

  if (digitos.startsWith("00")) digitos = digitos.slice(2)
  const internacional = crudo.startsWith("+") || crudo.startsWith("00")

  let nacional: string
  if (digitos.startsWith("54") && (internacional || digitos.length >= 12)) {
    nacional = digitos.slice(2)
    if (nacional.startsWith("9")) nacional = nacional.slice(1)
  } else if (internacional) {
    // Número de otro país: se usa tal cual lo cargó.
    return digitos.length >= 8 ? `https://wa.me/${digitos}` : null
  } else {
    nacional = digitos
  }

  if (nacional.startsWith("0")) nacional = nacional.slice(1)
  // "15" del celular después del código de área (2 a 4 dígitos): 12 dígitos en total.
  if (nacional.length === 12) {
    const area = [2, 3, 4].find((n) => nacional.slice(n, n + 2) === "15")
    if (area !== undefined) nacional = nacional.slice(0, area) + nacional.slice(area + 2)
  }

  return nacional.length === 10 ? `https://wa.me/549${nacional}` : null
}
