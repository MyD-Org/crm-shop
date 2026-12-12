"use server";

import { campaniasShop, campaniasVigentes, type CampaniaShop } from "./campanias/vigentes";
import { randomUUID } from "node:crypto";
import { updateTag } from "next/cache";
import { TAG_HOME } from "@/lib/cache-tags";
import { esAdmin } from "@/lib/auth";
import { buscarEnShop } from "@/lib/busqueda-v2/motor-servidor";
import { getProductosPorSkus } from "@/lib/catalog";
import { flagsPublicos } from "@/lib/flags-publicos";
import {
  KEY_LEGAL,
  KEY_OCULTAS,
  KEY_ORDEN,
  ORDEN_HOME,
  SECCIONES_HOME,
  VISIBILIDADES,
  combinarContenidoHome,
  defaultsHomeDe,
  erroresSeccion,
  resolverVisibilidad,
  validarDatosLegales,
  type SeccionHome,
} from "@/data/home-defaults";
import { KEY_FOOTER, validarDatosFooter } from "@/data/footer";
import { KEY_DECORACION, validarDecoracion } from "@/data/decoracion";
import { errorOrden } from "@/lib/orden-secciones";
import { borrarSeccionHome, guardarSeccionHome, leerSeccionHome } from "@/lib/home-guardar";
import {
  ANCHOS_IMAGEN_HOME,
  MAX_BYTES_VIDEO_HOME,
  TIPOS_VIDEO_HOME,
  getShopMediaR2,
  homeImagenKey,
  homeVideoKey,
  urlPublicaHome,
  type TipoVideoHome,
} from "@/lib/shop-media";
import { shopTenantId } from "@/lib/tenant";
import { getMarca } from "@/lib/marca";
import { precioPrincipal } from "@/lib/promociones/promo";
import { stockEnSucursal, sucursalesDePromo, type SucursalPromo } from "@/lib/promociones/stock";
import { sucursalesCacheadas } from "@/lib/sucursales-datos";
import { shopCuentaPrecios } from "@/lib/cuenta-alegra";

export type ResultadoGuardar =
  | { ok: true; updatedAt: string | null }
  | { ok: false; errores: string[] };

export type ResultadoLeerSeccion = { ok: true; valor: unknown } | { ok: false; error: string };

export type ResultadoFirma =
  | {
      ok: true;
      /** Una firma por variante pedida, en el mismo orden. */
      subidas: { ancho: number; key: string; url: string; headers: Record<string, string> }[];
      /** URL pública de la variante MÁS GRANDE: es la que se guarda en el contenido. */
      urlPublica: string;
    }
  | { ok: false; errores: string[] };

/** Un producto del catálogo, tal como lo necesita el selector de destacados. */
export type ProductoBusqueda = { sku: string; nombre: string; foto?: string };

export type ResultadoBusquedaProductos =
  | { ok: true; productos: ProductoBusqueda[] }
  | { ok: false; errores: string[] };

const SIN_PERMISO = "No tiene permisos para editar la página de inicio.";
const SECCION_DESCONOCIDA = "La sección indicada no existe.";
const VISIBILIDAD_DESCONOCIDA = "Indique dónde se muestra la sección.";
const ERROR_GUARDAR = "No se pudo guardar la sección. Inténtelo de nuevo.";
const R2_NO_CONFIGURADO = "El almacenamiento de imágenes no está configurado. Avise al administrador.";
const TAMANO_INVALIDO = "La imagen supera el tamaño permitido (5 MB).";
const ERROR_FIRMA = "No se pudo preparar la subida. Inténtelo de nuevo.";
const ERROR_BUSQUEDA = "No se pudo buscar productos. Inténtelo de nuevo.";
const SIN_PERMISO_SECCION = "No tiene permisos para editar esta sección.";
const ERROR_LEER = "No se pudo cargar la sección. Inténtelo de nuevo.";
const SIN_PERMISO_LEGAL = "No tiene permisos para editar los datos legales.";
const ERROR_GUARDAR_LEGAL = "No se pudieron guardar los datos legales. Inténtelo de nuevo.";
const SIN_PERMISO_FOOTER = "No tiene permisos para editar el pie de página.";
const SIN_PERMISO_DECORACION = "No tiene permisos para cambiar la apariencia de la tienda.";
const ERROR_GUARDAR_DECORACION = "No se pudo guardar la apariencia de la tienda. Inténtelo de nuevo.";
const ERROR_GUARDAR_FOOTER = "No se pudo guardar el pie de página. Inténtelo de nuevo.";

