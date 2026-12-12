/**
 * Lógica del corazón de favoritos en el navegador. Módulo PURO: lo usa
 * `FavoritosContext` y se testea en node (el Shop no tiene jsdom).
 */

export type MetodoFavorito = "PUT" | "DELETE";

/** Estado optimista tras pulsar el corazón de `id`, y qué pedirle a la API. */
export function reducirToggle(
  ids: ReadonlySet<string>,
  id: string,
): { siguiente: Set<string>; metodo: MetodoFavorito } {
  const siguiente = new Set(ids);
  if (siguiente.has(id)) {
    siguiente.delete(id);
    return { siguiente, metodo: "DELETE" };
  }
  siguiente.add(id);
  return { siguiente, metodo: "PUT" };
}

/** Deshace el cambio optimista de `id` (sólo ese: otros toggles quedan). */
export function revertir(ids: ReadonlySet<string>, id: string, metodo: MetodoFavorito): Set<string> {
  const previo = new Set(ids);
  if (metodo === "PUT") previo.delete(id);
  else previo.add(id);
  return previo;
}

// Textos de los toasts de favoritos: neutros, sin trato. El `FavoritosProvider` vive fuera del
// `MarcaProvider` (ver `components/Providers.tsx` y el layout), así que no puede leer el registro
// de la marca; uno neutro sirve igual a las tiendas de vos y a las de usted (`lib/registro.ts`).
const GENERICO = "No pudimos guardar el favorito. Conviene reintentar en un momento.";

/**
 * Texto del toast cuando la API no guardó. `status` 0 = error de red. Sólo el
 * 422 (tope) muestra el mensaje del servidor: los demás pueden traer detalle
 * que no es para el visitante.
 */
export function mensajeError(status: number, body?: { error?: unknown } | null): string {
  if (status === 429) return "Demasiadas solicitudes. Conviene esperar unos minutos.";
  if (status === 422 && typeof body?.error === "string" && body.error) return body.error;
  return GENERICO;
}

/**
 * ¿Se muestra el corazón? Con Clerk, sí; anónimo, también (al tocarlo se abre
 * el ingreso). Con la cookie del CRM y sin Clerk no hay dónde guardar: no.
 */
export function disponible({
  isSignedIn,
  favoritosBloqueados,
}: {
  isSignedIn: boolean | undefined;
  favoritosBloqueados: boolean;
}): boolean {
  return !!isSignedIn || !favoritosBloqueados;
}

/**
 * Qué cards de una lista de favoritos se ven. Antes de `ready` todo lo que
 * mandó el servidor; después, sólo lo que sigue guardado (quitar oculta la card
 * al instante y, si el toggle se revierte, vuelve).
 */
export function visiblesEnLista<T extends { id: string }>(
  productos: readonly T[],
  ready: boolean,
  esFavorito: (id: string) => boolean,
): T[] {
  return ready ? productos.filter((p) => esFavorito(p.id)) : [...productos];
}

/** Respuesta del alta masiva (`POST /api/mi-cuenta/favoritos/lote`). */
export interface ResultadoLote {
  agregados: number;
  yaEstaban: number;
  sinLugar: number;
  noDisponibles: number;
}

const MAX_TEXTO = 200;

/** Texto del toast tras el alta masiva, neutro (ver `GENERICO`). */
export function mensajeResultadoLote(r: ResultadoLote): string {
  const plural = (n: number) => (n === 1 ? "1 producto" : `${n} productos`);
  if (r.agregados === 0 && r.sinLugar > 0) {
    return `No se agregó ninguno: se alcanzó el máximo de ${MAX_TEXTO} favoritos.`;
  }
  if (r.agregados === 0) {
    return r.yaEstaban > 0 ? "Ya estaban todos en favoritos." : "No había productos para agregar.";
  }
  if (r.sinLugar > 0) {
    return `Se agregaron ${r.agregados}. No hubo lugar para ${r.sinLugar}: se alcanzó el máximo de ${MAX_TEXTO} favoritos.`;
  }
  return `Se agregaron ${plural(r.agregados)} a favoritos.`;
}
