/**
 * Reglas PURAS del carrito por usuario: las usan el navegador (CartContext) y
 * el servidor (/api/carrito, src/lib/carrito-db.ts).
 *
 * Sin imports de base, de Next ni de `alegra.ts` (que lee variables de entorno
 * del servidor): este módulo termina en el bundle del cliente. Toda decisión
 * del carrito vive acá para poder testearla en node, sin DOM.
 */

import { ID_PRODUCTO_RE } from "./id-producto";

/** Lo único que se guarda en la base: id de producto del espejo y cantidad. */
export type LineaCarrito = { id: string; qty: number };

export interface CartItem {
  id: string;
  name: string;
  brand: string;
  variant?: string;
  /** Referencial, para mostrar mientras llega la cotización real. */
  price: number;
  qty: number;
  /**
   * true si el producto ya no está en el espejo del catálogo. El ítem no se
   * descarta (el carrito del usuario no se edita solo): la cotización lo marca
   * con problema.
   */
  faltante?: boolean;
  /**
   * URL de la foto de portada del producto, sólo para pintar el carrito sin
   * esperar al servidor. Igual que `price`/`name`/`brand`: es referencial y
   * puede quedar vieja; con sesión, `enriquecer()` (carrito-db.ts) la vuelve a
   * resolver del catálogo en cada carga. Sin foto, el ícono de siempre.
   */
  image?: string;
  /**
   * Fin (ISO) de la campaña de precios con cuyo precio se agregó la línea. Pasado ese momento el
   * `price` referencial ya no vale y el mini-carrito no lo muestra (`precioDeReferenciaVigente`): el
   * carrito y el checkout cotizan en el servidor. Ausente = precio normal.
   */
  precioHasta?: string;
}

/** ¿El precio referencial de la línea sigue valiendo en `ahora`? (ver `CartItem.precioHasta`). */
export function precioDeReferenciaVigente(item: Pick<CartItem, "precioHasta">, ahora: number): boolean {
  return !item.precioHasta || ahora < Date.parse(item.precioHasta);
}

/** Caché local: `owner` es el userId de Clerk, o null para invitado / cookie CRM. */
export type CacheCarrito = {
  owner: string | null;
  /** Versión del servidor que vio esta caché; null si nunca se sincronizó. */
  version: number | null;
  items: CartItem[];
  /**
   * Código de cupón guardado (texto tal como se ingresó, `limpiarCupon`). Ausente = nunca se tocó;
   * null = se quitó y el servidor todavía no se enteró.
   */
  cupon?: string | null;
};

const CUPON_TEXTO_RE = /^[A-Za-z0-9 _\-–—]{1,32}$/;

/**
 * El cupón como se guarda en el carrito: el texto ingresado, recortado, con sólo letras, números,
 * espacios y guiones, y de 3 a 24 caracteres útiles (la validación real es del servidor). Basura = null.
 */
export function limpiarCupon(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (!CUPON_TEXTO_RE.test(t)) return null;
  const util = t.toUpperCase().replace(/[^A-Z0-9]/g, "").length;
  return util >= 3 && util <= 24 ? t : null;
}

export type AvisoCarrito = "lineas" | "cantidad";

export type AccionAlCargar = "esperar" | "descartar" | "merge" | "refrescar" | "nada";

/** Tope duro de unidades por línea. */
export const QTY_MAX = 9_999;
/**
 * Techo de líneas (productos distintos) por carrito y por pedido. Es una protección contra carritos
 * basura, no una regla de venta: un mayorista que arma su primer pedido pasa de 60. No puede superar
 * `MAX_ENTRADAS_BODY`: la API rechazaría el carrito entero en vez de recortarlo.
 */
export const MAX_LINEAS = 200;
/** Tope de entradas en el body de la API: más que esto es basura, no un carrito. */
export const MAX_ENTRADAS_BODY = 200;
/** Largo máximo de un id de Alegra aceptado del browser. */
const ID_MAX_LARGO = 64;

export const CLAVE_CACHE = "centralled.carrito.v2";
export const CLAVE_CACHE_V1 = "centralled.carrito.v1";

/** Constante estable: devolver `[]` nuevo en cada snapshot es un loop infinito. */
export const CARRITO_VACIO: CartItem[] = [];

/**
 * Textos visibles del carrito. Neutros, sin trato (CLAUDE.md, «Registro por marca»): los usan la API
 * y la sincronización del carrito, que no reciben la marca, y sirven igual a una tienda de vos o de usted.
 */
