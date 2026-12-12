/**
 * Lógica pura del selector "Enviar a" (header + modal). Sin React ni Next: lo que el header y el
 * modal muestran, cómo se codifica cada opción del RadioGroup y las llamadas a la API con `fetch`
 * inyectado, para poder probarlo sin DOM.
 *
 * Cada opción del modal es un string: `dir:<id>` (dirección guardada) o `local:<slug>` (retiro;
 * `local:` sin slug = local único con el flag `sucursales` apagado). El cuerpo del POST sale de ese
 * valor; el servidor valida todo de nuevo.
 *
 * Los textos llegan con el trato de la marca (`textosUbicacion(r)` de `lib/ubicacion`): el header
 * (servidor) los arma con `getMarca()` y el modal con `useTextosUbicacion()`. Nunca se adivina.
 */
import type { RadioOption } from "@myd-org/ui";
import { MAX_DIRECCIONES, type DireccionEnvio } from "./direcciones-envio";
import type { EleccionUbicacion, TextosUbicacion } from "./ubicacion";

export interface LineasEnviarA {
  /** Retiro en un local: el header muestra el ícono de local. */
  retiro: boolean;
  /** Primera línea: "Enviar a {nombre}" / "Enviar a" / "Retirar en". */
  etiqueta: string;
  /** Segunda línea (se trunca en mobile). */
  valor: string;
}

export function lineasEnviarA(
  eleccion: EleccionUbicacion,
  nombrePila: string | null,
  T: TextosUbicacion,
): LineasEnviarA {
  if (eleccion.tipo === "retiro") {
    return {
      retiro: true,
      etiqueta: T.retirarEn,
      valor: eleccion.sucursal?.nombre ?? T.elLocal,
    };
  }
  if (eleccion.tipo === "ninguna") {
    return { retiro: false, etiqueta: T.enviarA, valor: T.indiqueUbicacion };
  }
  const nombre = nombrePila?.trim();
  const etiqueta = nombre ? `${T.enviarA} ${nombre}` : T.enviarA;
  if (eleccion.direccion) return { retiro: false, etiqueta, valor: eleccion.direccion.calle };
  // Calle exacta («Usar mi ubicación» o elegida en el modal): se muestra la que se detectó.
  if (eleccion.exacta) return { retiro: false, etiqueta, valor: eleccion.exacta.calle };
  return {
    retiro: false,
    etiqueta,
    valor: eleccion.cp ? `${eleccion.localidad} (${eleccion.cp})` : eleccion.localidad,
  };
}

const PREFIJO_DIR = "dir:";
const PREFIJO_LOCAL = "local:";

export const opcionDireccion = (id: string) => `${PREFIJO_DIR}${id}`;
export const opcionLocal = (slug: string | null) => `${PREFIJO_LOCAL}${slug ?? ""}`;

/** Valor del radio que corresponde a la elección vigente (si es una opción de la lista). */
export function opcionVigente(eleccion: EleccionUbicacion): string | undefined {
  if (eleccion.tipo === "retiro") return opcionLocal(eleccion.sucursal?.slug ?? null);
  if (eleccion.tipo === "envio" && eleccion.direccion) return opcionDireccion(eleccion.direccion.id);
  return undefined;
}

/** La ubicación vigente sin dirección guardada (localidad, o calle exacta): opción "Actual" del modal. */
export interface UbicacionActual {
  localidad: string;
  calle?: string;
}

export type CuerpoEleccion =
  | { direccionId: string }
  | { tipo: "retiro"; sucursal?: string }
  | { id: string }
  | { calle: string; geoToken: string };

export function cuerpoDeOpcion(valor: string): CuerpoEleccion | null {
  if (valor.startsWith(PREFIJO_DIR)) {
    const id = valor.slice(PREFIJO_DIR.length);
    return id ? { direccionId: id } : null;
  }
  if (valor.startsWith(PREFIJO_LOCAL)) {
    const slug = valor.slice(PREFIJO_LOCAL.length);
    return slug ? { tipo: "retiro", sucursal: slug } : { tipo: "retiro" };
  }
  return null;
}

export function opcionesDirecciones(
  direcciones: DireccionEnvio[],
  vigenteId: string | undefined,
  onEditar: (d: DireccionEnvio) => void,
  T: TextosUbicacion,
): RadioOption[] {
  return direcciones.map((d) => {
    const description = [d.etiqueta, d.ciudad, d.cp ? `CP ${d.cp}` : ""].filter(Boolean).join(" · ");
    return {
      value: opcionDireccion(d.id),
      label: d.calle,
      ...(description ? { description } : {}),
      ...(d.id === vigenteId ? { badge: { label: T.actual } } : {}),
      action: {
        label: T.editar,
        ariaLabel: `${T.editar} ${d.calle}`,
        onClick: () => onEditar(d),
      },
    };
  });
}

