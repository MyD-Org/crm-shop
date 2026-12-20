// Validación pura de la configuración de envío (sin DB, sin Next): la comparten la API y el
// formulario de Envíos, así el operador ve el mismo mensaje en los dos lados. Textos en usted.
//
// Desde el change `envio-gratis-por-zona` (R1) acá sólo vive el interruptor "Envío a domicilio" (se
// ofrece, con costo a coordinar). El envío gratis pasó a reglas por zona (`envio-gratis-validacion`,
// `/api/admin/envios/gratis`); las columnas viejas `reglas_venta.envio_gratis_*` las escribe sólo la
// proyección de esas reglas (D9), y los campos gratis que traiga el cuerpo se ignoran.

/** Valores de las columnas viejas (`envio_gratis_alcance` / `envio_gratis_minimo_modo`) que escribe la proyección. */
export const ALCANCES = ["pais", "provincias"] as const
export type AlcanceEnvio = (typeof ALCANCES)[number]
export const MODOS_MINIMO = ["sin_minimo", "desde"] as const
export type ModoMinimoEnvio = (typeof MODOS_MINIMO)[number]

export interface ConfigEnvio {
  /** El Shop ofrece envío a domicilio (con costo a coordinar, salvo que una regla lo haga gratis). */
  domicilioActivo: boolean
}

/** Igual que el default de la migración 0049: domicilio Sí. */
export const ENVIO_DEFAULT: ConfigEnvio = { domicilioActivo: true }

export type Invalido = { ok: false; campo: string; error: string }

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

/** Valida el interruptor de domicilio; cualquier otro campo del cuerpo (los gratis viejos incluidos) se ignora. */
export function validarEnvio(body: unknown): { ok: true; envio: ConfigEnvio } | Invalido {
  if (!esObjeto(body)) return { ok: false, campo: "body", error: "Los datos indicados no son válidos." }
  if (typeof body.domicilioActivo !== "boolean") return { ok: false, campo: "domicilioActivo", error: "El valor indicado no es válido." }
  return { ok: true, envio: { domicilioActivo: body.domicilioActivo } }
}

/** "$82.644,63" / "$100.000" (sin decimales si son cero). */
export function formatearMonto(n: number): string {
  const [entero, decimales] = n.toFixed(2).split(".")
  const miles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  return decimales === "00" ? `$${miles}` : `$${miles},${decimales}`
}