export const COPY_CARRITO = {
  noAutorizado: "Para guardar el carrito hay que iniciar sesión.",
  invalido: "El carrito enviado no es válido.",
  demasiadas: "Demasiadas solicitudes: en unos segundos se puede volver a intentar.",
  lineas: `Algunos productos no se agregaron porque el carrito alcanzó el máximo de ${MAX_LINEAS} productos.`,
  cantidad: "Se ajustó la cantidad al máximo permitido.",
  errorGuardar: "No pudimos guardar el carrito. Se puede volver a intentar en un momento.",
  otroDispositivo: "El carrito se actualizó desde otro dispositivo.",
} as const;

/**
 * Id de producto del carrito: entero o `<slug>:<entero>` (producto de una cuenta
 * secundaria), ver `esIdProducto` (lib/id-producto.ts). No es `esIdAlegra`, que
 * sigue estricto donde el id arma rutas de Alegra.
 */
export function esIdValido(id: unknown): id is string {
  return typeof id === "string" && id.length <= ID_MAX_LARGO && ID_PRODUCTO_RE.test(id);
}

function sumarAviso(avisos: AvisoCarrito[], aviso: AvisoCarrito) {
  if (!avisos.includes(aviso)) avisos.push(aviso);
}

// --- Normalización y merge --------------------------------------------------

/**
 * Deja un carrito en forma: ids únicos (los duplicados SUMAN), qty entera en
 * 1..QTY_MAX, a lo sumo MAX_LINEAS líneas. Descarta qty <= 0 e ids vacíos sin
 * aviso; el tope de cantidad y el recorte de líneas sí avisan (no son
 * silenciosos). Conserva el orden y los demás campos de la primera aparición.
 */
export function normalizarCarrito<T extends LineaCarrito>(
  entrada: readonly T[],
): { items: T[]; avisos: AvisoCarrito[] } {
  const avisos: AvisoCarrito[] = [];
  const porId = new Map<string, T>();
  for (const linea of entrada) {
    const qty = Math.floor(Number(linea.qty));
    if (!linea.id || !Number.isFinite(qty) || qty <= 0) continue;
    const previa = porId.get(linea.id);
    porId.set(linea.id, previa ? { ...previa, qty: previa.qty + qty } : { ...linea, qty });
  }
  const items = [...porId.values()].map((i) => {
    if (i.qty <= QTY_MAX) return i;
    sumarAviso(avisos, "cantidad");
    return { ...i, qty: QTY_MAX };
  });
  if (items.length > MAX_LINEAS) {
    sumarAviso(avisos, "lineas");
    items.length = MAX_LINEAS;
  }
  return { items, avisos };
}

/**
 * Une el carrito del servidor con el de un invitado que acaba de ingresar:
 * por producto, la cantidad MAYOR (no la suma). Así es idempotente: varias
 * pestañas que mergean el mismo invitado convergen al mismo carrito.
 *
 * Orden: primero las líneas del servidor, después las nuevas del invitado. Si
 * pasa de MAX_LINEAS se descartan las últimas del invitado (el servidor tiene
 * prioridad) y se avisa.
 */
export function mergeMax(
  servidor: readonly LineaCarrito[],
  invitado: readonly LineaCarrito[],
): { items: LineaCarrito[]; avisos: AvisoCarrito[] } {
  const inv = normalizarCarrito(invitado.map((i) => ({ id: i.id, qty: i.qty })));
  const avisos = [...inv.avisos];
  const deInvitado = new Map(inv.items.map((i) => [i.id, i.qty]));

  const union: LineaCarrito[] = servidor.map((s) => ({
    id: s.id,
    qty: Math.max(s.qty, deInvitado.get(s.id) ?? 0),
  }));
  const enServidor = new Set(servidor.map((s) => s.id));
  for (const i of inv.items) if (!enServidor.has(i.id)) union.push(i);

  const final = normalizarCarrito(union);
  for (const a of final.avisos) sumarAviso(avisos, a);
  return { items: final.items, avisos };
}

// --- Validación del body de la API ------------------------------------------

/**
 * Valida la FORMA del body `{ items: [{id, qty}] }`: sólo tipos, no reglas de
 * negocio (duplicados, qty <= 0 o de más se arreglan en `normalizarCarrito`).
 * null → 400. Devuelve sólo id y qty: cualquier otro campo del body (un
 * `userId`, por ejemplo) se ignora.
 */
