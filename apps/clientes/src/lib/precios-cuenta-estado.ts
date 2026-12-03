/**
 * Estado del precio de la cuenta en el navegador (change `listas-cuenta-corriente`). Puro: lo usa el
 * hook `usePreciosCuenta` y se prueba sin DOM.
 *
 * El catálogo sale de una caché compartida con el precio PÚBLICO. Quien tiene una lista privada ve
 * otro precio, que llega recién por `/api/precios-cuenta`. Para no mostrarle el público y después
 * cambiárselo (parpadeo), mientras el overlay no llega, un visitante con sesión ve un MARCADOR en
 * lugar del precio. Un anónimo nunca ve marcador. Si el overlay falla o dice que no hay lista
 * privada, queda el público: el marcador nunca es eterno.
 */
import type { Product } from "@/data/products";
import type { PrecioCuenta } from "./precio-cuenta";
import { precioGeneralTachado, precioPublicoMasAlto } from "./precio-cliente";

/** Lo que se sabe de un id: precio privado, sin precio en la lista (Consulte) o "rige el público". */
export type ValorCuenta = PrecioCuenta | null | "publico";

export type EstadoPrecioCuenta =
  | { tipo: "pendiente" }
  | { tipo: "privado"; precio: PrecioCuenta }
  | { tipo: "consulte" };

/**
 * `undefined` = rige el precio público (sin marcador). `sinLista` = el servidor ya dijo que este
 * visitante no tiene lista privada.
 */
export function estadoDe(
  id: string,
  cache: ReadonlyMap<string, ValorCuenta>,
  ctx: { sinLista: boolean; sesion: boolean },
): EstadoPrecioCuenta | undefined {
  const v = cache.get(id);
  if (v === "publico") return undefined;
  if (v === null) return { tipo: "consulte" };
  if (v !== undefined) return { tipo: "privado", precio: v };
  if (ctx.sinLista || !ctx.sesion) return undefined;
  return { tipo: "pendiente" };
}

/**
 * ¿Hay sesión de Clerk? Se lee de la cookie `__client_uat` (no HttpOnly): su valor es 0 sin sesión y
 * un timestamp con sesión. Es sólo una PISTA para decidir si mostrar el marcador; el precio privado
 * lo decide siempre el servidor desde la sesión verdadera.
 */
export function sesionPorCookie(cookie: string): boolean {
  const m = /(?:^|;\s*)__client_uat(?:_[A-Za-z0-9]+)?=(\d+)/.exec(cookie);
  return m != null && Number(m[1]) > 0;
}

/**
 * El producto con el precio de la cuenta aplicado. Con precio privado: `price`/`precioFinal` pasan
 * a ser los de su lista (se muestra siempre, aunque sea mayor; si es MENOR que el público más
 * alto, ése va tachado en `oldPrice`: ver `precio-cliente.ts`; salvo que una campaña de
 * precios lo deje más barato, que gana y tacha el privado) y se ocultan
 * "$X con medio", cuotas y descuentos por medio. Consulte: sin precio (la ficha ya dice "Consulte" y
 * bloquea el agregado). Sin estado, o fuera de cuenta (`fueraDeCuenta`), devuelve el mismo objeto.
 */
export function aplicarEstadoPrecio(p: Product, estado: EstadoPrecioCuenta | undefined): Product {
  // Fuera de la cuenta de precios de esta tienda (E5): agotado y sin precio para todos, también con
  // lista privada (ni precio privado, ni "Consulte", ni marcador).
  if (!estado || p.fueraDeCuenta) return p;
  const sinMedios = {
    precioMedio: undefined,
    preciosMedios: undefined,
    preciosFormaModal: undefined,
    preciosOfflineModal: undefined,
    cuotasSinInteres: undefined,
    oldPrice: undefined,
    discount: undefined,
    // Campaña de precios: sólo si gana (abajo); nunca un badge sobre un precio que no se ve.
    campania: undefined,
    // Descuento por cantidad: el % es contra el público, no contra su lista; no se le anuncia (el
    // carrito igual le cobra el menor si llega al mínimo, como el resolver).
    porCantidad: undefined,
  };
  if (estado.tipo === "privado") {
    // Decisión B (campañas): paga el menor entre su privado y el de campaña de la lista general (el
    // `price` del producto ya es ése). Si gana la campaña, se tacha SU privado y el % es contra él.
    const privado = estado.precio.price;
    if (p.campania && p.price > 0 && p.price < privado) {
      return {
        ...p,
        ...sinMedios,
        oldPrice: estado.precio.precioFinal ?? privado,
        campania: { ...p.campania, pct: Math.floor((1 - p.price / privado) * 100 + 1e-9) },
        precioCuenta: "privado",
      };
    }
    // El público sale del producto TAL COMO VINO del catálogo (antes de pisarle medios y precio).
    const tachado = precioGeneralTachado(
      estado.precio.precioFinal ?? privado,
      precioPublicoMasAlto(p),
    );
    return {
      ...p,
      ...sinMedios,
      price: privado,
      precioFinal: estado.precio.precioFinal,
      ...(tachado != null ? { oldPrice: tachado } : {}),
      precioCuenta: "privado",
    };
  }
  if (estado.tipo === "consulte") {
    return { ...p, ...sinMedios, price: 0, precioFinal: undefined, precioCuenta: "consulte" };
  }
  return { ...p, ...sinMedios, precioCuenta: "pendiente" };
}

/**
 * Qué muestra la fila de un producto en el desplegable de la búsqueda, a la derecha: «Sin stock» si
 * está fuera de la cuenta de precios de la tienda (E5), el marcador mientras llega el precio de la
 * cuenta, «Consulte» sin precio en su lista, o el precio (final con IVA si se conoce). `p` ya viene
 * con el estado de la cuenta aplicado (`aplicarEstadoPrecio`).
 */
export type PrecioSugerencia = { tipo: "sin_stock" } | { tipo: "pendiente" } | { tipo: "consulte" } | { tipo: "precio"; valor: number };

export function precioDeSugerencia(p: Pick<Product, "fueraDeCuenta" | "precioCuenta" | "precioFinal" | "price">): PrecioSugerencia {
  if (p.fueraDeCuenta) return { tipo: "sin_stock" };
  if (p.precioCuenta === "pendiente") return { tipo: "pendiente" };
  if (p.precioCuenta === "consulte") return { tipo: "consulte" };
  return { tipo: "precio", valor: p.precioFinal ?? p.price };
}

