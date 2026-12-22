/**
 * Token de la API MiCorreo por cuenta. SOLO servidor. Mismo patrón que `pagos/nave-token.ts`: caché en memoria
 * por `entorno|cuenta`, una sola solicitud en vuelo por cuenta y UNA renovación ante un 401 (seguro: un 401 no
 * procesó nada). Nunca se loguea el token, la clave ni un cuerpo.
 */
import { BASES_CORREO } from "./correo-hosts";
import type { CredencialesCorreo } from "./credenciales";
import { ErrorTransportista } from "./tipos";

export interface DepsCorreo {
  fetch?: typeof fetch;
  /** Reloj en ms (inyectable en los tests). */
  ahora?: () => number;
}

const TTL_MAX_MS = 60 * 60_000;
const TTL_MIN_MS = 5 * 60_000;

const tokens = new Map<string, { token: string; venceEn: number }>();
const enVuelo = new Map<string, Promise<string>>();

/** Sólo tests: vacía la caché. */
export function _reiniciarTokensCorreo(): void {
  tokens.clear();
  enVuelo.clear();
}

const claveDe = (c: CredencialesCorreo) => `${c.entorno}|${c.cuentaId}`;

/**
 * Vencimiento del token. `expires` viene sin zona horaria ("2022-04-26 21:16:20"): se lee como hora argentina y
 * se acota entre 5 minutos y 1 hora, así una lectura equivocada cuesta a lo sumo un token de más o un 401.
 */
function vencimiento(expires: unknown, ahora: number): number {
  const m = typeof expires === "string" ? /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(expires) : null;
  const leido = m ? Date.parse(`${m[1]}T${m[2]}-03:00`) - 60_000 : NaN;
  const ttl = Number.isFinite(leido) ? leido - ahora : TTL_MIN_MS;
  return ahora + Math.min(Math.max(ttl, TTL_MIN_MS), TTL_MAX_MS);
}

async function pedirToken(c: CredencialesCorreo, deps: DepsCorreo, ahora: () => number, signal: AbortSignal): Promise<string> {
  if (!c.entorno || !c.usuario || !c.clave) throw new ErrorTransportista("credenciales", "Faltan credenciales.");
  let res: Response;
  try {
    res = await (deps.fetch ?? fetch)(`${BASES_CORREO[c.entorno]}/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${c.usuario}:${c.clave}`).toString("base64")}`, Accept: "application/json" },
      redirect: "error",
      signal,
    });
  } catch (err) {
    console.error(`[envios] correo-argentino cuenta=${c.cuentaId} token sin respuesta:`, (err as Error)?.name ?? "error");
    // Todavía no se mandó nada del envío, pero quien carga no tiene que distinguirlo: no hubo respuesta.
    throw new ErrorTransportista("sin_respuesta", "Correo Argentino no respondió.");
  }
  if (res.status === 401 || res.status === 403) {
    console.error(`[envios] correo-argentino cuenta=${c.cuentaId} token respondió ${res.status}: revisar usuario y clave`);
    throw new ErrorTransportista("credenciales", "Correo Argentino rechazó el usuario o la clave de la API.");
  }
  const cuerpo = (await res.json().catch(() => null)) as { token?: unknown; expires?: unknown } | null;
  const token = typeof cuerpo?.token === "string" && cuerpo.token ? cuerpo.token : null;
  if (!res.ok || !token) {
    console.error(`[envios] correo-argentino cuenta=${c.cuentaId} token respondió ${res.status} sin token`);
    throw new ErrorTransportista("sin_respuesta", "Correo Argentino no respondió.");
  }
  tokens.set(claveDe(c), { token, venceEn: vencimiento(cuerpo?.expires, ahora()) });
  return token;
}

export async function tokenCorreo(c: CredencialesCorreo, deps: DepsCorreo, signal: AbortSignal): Promise<string> {
  const ahora = deps.ahora ?? Date.now;
  const clave = claveDe(c);
  const guardado = tokens.get(clave);
  if (guardado && guardado.venceEn > ahora()) return guardado.token;
  const vuelo = enVuelo.get(clave);
  if (vuelo) return vuelo;
  const p = pedirToken(c, deps, ahora, signal).finally(() => enVuelo.delete(clave));
  enVuelo.set(clave, p);
  return p;
}

/** Hace `llamada(token)`; ante un 401 renueva el token y reintenta una vez. */
export async function conTokenCorreo<R extends { status: number }>(
  c: CredencialesCorreo,
  llamada: (token: string) => Promise<R>,
  deps: DepsCorreo,
  signal: AbortSignal,
): Promise<R> {
  let res = await llamada(await tokenCorreo(c, deps, signal));
  if (res.status === 401) {
    tokens.delete(claveDe(c));
    res = await llamada(await tokenCorreo(c, deps, signal));
  }
  if (res.status === 401 || res.status === 403) {
    console.error(`[envios] correo-argentino cuenta=${c.cuentaId} la API respondió ${res.status}`);
    throw new ErrorTransportista("credenciales", "Correo Argentino rechazó las credenciales.");
  }
  return res;
}