export function validarItemsBody(raw: unknown): LineaCarrito[] | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const items = (raw as { items?: unknown }).items;
  if (!Array.isArray(items) || items.length > MAX_ENTRADAS_BODY) return null;
  const lineas: LineaCarrito[] = [];
  for (const i of items) {
    if (!i || typeof i !== "object") return null;
    const { id, qty } = i as { id?: unknown; qty?: unknown };
    if (!esIdValido(id) || typeof qty !== "number" || !Number.isSafeInteger(qty)) return null;
    lineas.push({ id, qty });
  }
  return lineas;
}

/** Versión que el cliente vio: entero >= 0. null → 400. */
export function validarVersion(raw: unknown): number | null {
  return typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 ? raw : null;
}

// --- Mutaciones locales -----------------------------------------------------

/** Suma `qty` de un producto. No agrega una línea nueva si ya hay MAX_LINEAS. */
export function agregar(
  items: CartItem[],
  nuevo: Omit<CartItem, "qty">,
  qty = 1,
): { items: CartItem[]; avisos: AvisoCarrito[] } {
  const cant = Math.floor(qty);
  if (!(cant > 0)) return { items, avisos: [] };
  const avisos: AvisoCarrito[] = [];
  const existente = items.find((i) => i.id === nuevo.id);
  if (existente) {
    const suma = existente.qty + cant;
    if (suma > QTY_MAX) avisos.push("cantidad");
    // El precio (y su vigencia de campaña) es el del agregado nuevo: sin campaña, se borra la vieja.
    const sinVigencia = ({ precioHasta: _vieja, ...resto }: CartItem) => resto;
    return {
      items: items.map((i) =>
        i.id === nuevo.id ? { ...sinVigencia(i), ...nuevo, qty: Math.min(suma, QTY_MAX) } : i,
      ),
      avisos,
    };
  }
  if (items.length >= MAX_LINEAS) return { items, avisos: ["lineas"] };
  if (cant > QTY_MAX) avisos.push("cantidad");
  return { items: [...items, { ...nuevo, qty: Math.min(cant, QTY_MAX) }], avisos };
}

/**
 * Vuelve a poner una línea que se acaba de quitar ("Deshacer"), en su posición
 * original y con su cantidad. Idempotente: si la línea ya está (un segundo
 * clic, u otra pestaña que la volvió a agregar), no suma nada. Por eso no usa
 * `agregar`, que acumula.
 */
export function restaurar(
  items: CartItem[],
  item: CartItem,
  indice: number,
): { items: CartItem[]; avisos: AvisoCarrito[] } {
  if (items.some((i) => i.id === item.id)) return { items, avisos: [] };
  if (items.length >= MAX_LINEAS) return { items, avisos: ["lineas"] };
  const cant = Math.floor(item.qty);
  if (!(cant > 0)) return { items, avisos: [] };
  const pos = Math.max(0, Math.min(Math.floor(indice), items.length));
  const linea = { ...item, qty: Math.min(cant, QTY_MAX) };
  return { items: [...items.slice(0, pos), linea, ...items.slice(pos)], avisos: [] };
}

/** Varias altas como UNA sola actualización (p. ej. "Repetir pedido"). */
export function agregarVarios(
  items: CartItem[],
  lista: readonly { item: Omit<CartItem, "qty">; qty: number }[],
): { items: CartItem[]; avisos: AvisoCarrito[] } {
  const avisos: AvisoCarrito[] = [];
  let actual = items;
  for (const { item, qty } of lista) {
    const r = agregar(actual, item, qty);
    actual = r.items;
    for (const a of r.avisos) sumarAviso(avisos, a);
  }
  return { items: actual, avisos };
}

/** Fija la cantidad de una línea; con qty <= 0 la quita. */
export function actualizarQty(
  items: CartItem[],
  id: string,
  qty: number,
): { items: CartItem[]; avisos: AvisoCarrito[] } {
  const cant = Math.floor(qty);
  if (!(cant > 0)) return { items: items.filter((i) => i.id !== id), avisos: [] };
  const avisos: AvisoCarrito[] = cant > QTY_MAX ? ["cantidad"] : [];
  return {
    items: items.map((i) => (i.id === id ? { ...i, qty: Math.min(cant, QTY_MAX) } : i)),
    avisos,
  };
}

/** Lo que viaja al servidor: sólo id y qty. */
export function aLineas(items: readonly LineaCarrito[]): LineaCarrito[] {
  return items.map(({ id, qty }) => ({ id, qty }));
}

// --- Caché local ------------------------------------------------------------

/**
 * La foto viaja con el ítem (servidor o storage). El storage es editable: sólo
 * se aceptan URLs https o rutas propias, nunca `javascript:` ni `data:`.
 */
