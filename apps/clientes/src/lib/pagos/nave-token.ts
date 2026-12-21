/**
 * Token m2m de Nave por cuenta. SOLO servidor.
 *
 * - Caché EN MEMORIA de la instancia, por `entorno|cuenta`: un bearer de cobro no se guarda fuera del
 *   proceso (ni en Redis ni en la base). TTL = `max(expires_in − 60, 60)` s.
 * - Pedidos concurrentes de la misma cuenta comparten UNA solicitud (mapa de promesas en vuelo).
 * - `conTokenNave`: si la API responde 401, se descarta el token, se pide otro y se reintenta UNA vez
 *   (seguro: un 401 no procesó nada). Un segundo 401/403, o un 401/403 del propio endpoint de auth,
 *   es `ErrorProveedor(401)`: credenciales rechazadas (habilita el fallback de cuenta).
 * - Timeout de 10 s y `redirect: "error"`. Nunca se loguea el cuerpo, el token ni el secret.
 */
import type { CredencialesNave } from "./credenciales";
import { AUDIENCE_NAVE, AUTH_NAVE } from "./nave-hosts";
import { ErrorProveedor } from "./tipos";

export const TIMEOUT_MS_NAVE = 10_000;

export interface DepsNave {
  fetch?: typeof fetch;
  /** Reloj en ms (inyectable en los tests). */
  ahora?: () => number;
  timeoutMs?: number;
}

const tokens = new Map<string, { token: string; venceEn: number }>();
const enVuelo = new Map<string, Promise<string>>();

/** Sólo tests: vacía la caché. */
export function _reiniciarTokensNave(): void {
  tokens.clear();
  enVuelo.clear();
}

const claveDe = (cred: CredencialesNave) => `${cred.entorno}|${cred.cuentaId}`;

function invalidar(cred: CredencialesNave): void {
  tokens.delete(claveDe(cred));
}

async function pedirToken(cred: CredencialesNave, deps: DepsNave, ahora: () => number): Promise<string> {
  const { entorno, clientId, clientSecret } = cred;
  if (!entorno || !clientId || !clientSecret) {
    throw new Error(`Nave: la cuenta ${cred.cuentaId} no tiene credenciales completas o el entorno no es válido.`);
  }
  let res: Response;
  try {
    res = await (deps.fetch ?? fetch)(AUTH_NAVE[entorno], {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, audience: AUDIENCE_NAVE }),
      redirect: "error",
      signal: AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS_NAVE),
    });
  } catch (err) {
    const nombre = (err as Error)?.name ?? "error";
    console.error(`[nave] cuenta=${cred.cuentaId} auth sin respuesta:`, nombre);
    throw new ErrorProveedor("Nave no respondió (auth)", 504, `sin_respuesta: auth ${nombre}`);
  }
  if (res.status === 401 || res.status === 403) {
    console.error(`[nave] cuenta=${cred.cuentaId} auth respondió ${res.status}: revisar client id y secret`);
    throw new ErrorProveedor("Nave rechazó las credenciales", 401, `auth respondió ${res.status}`);
  }
  const cuerpo = (await res.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null;
  const token = typeof cuerpo?.access_token === "string" && cuerpo.access_token ? cuerpo.access_token : null;
  if (res.status !== 200 || !token) {
    console.error(`[nave] cuenta=${cred.cuentaId} auth respondió ${res.status} sin token`);
    throw new ErrorProveedor(`Nave auth respondió ${res.status}`, 502, `auth respondió ${res.status} sin token`);
  }
  const expira = typeof cuerpo?.expires_in === "number" && Number.isFinite(cuerpo.expires_in) ? cuerpo.expires_in : 3600;
  const ttlSeg = Math.max(expira - 60, 60);
  tokens.set(claveDe(cred), { token, venceEn: ahora() + ttlSeg * 1000 });
  return token;
}

/** Token vigente de la cuenta (de la caché, o uno nuevo compartido entre pedidos concurrentes). */
export async function tokenNave(cred: CredencialesNave, deps: DepsNave = {}): Promise<string> {
  const ahora = deps.ahora ?? Date.now;
  const clave = claveDe(cred);
  const guardado = tokens.get(clave);
  if (guardado && guardado.venceEn > ahora()) return guardado.token;
  const vuelo = enVuelo.get(clave);
  if (vuelo) return vuelo;
  const p = pedirToken(cred, deps, ahora).finally(() => enVuelo.delete(clave));
  enVuelo.set(clave, p);
  return p;
}

/**
 * Hace `llamada(token)` con el token de la cuenta; ante un 401, renueva y reintenta una vez. Devuelve
 * la respuesta (cualquier otro status lo decide quien llama); tira `ErrorProveedor` con 401/403.
 */
export async function conTokenNave(
  cred: CredencialesNave,
  llamada: (token: string) => Promise<Response>,
  deps: DepsNave = {},
): Promise<Response> {
  let res = await llamada(await tokenNave(cred, deps));
  if (res.status === 401) {
    invalidar(cred);
    res = await llamada(await tokenNave(cred, deps));
    if (res.status === 401 || res.status === 403) {
      console.error(`[nave] cuenta=${cred.cuentaId} la API rechazó el token renovado (${res.status})`);
      throw new ErrorProveedor("Nave rechazó las credenciales", 401, `api respondió ${res.status} con token renovado`);
    }
  } else if (res.status === 403) {
    console.error(`[nave] cuenta=${cred.cuentaId} la API respondió 403`);
    throw new ErrorProveedor("Nave rechazó las credenciales", 403, "api respondió 403");
  }
  return res;
}