const TTL_FIRMA_S = 600;
const MAX_BYTES_VARIANTE = 5 * 1024 * 1024;
const VIDEO_INVALIDO = "El video tiene que ser MP4 o WebM de hasta 40 MB.";
/** Tope de resultados del selector: alcanza para elegir a mano, sin paginar. */
const LIMITE_BUSQUEDA_PRODUCTOS = 20;
/** Tope de destacados (el mismo que `cantidad` en el editor). */
const LIMITE_SKUS_ELEGIDOS = 24;

function esSeccionValida(seccion: string): boolean {
  return (SECCIONES_HOME as readonly string[]).includes(seccion);
}

/**
 * Datos de UNA sección para el editor, tal como los ve la home (fila de
 * home_content mergeada con el default, mismo `combinarContenidoHome`). El
 * Dialog la pide al abrirse: así la home no manda los datos del editor en su
 * payload ni necesita saber si quien la mira es admin (performance-mobile-shop
 * 4a). Solo admin. Nunca lanza.
 */
export async function leerSeccionParaEditar(seccion: string): Promise<ResultadoLeerSeccion> {
  if (!(await esAdmin())) return { ok: false, error: SIN_PERMISO_SECCION };
  if (!esSeccionValida(seccion)) return { ok: false, error: SECCION_DESCONOCIDA };

  try {
    const payload = await leerSeccionHome(seccion);
    const filas = payload === undefined ? [] : [{ key: seccion, payload }];
    return { ok: true, valor: combinarContenidoHome(filas, defaultsHomeDe(await getMarca()))[seccion as SeccionHome] };
  } catch (err) {
    console.error(`[home-acciones] no se pudo leer ${seccion}:`, err);
    return { ok: false, error: ERROR_LEER };
  }
}

/**
 * Guarda una sección completa de la home. `navBadge` admite `payload: null`
 * (= apagar el badge; se persiste como jsonb 'null', ver `home-guardar.ts`).
 * Nunca lanza hacia quien la llama.
 */
export async function guardarSeccion(seccion: string, payload: unknown): Promise<ResultadoGuardar> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO] };
  if (!esSeccionValida(seccion)) return { ok: false, errores: [SECCION_DESCONOCIDA] };

  if (!(seccion === "navBadge" && payload === null)) {
    const errores = erroresSeccion(seccion, payload);
    if (errores.length > 0) return { ok: false, errores };
  }

  try {
    const { updatedAt } = await guardarSeccionHome(seccion, payload);
    updateTag(TAG_HOME);
    return { ok: true, updatedAt: updatedAt?.toISOString() ?? null };
  } catch (err) {
    console.error(`[home-acciones] no se pudo guardar ${seccion}:`, err);
    return { ok: false, errores: [ERROR_GUARDAR] };
  }
}

/**
 * Borra la fila de una sección: vuelve al default de código. Para `navBadge`
 * el default trae badge, así que esto es "restablecer", no "apagar" (eso es
 * `guardarSeccion("navBadge", null)`). Nunca lanza.
 */
export async function restablecerSeccion(seccion: string): Promise<ResultadoGuardar> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO] };
  if (!esSeccionValida(seccion)) return { ok: false, errores: [SECCION_DESCONOCIDA] };

  try {
    await borrarSeccionHome(seccion);
    updateTag(TAG_HOME);
    return { ok: true, updatedAt: null };
  } catch (err) {
    console.error(`[home-acciones] no se pudo restablecer ${seccion}:`, err);
    return { ok: false, errores: [ERROR_GUARDAR] };
  }
}

