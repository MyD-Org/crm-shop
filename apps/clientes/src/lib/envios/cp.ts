/**
 * Código postal de 4 dígitos a partir de lo que escriba el comprador: "7600", "B7600", o el CPA completo
 * "B7600ABC". null = no es un código postal argentino. Puro: lo usan el navegador y el servidor.
 */
export function cp4(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^[A-Z]?([1-9]\d{3})(?:[A-Z]{3})?$/.exec(v.toUpperCase().replace(/\s+/g, ""));
  return m ? m[1] : null;
}
