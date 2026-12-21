/**
 * Plomería HTTP con Nave. SOLO servidor.
 *
 * Toda URL se arma con un host de la allowlist (`nave-hosts.ts`) y un id validado
 * (`/^[A-Za-z0-9_-]{1,64}$/`): nunca con algo que venga de un aviso o de una respuesta. Cada request
 * lleva el token de la cuenta (`conTokenNave`: renueva una vez ante 401), timeout de 10 s y
 * `redirect: "error"`. Sin respuesta ⇒ `ErrorProveedor(504)`. No se loguea ningún cuerpo.
 */
import type { CredencialesNave } from "./credenciales";
import { sanearTexto } from "./detalle-proveedor";
import { idNaveValido } from "./nave-estados";
import {
  BASES_NAVE,
  RUTA_CANCELAR_INTENCION,
  RUTA_CREAR_INTENCION,
  RUTA_INTENCION,
  RUTA_PAGO,
  type BaseNave,
} from "./nave-hosts";
import { TIMEOUT_MS_NAVE, conTokenNave, type DepsNave } from "./nave-token";
import { ErrorProveedor } from "./tipos";

export interface RespuestaNave {
  status: number;
  cuerpo: unknown;
}

/** Request a Nave. `ruta` es una constante de `nave-hosts.ts` más, a lo sumo, un id ya validado. */
async function pedirNave(
  cred: CredencialesNave,
  metodo: "GET" | "POST" | "DELETE",
  base: BaseNave,
  ruta: string,
  body: unknown,
  deps: DepsNave,
): Promise<RespuestaNave> {
  // Antes de cualquier request: nunca se cae a las credenciales de otra cuenta ni a un host por defecto.
  if (!cred.entorno || !cred.clientId || !cred.clientSecret) {
    throw new Error(`Nave: la cuenta ${cred.cuentaId} no tiene credenciales completas o el entorno no es válido.`);
  }
  const url = `${BASES_NAVE[cred.entorno][base]}${ruta}`;
  let res: Response;
  try {
    res = await conTokenNave(
      cred,
      (token) =>
        (deps.fetch ?? fetch)(url, {
          method: metodo,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          redirect: "error",
          signal: AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS_NAVE),
        }),
      deps,
    );
  } catch (err) {
    if (err instanceof ErrorProveedor) throw err;
    const nombre = (err as Error)?.name ?? "error";
    // Sin la URL ni el id: sólo la operación.
    console.error(`[nave] cuenta=${cred.cuentaId} sin respuesta (${metodo} ${base}):`, nombre);
    throw new ErrorProveedor("Nave no respondió", 504, `sin_respuesta: ${sanearTexto(nombre)}`);
  }
  const cuerpo = await res.json().catch(() => null);
  return { status: res.status, cuerpo };
}

function exigirId(id: string): string {
  if (!idNaveValido(id)) throw new ErrorProveedor("Id de Nave inválido", 400, "id_invalido");
  return id;
}

export function crearIntencionNave(cred: CredencialesNave, cuerpo: unknown, deps: DepsNave = {}): Promise<RespuestaNave> {
  return pedirNave(cred, "POST", "api", RUTA_CREAR_INTENCION, cuerpo, deps);
}

export function consultarIntencionNave(cred: CredencialesNave, id: string, deps: DepsNave = {}): Promise<RespuestaNave> {
  return pedirNave(cred, "GET", "api", RUTA_INTENCION + exigirId(id), undefined, deps);
}

export function cancelarIntencionNave(cred: CredencialesNave, id: string, deps: DepsNave = {}): Promise<RespuestaNave> {
  return pedirNave(cred, "DELETE", "api", RUTA_CANCELAR_INTENCION + exigirId(id), undefined, deps);
}

export function consultarPagoNave(cred: CredencialesNave, id: string, deps: DepsNave = {}): Promise<RespuestaNave> {
  return pedirNave(cred, "GET", "pagos", RUTA_PAGO + exigirId(id), undefined, deps);
}