/**
 * Orden de las secciones del cuerpo de la home ("Ordenar secciones" de la barra de edición): una
 * permutación exacta de `ORDEN_HOME`, en su propia fila (`orden`). Nunca lanza.
 */
export async function guardarOrdenHome(orden: unknown): Promise<ResultadoGuardar> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO] };
  const error = errorOrden(orden, ORDEN_HOME);
  if (error) return { ok: false, errores: [error] };
  try {
    const { updatedAt } = await guardarSeccionHome(KEY_ORDEN, { secciones: orden });
    updateTag(TAG_HOME);
    return { ok: true, updatedAt: updatedAt?.toISOString() ?? null };
  } catch (err) {
    console.error("[home-acciones] no se pudo guardar el orden:", err);
    return { ok: false, errores: [ERROR_GUARDAR] };
  }
}

/**
 * Define dónde se ve una sección: siempre, solo en desktop, solo en mobile o
 * nunca. No toca el contenido de la sección: la visibilidad vive en su propia
 * fila (`ocultas`), así que "Restablecer valores originales" no la cambia.
 * Nunca lanza.
 */
export async function cambiarVisibilidadSeccion(seccion: string, visibilidad: string): Promise<ResultadoGuardar> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO] };
  if (!esSeccionValida(seccion)) return { ok: false, errores: [SECCION_DESCONOCIDA] };
  if (!(VISIBILIDADES as readonly string[]).includes(visibilidad)) return { ok: false, errores: [VISIBILIDAD_DESCONOCIDA] };

  try {
    const mapa = { ...resolverVisibilidad(await leerSeccionHome(KEY_OCULTAS)), [seccion]: visibilidad };
    const { updatedAt } = await guardarSeccionHome(KEY_OCULTAS, resolverVisibilidad(mapa));
    updateTag(TAG_HOME);
    return { ok: true, updatedAt: updatedAt?.toISOString() ?? null };
  } catch (err) {
    console.error(`[home-acciones] no se pudo cambiar la visibilidad de ${seccion}:`, err);
    return { ok: false, errores: [ERROR_GUARDAR] };
  }
}

/**
 * Guarda los datos legales del comercio (razón social, CUIT, domicilio, correo
 * y enlace del QR de Data Fiscal) en la fila `legal` de home_content. Invalida
 * el tag `home`: el footer los muestra en todas las páginas. Nunca lanza.
 */
export async function guardarDatosLegales(payload: unknown): Promise<ResultadoGuardar> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO_LEGAL] };

  const validado = validarDatosLegales(payload);
  if (!validado.ok) return validado;

  try {
    const { updatedAt } = await guardarSeccionHome(KEY_LEGAL, validado.datos);
    updateTag(TAG_HOME);
    return { ok: true, updatedAt: updatedAt?.toISOString() ?? null };
  } catch (err) {
    console.error("[home-acciones] no se pudieron guardar los datos legales:", err);
    return { ok: false, errores: [ERROR_GUARDAR_LEGAL] };
  }
}

/**
 * Guarda el contenido editable del footer (descripción, Contacto y barra
 * inferior) en la fila `footer` de home_content. Invalida el tag `home`: el
 * footer está en todas las páginas. Nunca lanza.
 */
export async function guardarFooter(payload: unknown): Promise<ResultadoGuardar> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO_FOOTER] };

  const validado = validarDatosFooter(payload);
  if (!validado.ok) return validado;

  try {
    const { updatedAt } = await guardarSeccionHome(KEY_FOOTER, validado.datos);
    updateTag(TAG_HOME);
    return { ok: true, updatedAt: updatedAt?.toISOString() ?? null };
  } catch (err) {
    console.error("[home-acciones] no se pudo guardar el footer:", err);
    return { ok: false, errores: [ERROR_GUARDAR_FOOTER] };
  }
}

