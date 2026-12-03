/**
 * Carrito por usuario de Clerk (`shop.carts`). SOLO servidor (usa la base).
 *
 * Toda consulta pasa por `deEsteUsuario`: tenant del entorno + usuario de
 * Clerk (el mismo patrón que `favoritos.ts` y `direcciones-envio-db.ts`). El
 * usuario lo decide SIEMPRE quien llama con la sesión (`auth()`), nunca el body.
 *
 * Concurrencia optimista: `version` sube en 1 con cada escritura y el reemplazo
 * sólo aplica si trae la versión vigente. Si no, no se toca nada y se devuelve
 * el carrito actual para que el cliente lo adopte.
 */
import type { Product } from "@/data/products";
import { campaniasVigentes } from "./campanias/vigentes";
import { SIN_MEDIOS_PRECIO } from "./medios-precio";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { carts } from "@/db/schema";
import { getProductosPorIds } from "./catalog";
import { nombreDeLinea } from "./nombre-linea";
import { variantesSelector } from "./variantes-flag";
import { preciosPrivados } from "./precios-privados-repo";
import {
  mergeMax,
  normalizarCarrito,
  type AvisoCarrito,
  type CartItem,
  type LineaCarrito,
} from "./carrito-cliente";
import { shopTenantId } from "./tenant";
import { shopCuentaPrecios } from "@/lib/cuenta-alegra";

type Db = ReturnType<typeof getDb>;
/** La transacción expone la misma API de consultas que el cliente. */
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** `cupon`: código guardado tal como se ingresó (`limpiarCupon`); null = sin cupón. */
export type CarritoServidor = { items: LineaCarrito[]; version: number; cupon: string | null };

export type ResultadoReemplazo =
  | { ok: true; carrito: CarritoServidor; avisos: AvisoCarrito[] }
  | { ok: false; actual: CarritoServidor };

const t = carts;
const VACIO: CarritoServidor = { items: [], version: 0, cupon: null };
const COLUMNAS = { items: t.items, version: t.version, cupon: t.cupon };
const siguienteVersion = sql`${t.version} + 1`;

/**
 * `con_items_desde` de la fila tras escribir `n` ítems, resuelto en el mismo UPDATE (sin leer antes:
 * atómico bajo la concurrencia optimista): vacío -> NULL; con ítems -> conserva el que tenía y, si no
 * tenía (vacío hasta ahora, o fila anterior a la migración 0041 sin backfill), fija `now()`.
 */
const desdeSql = (n: number) => (n === 0 ? sql`null` : sql`coalesce(${t.conItemsDesde}, now())`);

function deEsteUsuario(clerkUserId: string) {
  return and(eq(t.tenantId, shopTenantId()), eq(t.clerkUserId, clerkUserId));
}

/**
 * Lo guardado en el jsonb se re-normaliza al leer: una fila editada a mano (o
 * de una versión anterior) no llega rota al cliente.
 */
function lineasGuardadas(raw: unknown): LineaCarrito[] {
  if (!Array.isArray(raw)) return [];
  const lineas = raw.flatMap((i): LineaCarrito[] => {
    if (!i || typeof i !== "object") return [];
    const { id, qty } = i as { id?: unknown; qty?: unknown };
    return typeof id === "string" && typeof qty === "number" ? [{ id, qty }] : [];
  });
  return normalizarCarrito(lineas).items;
}

async function leerCon(db: Db | Tx, clerkUserId: string): Promise<CarritoServidor> {
  const [fila] = await db.select(COLUMNAS).from(t).where(deEsteUsuario(clerkUserId)).limit(1);
  return fila ? { items: lineasGuardadas(fila.items), version: fila.version, cupon: fila.cupon ?? null } : VACIO;
}

/** El carrito del usuario; sin fila, vacío en versión 0. */
export async function leerCarrito(clerkUserId: string): Promise<CarritoServidor> {
  return leerCon(getDb(), clerkUserId);
}

/**
 * Reemplaza el carrito entero si `version` es la vigente. Normaliza antes de
 * escribir (duplicados suman, topes con aviso).
 *
 * Con `version = 0` y sin fila, el primer guardado inserta en versión 1; si
 * otra pestaña insertó en el medio, el `on conflict do nothing` no devuelve
 * fila y cae en el conflicto como cualquier versión vieja.
 */
export async function reemplazarCarrito(
  clerkUserId: string,
  version: number,
  entrada: readonly LineaCarrito[],
  /** Código de cupón (ya limpio); null lo quita; ausente = no se toca. */
  cupon?: string | null,
): Promise<ResultadoReemplazo> {
  const { items, avisos } = normalizarCarrito(entrada);
  const db = getDb();

  const [actualizada] = await db
    .update(t)
    .set({ items, version: siguienteVersion, conItemsDesde: desdeSql(items.length), updatedAt: new Date(), ...(cupon !== undefined ? { cupon } : {}) })
    .where(and(deEsteUsuario(clerkUserId), eq(t.version, version)))
    .returning({ version: t.version, cupon: t.cupon });
  if (actualizada) return { ok: true, carrito: { items, version: actualizada.version, cupon: actualizada.cupon ?? null }, avisos };

  if (version === 0) {
    const [creada] = await db
      .insert(t)
      .values({
        tenantId: shopTenantId(),
        clerkUserId,
        items,
        version: 1,
        conItemsDesde: items.length ? new Date() : null,
        cupon: cupon ?? null,
      })
      .onConflictDoNothing({ target: [t.tenantId, t.clerkUserId] })
      .returning({ version: t.version });
    if (creada) return { ok: true, carrito: { items, version: creada.version, cupon: cupon ?? null }, avisos };
  }

  return { ok: false, actual: await leerCon(db, clerkUserId) };
}

