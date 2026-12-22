/**
 * Credenciales de los transportistas: el ÚNICO lugar que las lee del entorno. SOLO servidor.
 *
 * Una cuenta por sucursal del comercio, como en los pagos: la cuenta es el slug de la sucursal y el sufijo de
 * cada variable es ese slug en mayúsculas con `-` -> `_` (`slugAVariable`). Correo Argentino (API MiCorreo):
 *
 * - `CORREO_API_USUARIO_<S>` y `CORREO_API_CLAVE_<S>`: usuario y clave de la API (los da Correo; NO son el email
 *   y la contraseña de la web de MiCorreo).
 * - `CORREO_CUSTOMER_ID_<S>`: id de la cuenta de MiCorreo; se obtiene una vez con `scripts/correo-customer-id.ts`.
 * - `CORREO_ENTORNO` (`test` | `produccion`), compartida: ausente o con otro valor, ninguna cuenta está
 *   configurada (falla cerrado: nunca se cae a un host por defecto). Los hosts viven en `correo-hosts.ts`.
 *
 * La guarda de `credenciales.test.ts` impide nombrar estas variables en cualquier otro archivo de `src`.
 */
import { slugAVariable } from "../pagos/cuenta-cobro";

export type Entorno = Record<string, string | undefined>;
export type EntornoCorreo = "test" | "produccion";

export interface CredencialesCorreo {
  cuentaId: string;
  usuario: string | null;
  clave: string | null;
  customerId: string | null;
  entorno: EntornoCorreo | null;
}

const USUARIO = "CORREO_API_USUARIO_";
const CLAVE = "CORREO_API_CLAVE_";
const CUSTOMER = "CORREO_CUSTOMER_ID_";
const ENTORNO = "CORREO_ENTORNO";

const leer = (v: string | undefined): string | null => v?.trim() || null;

export function credencialesCorreo(cuenta: string, env: Entorno = process.env): CredencialesCorreo {
  const s = slugAVariable(cuenta);
  const entorno = leer(env[ENTORNO]);
  return {
    cuentaId: cuenta,
    usuario: leer(env[USUARIO + s]),
    clave: leer(env[CLAVE + s]),
    customerId: leer(env[CUSTOMER + s]),
    entorno: entorno === "test" || entorno === "produccion" ? entorno : null,
  };
}

export const correoConfigurado = (c: CredencialesCorreo): boolean =>
  Boolean(c.usuario && c.clave && c.customerId && c.entorno);