/**
 * Prende o apaga la textura de piedra del sitio (fila `decoracion` de home_content, por sitio).
 * Invalida el tag `home`: la leen el login, el pie, el 404, el carrito y la home. Nunca lanza.
 */
export async function guardarDecoracion(payload: unknown): Promise<ResultadoGuardar> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO_DECORACION] };

  const validado = validarDecoracion(payload);
  if (!validado.ok) return validado;

  try {
    const { updatedAt } = await guardarSeccionHome(KEY_DECORACION, validado.datos);
    updateTag(TAG_HOME);
    return { ok: true, updatedAt: updatedAt?.toISOString() ?? null };
  } catch (err) {
    console.error("[home-acciones] no se pudo guardar la decoración:", err);
    return { ok: false, errores: [ERROR_GUARDAR_DECORACION] };
  }
}

/** Borra la fila `footer`: vuelve el footer de código. Nunca lanza. */
export async function restablecerFooter(): Promise<ResultadoGuardar> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO_FOOTER] };

  try {
    await borrarSeccionHome(KEY_FOOTER);
    updateTag(TAG_HOME);
    return { ok: true, updatedAt: null };
  } catch (err) {
    console.error("[home-acciones] no se pudo restablecer el footer:", err);
    return { ok: false, errores: [ERROR_GUARDAR_FOOTER] };
  }
}

/**
 * Firma los PUT directos a R2 para las variantes webp (800 y/o 1600 px) de UNA
 * imagen: todas comparten el mismo uuid (`v/{uuid}-800.webp`, `v/{uuid}-1600.webp`).
 * La key la arma el servidor (el cliente no elige key ni content-type). Devuelve
 * también la URL pública de la variante más grande. Nunca lanza.
 */
export async function firmarSubidaImagenHome(input: {
  variantes: { ancho: number; bytes: number }[];
}): Promise<ResultadoFirma> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO] };

  const r2 = getShopMediaR2();
  if (!r2) return { ok: false, errores: [R2_NO_CONFIGURADO] };

  const pedidas = Array.isArray(input?.variantes) ? input.variantes : [];
  const anchos = new Set<number>();
  const validas =
    pedidas.length > 0 &&
    pedidas.length <= ANCHOS_IMAGEN_HOME.length &&
    pedidas.every((v) => {
      const bytes = Number(v?.bytes);
      const ancho = Number(v?.ancho);
      const ok =
        Number.isInteger(bytes) &&
        bytes > 0 &&
        bytes <= MAX_BYTES_VARIANTE &&
        (ANCHOS_IMAGEN_HOME as readonly number[]).includes(ancho) &&
        !anchos.has(ancho);
      anchos.add(ancho);
      return ok;
    });
  if (!validas) return { ok: false, errores: [TAMANO_INVALIDO] };

  let tenantId: string;
  try {
    tenantId = shopTenantId();
  } catch {
    // Sin SHOP_TENANT_ID el Shop no opera; para el admin es el mismo caso
    // que "almacenamiento no configurado", no un error genérico.
    return { ok: false, errores: [R2_NO_CONFIGURADO] };
  }

  try {
    const id = randomUUID();
    const subidas: Extract<ResultadoFirma, { ok: true }>["subidas"] = [];
    for (const { ancho, bytes } of pedidas) {
      const key = homeImagenKey(tenantId, id, Number(ancho));
      const { url, headers } = await r2.presignPut(key, {
        contentType: "image/webp",
        contentLength: Number(bytes),
        ttlSeconds: TTL_FIRMA_S,
      });
      subidas.push({ ancho: Number(ancho), key, url, headers });
    }
    const mayor = subidas.reduce((a, b) => (b.ancho > a.ancho ? b : a));
    const urlPublica = urlPublicaHome(mayor.key);
    if (!urlPublica) return { ok: false, errores: [R2_NO_CONFIGURADO] };
    return { ok: true, subidas, urlPublica };
  } catch (err) {
    console.error("[home-acciones] no se pudo firmar la subida:", err);
    return { ok: false, errores: [ERROR_FIRMA] };
  }
}

