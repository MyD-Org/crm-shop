/**
 * Hosts de la API MiCorreo de Correo Argentino por entorno: la ALLOWLIST. Viven en código y nunca salen de una
 * variable ni de una respuesta. Fuente: «Correo Argentino - API MiCorreo» (documento oficial, 2026-05-18).
 */
import type { EntornoCorreo } from "./credenciales";

export const BASES_CORREO: Readonly<Record<EntornoCorreo, string>> = {
  test: "https://apitest.correoargentino.com.ar/micorreo/v1",
  produccion: "https://api.correoargentino.com.ar/micorreo/v1",
};