function esUrlDeImagen(v: unknown): v is string {
  return typeof v === "string" && (v.startsWith("https://") || (v.startsWith("/") && !v.startsWith("//")));
}

/**
 * Valida item por item: el storage es editable por el usuario y sobrevive a
 * deploys, así que puede tener la forma de una versión anterior del carrito.
 * También se usa con las respuestas de /api/carrito. null si no es un array.
 */
export function parsearItems(parsed: unknown): CartItem[] | null {
  if (!Array.isArray(parsed)) return null;
  return parsed.flatMap((i): CartItem[] => {
    const item = i as Partial<CartItem> | null;
    const qty = Math.floor(Number(item?.qty));
    if (!item?.id || !Number.isFinite(qty) || qty <= 0) return [];
    return [
      {
        id: String(item.id),
        name: String(item.name ?? ""),
        brand: String(item.brand ?? ""),
        variant: item.variant ? String(item.variant) : undefined,
        price: Number(item.price) || 0,
        qty: Math.min(qty, QTY_MAX),
        ...(esUrlDeImagen(item.image) ? { image: item.image } : {}),
        ...(item.faltante === true ? { faltante: true } : {}),
        ...(typeof item.precioHasta === "string" && !Number.isNaN(Date.parse(item.precioHasta))
          ? { precioHasta: item.precioHasta }
          : {}),
      },
    ];
  });
}

/**
 * Lee la caché v2 (`{owner, version, items}`). Si no hay v2 y hay una v1
 * (array de ítems, sin dueño), la adopta como carrito de invitado. Basura →
 * carrito de invitado vacío.
 */
export function parsearCache(rawV2: string | null, rawV1: string | null): CacheCarrito {
  const vacio: CacheCarrito = { owner: null, version: null, items: CARRITO_VACIO };
  try {
    if (rawV2 !== null) {
      const p = JSON.parse(rawV2) as Partial<CacheCarrito> | null;
      if (!p || typeof p !== "object") return vacio;
      const owner = p.owner === null || p.owner === undefined ? null : p.owner;
      if (owner !== null && (typeof owner !== "string" || !owner)) return vacio;
      const items = parsearItems(p.items);
      if (!items) return vacio;
      return { owner, version: validarVersion(p.version), items, ...("cupon" in p ? { cupon: limpiarCupon(p.cupon) } : {}) };
    }
    if (rawV1 !== null) {
      const items = parsearItems(JSON.parse(rawV1));
      return items ? { owner: null, version: null, items } : vacio;
    }
  } catch {
    return vacio;
  }
  return vacio;
}

/**
 * Nunca mostrar el carrito de otro: una caché con dueño sólo se ve con la
 * sesión de ese mismo usuario ya cargada.
 */
export function itemsVisibles(
  cache: CacheCarrito,
  auth: { isLoaded: boolean; usuario: string | null },
): CartItem[] {
  if (cache.owner === null) return cache.items;
  return auth.isLoaded && auth.usuario === cache.owner ? cache.items : CARRITO_VACIO;
}

/** Qué hacer con la caché cuando se conoce (o cambia) la sesión de Clerk. */
export function accionAlCargar(
  cache: CacheCarrito,
  usuario: string | null,
  isLoaded: boolean,
): AccionAlCargar {
  if (!isLoaded) return "esperar";
  if (cache.owner !== null && cache.owner !== usuario) return "descartar";
  if (usuario === null) return "nada";
  if (cache.owner === null && cache.items.length > 0) return "merge";
  return "refrescar";
}

/** ¿Cambió lo que importa (id y qty)? Para avisar sólo si el 409 cambió algo. */
export function contenidoDistinto(
  a: readonly LineaCarrito[],
  b: readonly LineaCarrito[],
): boolean {
  const ma = new Map(a.map((i) => [i.id, i.qty]));
  const mb = new Map(b.map((i) => [i.id, i.qty]));
  if (ma.size !== mb.size) return true;
  for (const [id, qty] of ma) if (mb.get(id) !== qty) return true;
  return false;
}

// --- Mensajes ---------------------------------------------------------------

export function mensajeError(status: number): string {
  switch (status) {
    case 401:
      return COPY_CARRITO.noAutorizado;
    case 400:
      return COPY_CARRITO.invalido;
    case 409:
      return COPY_CARRITO.otroDispositivo;
    case 429:
      return COPY_CARRITO.demasiadas;
    default:
      return COPY_CARRITO.errorGuardar;
  }
}

export function mensajeAviso(aviso: AvisoCarrito): string {
  return aviso === "lineas" ? COPY_CARRITO.lineas : COPY_CARRITO.cantidad;
}
