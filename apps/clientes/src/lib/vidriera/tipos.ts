/**
 * Secciones de «vidriera» de la home (change `home-vidriera`): las que empujan a comprar en vez de
 * esperar a que el visitante busque. Todas se editan desde la home (modo edición) y guardan su
 * contenido en `shop.home_content` como cualquier sección, sin migración.
 *
 * - `ofertaSemana`: el producto de la semana (el de la pauta) con su video, variantes en
 *   pastillas, cuenta regresiva y «Comprar ahora».
 * - `reels`: videos verticales propios (los mismos de las redes, o no), cada uno con su producto a
 *   un toque. En el celular arriba van como «historias» (círculos) que llevan a la repisa.
 * - `combos`: grupos de productos con cantidad que entran al carrito juntos.
 * - `regalos`: una repisa por rango de precio con fecha de fin. La ocasión (Navidad, Día del Padre,
 *   Hot Sale) es contenido: textos, fecha y fondo los carga el comercio.
 * - `puertas`: dos (o tres) entradas grandes por tipo de cliente (casa, gremio).
 *
 * Los textos de estas secciones los escribe cada comercio con el trato de su marca; los fijos del
 * código salen de `textos.ts` con `r(usted, vos)`.
 */
import type { SoloEn, TextosSeccion } from "@/data/home-defaults";

/** Una variante de la oferta: el producto y su etiqueta corta en la pastilla («100 W»). */
export type VarianteOferta = { sku: string; etiqueta?: string };

export type OfertaSemanaContent = TextosSeccion & {
  /** Arriba del título («Oferta de la semana»). */
  eyebrow?: string;
  /** Hasta `MAX_VARIANTES_OFERTA`; la primera es la que se muestra al entrar. */
  variantes: VarianteOferta[];
  /** Video vertical (mp4 en el bucket de medios). Sin video: la foto del producto en grande. */
  video?: string;
  /** Primer cuadro del video (y foto si el video no carga). */
  poster?: string;
  /**
   * Fin de la oferta (ISO con zona horaria). Con fecha: cuenta regresiva y la sección se apaga
   * sola al vencer. Sin fecha: sin cuenta regresiva y siempre visible.
   */
  hasta?: string;
};

export type ItemReel = {
  video: string;
  poster?: string;
  /**
   * Producto que se ofrece con el video. Sin producto el video queda solo, sin botón. Con producto
   * que no se puede vender (sin stock, oculto, borrado), el video no se muestra: prometería un «+»
   * que no está.
   */
  sku?: string;
  /**
   * Varios productos del video (por ejemplo, los cinco veladores), en orden. Si está, manda sobre
   * `sku`. Los que hoy no se pueden vender no se muestran; si no queda ninguno, el video tampoco.
   */
  skus?: string[];
  /** Nombre corto del círculo de historias («Galpón», «Neón»). */
  etiqueta?: string;
  /**
   * A dónde lleva el video, además del producto o en su lugar: «Ver solares» → /catalogo?q=solar.
   * Con producto, va como enlace secundario («Ver todos los protectores»).
   */
  enlace?: { label: string; href: string };
  visibilidad?: SoloEn;
};

export type ReelsContent = TextosSeccion & {
  /** Enlace al perfil de Instagram («Seguinos en @…»). */
  perfil?: { label: string; href: string };
  items: ItemReel[];
  /** Mostrar los círculos de historias arriba de la home en el celular. Ausente = sí. */
  historias?: boolean;
};

export type LineaCombo = { sku: string; cantidad: number };

export type ItemCombo = {
  eyebrow?: string;
  titulo: string;
  bajada?: string;
  /** Foto propia del combo. Sin foto: las de los productos, superpuestas. */
  imagen?: string;
  lineas: LineaCombo[];
  visibilidad?: SoloEn;
};

export type CombosContent = TextosSeccion & {
  linkTodos?: string;
  items: ItemCombo[];
};

export type RegalosContent = TextosSeccion & {
  /** Arriba del título. `{dias}` se reemplaza por los días que faltan para `fecha`. */
  eyebrow?: string;
  /** Fecha de la ocasión (AAAA-MM-DD), para `{dias}` («Faltan {dias} días para Navidad»). */
  fecha?: string;
  /** Fin de la sección (ISO con zona horaria): pasada la fecha no se muestra. */
  hasta?: string;
  /** Cortes de precio en pesos, ascendentes: [30000, 80000] = hasta 30.000, de 30.000 a 80.000, más. */
  cortes: number[];
  skus: string[];
  linkTodos?: string;
  /** Texto del enlace de `linkTodos`. Ausente: «Ver más». */
  linkTodosTexto?: string;
  /**
   * Foto de fondo de la banda (la ambientación de la ocasión: luces de Navidad, un asado). Se
   * oscurece con el color de la marca para que el texto se lea. Ausente: el color de la marca solo.
   */
  fondo?: string;
};

export type ItemPuerta = {
  titulo: string;
  bajada?: string;
  imagen: string;
  imagenAlt?: string;
  href: string;
  /** Tarjeta oscura (color de marca) en vez de clara: para la de profesionales. */
  oscura?: boolean;
  visibilidad?: SoloEn;
};

export type PuertasContent = TextosSeccion & {
  items: ItemPuerta[];
};

export const MAX_VARIANTES_OFERTA = 4;
export const MAX_REELS = 12;
/** Productos por video. */
export const MAX_SKUS_REEL = 6;
export const MAX_COMBOS = 6;
export const MAX_LINEAS_COMBO = 8;
export const MAX_CANTIDAD_LINEA = 99;
export const MAX_SKUS_REGALOS = 24;
export const MAX_CORTES_REGALOS = 3;
export const MAX_PUERTAS = 3;
