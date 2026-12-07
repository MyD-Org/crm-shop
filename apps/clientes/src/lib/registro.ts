/**
 * Trato de la tienda con el cliente: "vos" o "usted", por marca (CLAUDE.md raíz, «Registro por
 * marca»). Parte PURA: la importan el servidor, los componentes cliente y los mails.
 *
 * Cómo se escribe un texto con trato:
 *  - Si se puede decir sin tratamiento («Agregar al carrito», «Retiro hoy en el local»), va UNA
 *    sola versión, neutra, igual para todas las marcas. Es lo preferido.
 *  - Si el trato importa, las dos versiones juntas: `r("Ingrese su email", "Ingresá tu email")`.
 *    Siempre usted primero y vos después, en el mismo llamado (así se lee la pantalla en el código
 *    y la guarda `sin-voseo` sabe que el voseo está acompañado).
 *
 * Servidor: `textosDe(marca.registro)` o `elegirRegistro(registro, usted, vos)`.
 * Cliente: `const r = useRegistro()` (MarcaProvider) y `r("…", "…")`.
 */

export type Registro = "usted" | "vos";

export const REGISTROS: readonly Registro[] = ["usted", "vos"];

export function esRegistro(v: unknown): v is Registro {
  return v === "usted" || v === "vos";
}

/** El texto que corresponde al trato. Usted primero, vos después. */
export function elegirRegistro(registro: Registro, usted: string, vos: string): string {
  return registro === "vos" ? vos : usted;
}

/** Función `r(usted, vos)` atada a un trato, para no repetir el registro en cada texto. */
export type ElegirTexto = (usted: string, vos: string) => string;

export function textosDe(registro: Registro): ElegirTexto {
  return (usted, vos) => elegirRegistro(registro, usted, vos);
}

/**
 * Trato por defecto de una marca sin elección guardada: la tienda de la base "central" (Luz
 * Atlántica) trata de vos; una tienda genérica (otra empresa) sigue de usted, que era la regla
 * de antes.
 */
export function registroPorDefecto(base: "central" | "generica"): Registro {
  return base === "central" ? "vos" : "usted";
}
