/**
 * Lógica pura de las secciones de vidriera (`tipos.ts`): vigencia, cuenta regresiva, rangos de
 * precio, total de un combo y la sugerencia para llegar al envío gratis. Sin `next/*` ni base:
 * la usan los componentes de servidor, los de cliente y los tests.
 */
import type { Product } from "@/data/products";
import { fmtPrecioCorto } from "@/lib/format";
import { nombreDeLinea } from "@/lib/nombre-linea";
import type { ItemReel, LineaCombo } from "./tipos";

const normalizar = (sku: string) => sku.trim().toUpperCase();

/** SKUs normalizados, sin vacíos ni repetidos, en el orden en que se cargaron. */
export function skusUnicos(skus: readonly (string | undefined)[]): string[] {
  return [...new Set(skus.filter((s): s is string => typeof s === "string").map(normalizar).filter(Boolean))];
}

/**
 * Productos por SKU normalizado. Un modelo con variantes agrupadas también se encuentra por los
 * códigos de sus variantes (`codigosElegidos`).
 */
export function porSku<T extends Pick<Product, "sku" | "codigosElegidos">>(productos: readonly T[]): Map<string, T> {
  const mapa = new Map<string, T>();
  for (const p of productos) {
    for (const c of [p.sku, ...(p.codigosElegidos ?? [])]) if (c && !mapa.has(normalizar(c))) mapa.set(normalizar(c), p);
  }
  return mapa;
}

/** La línea del carrito de un producto del catálogo (lo mismo que arma la card al tocar «Agregar»). */
export function lineaCarrito(
  p: Pick<Product, "id" | "name" | "brand" | "price" | "images" | "campania"> & { opcion?: string | null },
): { id: string; name: string; brand: string; price: number; image?: string; precioHasta?: string } {
  return {
    id: p.id,
    name: nombreDeLinea(p),
    brand: p.brand,
    price: p.price,
    ...(p.images?.[0]?.url ? { image: p.images[0].url } : {}),
    ...(p.campania ? { precioHasta: p.campania.fin } : {}),
  };
}

export function buscarPorSku<T>(mapa: Map<string, T>, sku: string | undefined): T | undefined {
  return sku ? mapa.get(normalizar(sku)) : undefined;
}

/** ¿Se puede vender hoy? Con precio, y con stock o venta sin stock habilitada. */
export function sePuedeVender(p: Pick<Product, "price" | "stock" | "ventaSinStock"> | undefined): boolean {
  return !!p && p.price > 0 && (p.stock !== "out" || !!p.ventaSinStock);
}

/** Los códigos de un video, en orden: `skus` si está, si no el `sku` de antes. */
export function skusDeReel(i: Pick<ItemReel, "sku" | "skus">): string[] {
  return i.skus?.length ? i.skus : i.sku ? [i.sku] : [];
}

/**
 * Los videos que se muestran, cada uno con sus productos que hoy se pueden vender. Un video sin
 * productos a propósito va solo (`productos: []`). Un video con productos de los que ninguno se
 * puede vender se saca: la sección promete un «+» que lo suma al carrito, y vuelve solo cuando
 * alguno vuelve a venderse.
 */
export function videosConProducto<T extends Pick<Product, "sku" | "codigosElegidos" | "price" | "stock" | "ventaSinStock">>(
  items: readonly ItemReel[],
  productos: Map<string, T>,
): (ItemReel & { productos: T[] })[] {
  return items.flatMap((i): (ItemReel & { productos: T[] })[] => {
    const skus = skusDeReel(i);
    if (skus.length === 0) return [{ ...i, productos: [] }];
    const vendibles = skus.map((s) => buscarPorSku(productos, s)).filter((p): p is T => !!p && sePuedeVender(p));
    const unicos = vendibles.filter((p, n) => vendibles.indexOf(p) === n);
    return unicos.length > 0 ? [{ ...i, productos: unicos }] : [];
  });
}

// ── Fechas ────────────────────────────────────────────────────────────────

/** ¿Sigue vigente? Sin fecha de fin, siempre. Una fecha inválida no apaga nada. */
export function vigente(hasta: string | undefined, ahora: number): boolean {
  if (!hasta) return true;
  const fin = Date.parse(hasta);
  return Number.isNaN(fin) || fin > ahora;
}

export type Restante = { dias: number; horas: number; minutos: number; segundos: number };