export type ResultadoFirmaVideo =
  | { ok: true; url: string; headers: Record<string, string>; urlPublica: string }
  | { ok: false; errores: string[] };

/**
 * Firma la subida de UN video de la home (oferta de la semana, videos de Instagram) directo a R2,
 * igual que las imágenes: el navegador hace el PUT y el contenido guarda la URL pública. El key lo
 * arma el servidor (nunca el navegador) y el tamaño queda atado a la firma (`contentLength`).
 */
export async function firmarSubidaVideoHome(input: { tipo: string; bytes: number }): Promise<ResultadoFirmaVideo> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO] };

  const r2 = getShopMediaR2();
  if (!r2) return { ok: false, errores: [R2_NO_CONFIGURADO] };

  const tipo = input?.tipo as TipoVideoHome;
  const bytes = Number(input?.bytes);
  if (!(tipo in TIPOS_VIDEO_HOME) || !Number.isInteger(bytes) || bytes <= 0 || bytes > MAX_BYTES_VIDEO_HOME)
    return { ok: false, errores: [VIDEO_INVALIDO] };

  let tenantId: string;
  try {
    tenantId = shopTenantId();
  } catch {
    return { ok: false, errores: [R2_NO_CONFIGURADO] };
  }

  try {
    const key = homeVideoKey(tenantId, randomUUID(), tipo);
    const { url, headers } = await r2.presignPut(key, { contentType: tipo, contentLength: bytes, ttlSeconds: TTL_FIRMA_S });
    const urlPublica = urlPublicaHome(key);
    if (!urlPublica) return { ok: false, errores: [R2_NO_CONFIGURADO] };
    return { ok: true, url, headers, urlPublica };
  } catch (err) {
    console.error("[home-acciones] no se pudo firmar la subida del video:", err);
    return { ok: false, errores: [ERROR_FIRMA] };
  }
}

/**
 * Busca productos del espejo del catálogo para el selector de SKUs curados de
 * `destacados` (rebanada D). Solo admin. Sin `q` no consulta la DB (evita
 * traer 20 productos al azar cuando el buscador está vacío). Los productos
 * sin `sku` se descartan: `elegirDestacados` cura por SKU, así que no sirven
 * para armar `skus`. Nunca lanza.
 */
export async function buscarProductosHome(q: string): Promise<ResultadoBusquedaProductos> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO] };

  const busqueda = typeof q === "string" ? q.trim() : "";
  if (!busqueda) return { ok: true, productos: [] };

  try {
    // Mismo criterio de visibilidad que la home pública: un SKU que el
    // visitante no vería no sirve como destacado.
    const { soloVisibles, variantes } = await flagsPublicos();
    // Búsqueda del motor único (superficie `admin`): sólo la exacta, sin conteo.
    const { productos } = await buscarEnShop(
      { consulta: busqueda, filtros: {}, orden: "relevancia", pagina: 1, porPagina: LIMITE_BUSQUEDA_PRODUCTOS },
      { superficie: "admin", soloVisibles, ...(variantes ? { agrupar: true } : {}) },
    );
    return {
      ok: true,
      productos: productos
        .filter((p): p is typeof p & { sku: string } => !!p.sku)
        .map((p) => ({ sku: p.sku, nombre: p.name, foto: p.images?.[0]?.url })),
    };
  } catch (err) {
    console.error("[home-acciones] no se pudo buscar productos:", err);
    return { ok: false, errores: [ERROR_BUSQUEDA] };
  }
}

/**
 * Nombre y foto de los SKUs ya elegidos como destacados, para que el selector
 * los muestre al abrir el editor (y no el código suelto). Solo admin. Un SKU
 * que no está en el catálogo visible no vuelve: el selector lo marca. Nunca lanza.
 */