export interface LocalRetiro {
  slug: string;
  nombre: string;
  direccion: string;
  horario: string;
}

export interface OpcionesRetiro {
  locales: LocalRetiro[];
  /** Flag `sucursales` apagado: un único "Retirar en el local", sin dirección ni horario. */
  unico: boolean;
  /** Envío por zona: el modal ofrece la calle y altura después de la localidad. */
  direccionExacta?: boolean;
}

export function opcionesLocales(o: OpcionesRetiro, T: TextosUbicacion): RadioOption[] {
  if (o.unico) return [{ value: opcionLocal(null), label: T.retirarEnElLocal }];
  return o.locales.map((l) => {
    const description = [l.direccion, l.horario].filter(Boolean).join(" · ");
    return { value: opcionLocal(l.slug), label: l.nombre, ...(description ? { description } : {}) };
  });
}

export const puedeAgregarDireccion = (direcciones: DireccionEnvio[]) => direcciones.length < MAX_DIRECCIONES;

/** Id de la dirección recién creada: la que no estaba en la lista anterior. */
export function idNuevo(antes: DireccionEnvio[], despues: DireccionEnvio[]): string | null {
  const previos = new Set(antes.map((d) => d.id));
  return despues.find((d) => !previos.has(d.id))?.id ?? null;
}

/** Sin sesión: la localidad de Georef (sin código postal: la zona sale de la provincia). */
/**
 * Cuerpo del POST para lo marcado en "Enviar a" sin dirección guardada. `null` = ya está guardado (la
 * ubicación vigente o la detectada): confirmar sólo cierra.
 */
export function cuerpoSeleccion(
  s:
    | { tipo: "actual" }
    | { tipo: "detectada"; calle?: string; geoToken?: string }
    | { tipo: "localidad"; id: string }
    | { tipo: "calle"; calle: string; geoToken: string }
    | null,
  T: TextosUbicacion,
): { ok: true; cuerpo: CuerpoEleccion | null } | { ok: false; error: string } {
  if (!s) return { ok: false, error: T.elegirLocalidad };
  if (s.tipo === "localidad") return { ok: true, cuerpo: { id: s.id } };
  if (s.tipo === "calle") return { ok: true, cuerpo: { calle: s.calle, geoToken: s.geoToken } };
  // La detectada ya está en la cookie; con calle se reenvía para que, con sesión, quede en sus direcciones.
  if (s.tipo === "detectada" && s.calle && s.geoToken) return { ok: true, cuerpo: { calle: s.calle, geoToken: s.geoToken } };
  return { ok: true, cuerpo: null };
}

const esAbort = (err: unknown, signal: AbortSignal) => signal.aborted || (err as Error)?.name === "AbortError";

export type CargaDirecciones = { estado: "ok"; direcciones: DireccionEnvio[] } | { estado: "sinSesion" } | { estado: "error" };

/** GET de las direcciones guardadas. 401 = sin sesión. null si se abortó (modal cerrado). */
export async function cargarDirecciones(f: typeof fetch, signal: AbortSignal): Promise<CargaDirecciones | null> {
  try {
    const res = await f("/api/mi-cuenta/direcciones", { signal });
    if (res.status === 401) return { estado: "sinSesion" };
    const data = (await res.json().catch(() => null)) as { direcciones?: unknown } | null;
    if (!res.ok || !Array.isArray(data?.direcciones)) return { estado: "error" };
    return { estado: "ok", direcciones: data.direcciones as DireccionEnvio[] };
  } catch (err) {
    return esAbort(err, signal) ? null : { estado: "error" };
  }
}

/** GET de los locales de retiro. null si falla o se abortó. */
export async function cargarLocales(f: typeof fetch, signal: AbortSignal): Promise<OpcionesRetiro | null> {
  try {
    const res = await f("/api/ubicacion/opciones", { signal });
    const data = (await res.json().catch(() => null)) as Partial<OpcionesRetiro> | null;
    if (!res.ok || !data || !Array.isArray(data.locales)) return null;
    return { locales: data.locales, unico: Boolean(data.unico), direccionExacta: data.direccionExacta === true };
  } catch {
    return null;
  }
}

/**
 * POST /api/ubicacion. El error del API (ya con el trato de la marca) se muestra tal cual; sin
 * mensaje, el genérico de `T`.
 */
export async function guardarEleccion(
  f: typeof fetch,
  cuerpo: CuerpoEleccion,
  T: TextosUbicacion,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await f("/api/ubicacion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
    });
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
    return { ok: false, error: typeof data?.error === "string" ? data.error : T.errorGuardar };
  } catch {
    return { ok: false, error: T.errorGuardar };
  }
}