/** Lo que falta hasta `hasta`, o null si no hay fecha o ya pasó. */
export function restante(hasta: string | undefined, ahora: number): Restante | null {
  if (!hasta) return null;
  const fin = Date.parse(hasta);
  if (Number.isNaN(fin) || fin <= ahora) return null;
  const s = Math.floor((fin - ahora) / 1000);
  return { dias: Math.floor(s / 86400), horas: Math.floor(s / 3600) % 24, minutos: Math.floor(s / 60) % 60, segundos: s % 60 };
}

/** Hora argentina fija (sin horario de verano desde 2009): el día que ve el cliente en el local. */
const OFFSET_AR_MS = -3 * 3600 * 1000;

/** Días de calendario (en Argentina) entre hoy y `fecha` (AAAA-MM-DD). Null si la fecha no es válida. */
export function diasHasta(fecha: string | undefined, ahora: number): number | null {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null;
  const objetivo = Date.parse(`${fecha}T00:00:00Z`);
  if (Number.isNaN(objetivo)) return null;
  const hoy = new Date(ahora + OFFSET_AR_MS);
  const hoyUtc = Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate());
  return Math.round((objetivo - hoyUtc) / 86_400_000);
}

/**
 * Reemplaza `{dias}` por «18 días» («1 día»; «Faltan» pasa a «Falta» con uno). Si la fecha ya pasó
 * (o es hoy) la frase con `{dias}` no tiene sentido: se devuelve undefined y no se muestra.
 */
export function textoConDias(texto: string | undefined, fecha: string | undefined, ahora: number): string | undefined {
  if (!texto || !texto.includes("{dias}")) return texto;
  const dias = diasHasta(fecha, ahora);
  if (dias === null || dias <= 0) return undefined;
  if (dias === 1) return texto.replace(/\bFaltan(\s+\{dias\})/g, "Falta$1").replace(/\{dias\}/g, "1 día");
  return texto.replace(/\{dias\}/g, `${dias} días`);
}

// ── Precios ───────────────────────────────────────────────────────────────

/** Precio que se ve en grande (con IVA si se conoce), igual que la card del catálogo. */
export function precioVisible(p: Pick<Product, "price" | "precioFinal">): number {
  return p.precioFinal ?? p.price;
}

/** Precio con el medio destacado (Transferencia), con IVA si se conoce. Null si no hay. */
export function precioConMedio(p: Pick<Product, "precioMedio">): number | null {
  return p.precioMedio ? (p.precioMedio.precioFinal ?? p.precioMedio.price) : null;
}

/** "$ 43.153" y "92": la parte entera grande y los centavos chicos, como el precio del DS. */
export function partesPrecio(n: number): { entero: string; centavos: string | null } {
  const redondeado = Math.round(n * 100) / 100;
  const entero = Math.trunc(redondeado);
  const centavos = Math.round((redondeado - entero) * 100);
  return { entero: fmtPrecioCorto(entero), centavos: centavos > 0 ? String(centavos).padStart(2, "0") : null };
}

export type RangoPrecio<T> = { etiqueta: string; productos: T[] };

/**
 * Reparte los productos en rangos por precio visible: con cortes [30000, 80000] quedan «Hasta
 * $ 30.000», «$ 30.000 a $ 80.000» y «Más de $ 80.000». Los rangos vacíos no se devuelven. El
 * orden dentro de cada rango es el que cargó el comercio.
 */
export function repartirPorRangos<T extends Pick<Product, "price" | "precioFinal">>(
  productos: readonly T[],
  cortes: readonly number[],
): RangoPrecio<T>[] {
  const limites = [...new Set(cortes.filter((c) => Number.isFinite(c) && c > 0))].sort((a, b) => a - b);
  const rangos: RangoPrecio<T>[] = [];
  for (let i = 0; i <= limites.length; i++) {
    const desde = i === 0 ? 0 : limites[i - 1];
    const hasta = i === limites.length ? Infinity : limites[i];
    const etiqueta =
      i === 0 && limites.length > 0
        ? `Hasta ${fmtPrecioCorto(hasta)}`
        : hasta === Infinity
          ? limites.length > 0
            ? `Más de ${fmtPrecioCorto(desde)}`
            : "Todos"
          : `${fmtPrecioCorto(desde)} a ${fmtPrecioCorto(hasta)}`;
    const dentro = productos.filter((p) => {
      const v = precioVisible(p);
      return v >= desde && v < hasta;
    });
    if (dentro.length > 0) rangos.push({ etiqueta, productos: dentro });
  }
  return rangos;
}

export type LineaResuelta<T> = { producto: T; cantidad: number };