export async function resolverProductosHome(skus: string[]): Promise<ResultadoBusquedaProductos> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO] };

  const pedidos = Array.isArray(skus)
    ? skus.filter((s): s is string => typeof s === "string" && !!s.trim()).slice(0, LIMITE_SKUS_ELEGIDOS)
    : [];
  if (pedidos.length === 0) return { ok: true, productos: [] };

  try {
    const { soloVisibles, variantes } = await flagsPublicos();
    const productos = await getProductosPorSkus(shopCuentaPrecios(), pedidos, { soloVisibles, ...(variantes ? { agrupar: true } : {}) });
    return {
      ok: true,
      productos: productos
        .filter((p): p is typeof p & { sku: string } => !!p.sku)
        .map((p) => ({ sku: p.sku, nombre: p.name, foto: p.images?.[0]?.url })),
    };
  } catch (err) {
    console.error("[home-acciones] no se pudieron resolver los destacados:", err);
    return { ok: false, errores: [ERROR_BUSQUEDA] };
  }
}

/** Lo que el editor de promociones muestra de cada producto (spec 2026-10-26-promociones-home §7). */
export type ProductoPromoEditor = {
  sku: string;
  nombre: string;
  foto?: string;
  /** Precio principal con IVA (transferencia si hay, si no lista). */
  precio: number;
  esTransferencia: boolean;
  /** Disponible en la sucursal pedida; null = no inventariable. */
  stock: number | null;
};

export type ResultadoProductosPromo = { ok: true; productos: ProductoPromoEditor[] } | { ok: false; errores: string[] };

/**
 * Precio y stock (en `sucursal`) de los productos de la promo, para el editor: con el stock se
 * completa `stockBase` al guardar las unidades de promo. Sólo admin.
 */
export async function productosParaPromo(skus: string[], sucursal: string): Promise<ResultadoProductosPromo> {
  if (!(await esAdmin())) return { ok: false, errores: [SIN_PERMISO] };
  const pedidos = Array.isArray(skus)
    ? skus.filter((s): s is string => typeof s === "string" && !!s.trim()).slice(0, LIMITE_SKUS_ELEGIDOS)
    : [];
  if (pedidos.length === 0) return { ok: true, productos: [] };

  try {
    const [{ soloVisibles, variantes, mediosPrecio }, campanias] = await Promise.all([flagsPublicos(), campaniasVigentes()]);
    const [productos, { sucursales }] = await Promise.all([
      getProductosPorSkus(shopCuentaPrecios(), pedidos, {
        soloVisibles,
        ...(variantes ? { agrupar: true } : {}),
        mediosPrecio: campanias.length ? { ...mediosPrecio, campanias } : mediosPrecio,
      }),
      sucursalesCacheadas(),
    ]);
    const predeterminada = sucursalesDePromo(sucursales)[0]?.slug ?? sucursal;
    const stock = await stockEnSucursal(
      productos.map((p) => p.id),
      sucursal,
      predeterminada,
    );
    return {
      ok: true,
      productos: productos
        .filter((p): p is typeof p & { sku: string } => !!p.sku)
        .map((p) => {
          const { monto, esTransferencia } = precioPrincipal(p);
          return { sku: p.sku, nombre: p.name, foto: p.images?.[0]?.url, precio: monto, esTransferencia, stock: stock[p.id] === undefined ? 0 : stock[p.id] };
        }),
    };
  } catch (err) {
    console.error("[home-acciones] no se pudieron leer los productos de la promo:", err);
    return { ok: false, errores: [ERROR_BUSQUEDA] };
  }
}

/** Sucursales activas para el selector del contador de unidades. Sólo admin. */
/** Las campañas de precios para asociar la sección Promociones (sólo admin; vacío si falla). */
export async function campaniasParaPromo(): Promise<CampaniaShop[]> {
  if (!(await esAdmin())) return [];
  return campaniasShop();
}

export async function sucursalesParaPromo(): Promise<SucursalPromo[]> {
  if (!(await esAdmin())) return [];
  try {
    const { sucursales } = await sucursalesCacheadas();
    return sucursalesDePromo(sucursales);
  } catch (err) {
    console.error("[home-acciones] no se pudieron leer las sucursales:", err);
    return [];
  }
}