/**
 * Une el carrito de invitado con el del servidor (cantidad máxima por
 * producto), de forma atómica: asegura la fila, la bloquea con `for update` y
 * escribe dentro de la misma transacción. Siempre sube la versión, aunque el
 * resultado no cambie (el merge es idempotente; la versión no).
 */
export async function mergearCarrito(
  clerkUserId: string,
  invitado: readonly LineaCarrito[],
  /** El cupón del invitado: gana sólo si el servidor no tenía uno. */
  cuponInvitado?: string | null,
): Promise<CarritoServidor & { avisos: AvisoCarrito[] }> {
  return getDb().transaction(async (tx) => {
    // Sin esta fila previa, dos primeros merges simultáneos no tendrían nada
    // que bloquear y chocarían en el insert.
    await tx
      .insert(t)
      .values({ tenantId: shopTenantId(), clerkUserId, items: [], version: 0 })
      .onConflictDoNothing({ target: [t.tenantId, t.clerkUserId] });

    const [fila] = await tx
      .select(COLUMNAS)
      .from(t)
      .where(deEsteUsuario(clerkUserId))
      .limit(1)
      .for("update");

    const { items, avisos } = mergeMax(lineasGuardadas(fila?.items), invitado);
    const cupon = fila?.cupon ?? cuponInvitado ?? null;

    const [actualizada] = await tx
      .update(t)
      .set({ items, cupon, version: siguienteVersion, conItemsDesde: desdeSql(items.length), updatedAt: new Date() })
      .where(deEsteUsuario(clerkUserId))
      .returning({ version: t.version });
    if (!actualizada) throw new Error("El carrito desapareció durante el merge");

    return { items, version: actualizada.version, cupon, avisos };
  });
}

/**
 * Vacía el carrito del usuario dentro de la transacción de `crearPedido`. No
 * borra la fila: con `version + 1`, un dispositivo con una versión vieja recibe
 * conflicto y adopta el carrito vacío. Sin fila, no hace nada.
 */
export async function vaciarCarritoTx(tx: Tx | Db, clerkUserId: string): Promise<void> {
  await tx
    .update(t)
    .set({ items: [], cupon: null, version: siguienteVersion, conItemsDesde: null, updatedAt: new Date() })
    .where(deEsteUsuario(clerkUserId));
}

/**
 * Nombre, marca y precio referencial del espejo del catálogo. Con `idListaPrivada` (comprador de
 * cuenta corriente con lista enlazada, resuelta en el servidor) el precio es el NETO de su lista
 * privada, o 0 si el producto no tiene precio en ella (la cotización lo marca "Consulte"); sin ella,
 * el público. Sin `soloActivos`: un producto despublicado sigue en el carrito y la cotización lo
 * marca. Los que ya no están en el espejo se devuelven con `faltante: true`, no desaparecen en
 * silencio.
 */
export async function enriquecer(
  lineas: readonly LineaCarrito[],
  idListaPrivada?: string | null,
): Promise<CartItem[]> {
  if (lineas.length === 0) return [];
  const ids = lineas.map((l) => l.id);
  // Flag `variantes-selector`: la línea de una variante se llama "Modelo / Opción", con su foto si tiene.
  const [agrupar, campanias] = await Promise.all([variantesSelector(), campaniasVigentes()]);
  // Campañas activas: el precio de referencia de la línea es el de campaña (el que se cobra).
  const conCampanias = campanias.length ? { mediosPrecio: { ...SIN_MEDIOS_PRECIO, campanias } } : {};
  const [productos, privados] = await Promise.all([
    agrupar || campanias.length ? getProductosPorIds(shopCuentaPrecios(), ids, { ...(agrupar ? { agrupar: true } : {}), ...conCampanias }) : getProductosPorIds(shopCuentaPrecios(), ids),
    idListaPrivada ? preciosPrivados(idListaPrivada, ids) : Promise.resolve(null),
  ]);
  return lineas.map(({ id, qty }) => {
    const p = productos.get(id);
    return p
      ? {
          id,
          qty,
          name: nombreDeLinea(p),
          brand: p.brand,
          // Fuera de la cuenta de precios de esta tienda (E5): sin precio, ni el privado (la cotización la marca sin stock).
          price: p.fueraDeCuenta ? 0 : privados ? menorConCampania(p, privados.get(id) ?? 0) : p.price,
          // Precio de campaña: vale hasta el fin de la campaña (el mini-carrito no lo muestra después).
          ...(p.campania && (!privados || menorConCampania(p, privados.get(id) ?? 0) === p.price) ? { precioHasta: p.campania.fin } : {}),
          image: p.images?.[0]?.url,
        }
      : { id, qty, name: "", brand: "", price: 0, faltante: true };
  });
}

/** Decisión B (campañas de precios): una cuenta privada paga el menor entre su privado y el de campaña. */
function menorConCampania(p: Product, privado: number): number {
  return p.campania && privado > 0 && p.price < privado ? p.price : privado;
}