export type TotalCombo = {
  /** Total con el precio visible de cada producto (y el descuento por cantidad, si alcanza). */
  total: number;
  /** Total con el medio destacado; null si algún producto no tiene ese precio. */
  totalMedio: number | null;
  /** Nombre del medio destacado («Transferencia»), si todos lo comparten. */
  medio: string | null;
  /** Suma sin el descuento por cantidad (para tachar), o null si no hubo descuento. */
  sinDescuento: number | null;
  unidades: number;
};

/** Factor del descuento por cantidad de la campaña, si la cantidad lo alcanza. */
function factorPorCantidad(p: Pick<Product, "porCantidad">, cantidad: number): number {
  const pc = p.porCantidad;
  return pc && cantidad >= pc.minimo ? 1 - pc.pct / 100 : 1;
}

/**
 * Las líneas del combo con su producto. Si falta alguno (oculto, borrado) o alguno no se puede
 * vender (sin stock y sin venta a pedido), el combo no se ofrece: devuelve null.
 */
export function resolverCombo<T extends Pick<Product, "sku" | "stock" | "ventaSinStock">>(
  lineas: readonly LineaCombo[],
  mapa: Map<string, T>,
): LineaResuelta<T>[] | null {
  if (lineas.length === 0) return null;
  const resueltas: LineaResuelta<T>[] = [];
  for (const l of lineas) {
    const producto = buscarPorSku(mapa, l.sku);
    if (!producto) return null;
    if (producto.stock === "out" && !producto.ventaSinStock) return null;
    resueltas.push({ producto, cantidad: Math.max(1, Math.floor(l.cantidad)) });
  }
  return resueltas;
}

/** Total del combo, el mismo que va a cotizar el carrito (precio visible × cantidad, con su campaña). */
export function totalCombo<T extends Pick<Product, "price" | "precioFinal" | "precioMedio" | "porCantidad">>(
  lineas: readonly LineaResuelta<T>[],
): TotalCombo {
  let total = 0;
  let sinDescuento = 0;
  let totalMedio: number | null = 0;
  const medios = new Set<string>();
  let unidades = 0;
  for (const { producto, cantidad } of lineas) {
    const f = factorPorCantidad(producto, cantidad);
    const visible = precioVisible(producto);
    total += visible * cantidad * f;
    sinDescuento += visible * cantidad;
    unidades += cantidad;
    const conMedio = precioConMedio(producto);
    if (conMedio === null || totalMedio === null) totalMedio = null;
    else totalMedio += conMedio * cantidad * f;
    if (producto.precioMedio) medios.add(producto.precioMedio.nombre);
  }
  const redondear = (n: number) => Math.round(n * 100) / 100;
  return {
    total: redondear(total),
    totalMedio: totalMedio === null ? null : redondear(totalMedio),
    medio: medios.size === 1 && totalMedio !== null ? [...medios][0] : null,
    sinDescuento: sinDescuento - total > 0.5 ? redondear(sinDescuento) : null,
    unidades,
  };
}

// ── Envío gratis ──────────────────────────────────────────────────────────

/**
 * Lo mínimo que un producto suma al subtotal sin impuestos del carrito: el carrito cotiza con la
 * lista general o, con Transferencia activa, con la de ese medio (más barata). Se toma la menor para
 * que la sugerencia cubra lo que falta en cualquiera de las dos.
 */
function aporteMinimo(p: Pick<Product, "price" | "precioMedio">): number {
  return Math.min(p.price, p.precioMedio?.price ?? Infinity);
}

/**
 * El producto que le conviene sumar al carrito para llegar al envío gratis: con stock, que no esté
 * ya en el carrito y cuyo precio NETO (el mínimo del envío gratis es sin impuestos) cubra lo que
 * falta en cualquier lista con la que cotice el carrito, el más barato de esos. Si ninguno alcanza,
 * null (no se sugiere algo que no resuelve). Un producto que cuesta más del triple de lo que falta
 * tampoco: sumar $ 300.000 para ahorrarse el envío no es una sugerencia, es un empujón.
 */
export function sugerenciaEnvioGratis<T extends Pick<Product, "id" | "price" | "stock" | "precioMedio">>(
  faltanteSinIva: number,
  candidatos: readonly T[],
  enCarrito: ReadonlySet<string>,
): T | null {
  if (!(faltanteSinIva > 0)) return null;
  const tope = faltanteSinIva * 3;
  let mejor: T | null = null;
  for (const p of candidatos) {
    const aporte = aporteMinimo(p);
    if (p.stock === "out" || enCarrito.has(p.id) || !(aporte >= faltanteSinIva) || p.price > tope) continue;
    if (!mejor || aporte < aporteMinimo(mejor)) mejor = p;
  }
  return mejor;
}
