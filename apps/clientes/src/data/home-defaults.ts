import type { VisibleOn } from "@myd-org/ui";
import { hostsDeMedios } from "../lib/catalogo-medios";
import { cuitValido, formatearCuit } from "../lib/facturacion";
import type { Marca } from "../lib/marca-base";
import { completarOrden } from "../lib/orden-secciones";
import { videoEmbebible } from "../lib/marcas/video";
import {
  ETIQUETA_BADGE_DEFAULT,
  LEGALES_DEFAULT,
  MAX_ITEMS_PROMO,
  MAX_REFERENCIAS,
} from "../lib/promociones/promo";
import type { PromocionesContent } from "../lib/promociones/tipos";
import type { CombosContent, OfertaSemanaContent, PuertasContent, RegalosContent, ReelsContent } from "../lib/vidriera/tipos";
import { erroresCombos, erroresOfertaSemana, erroresPuertas, erroresReels, erroresRegalos, type Validadores } from "../lib/vidriera/validar";

const RE_UUID_CAMPANIA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type { EstrellaPromo, ItemPromo, PromocionesContent, Referencia } from "../lib/promociones/tipos";
export type {
  CombosContent,
  ItemCombo,
  ItemPuerta,
  ItemReel,
  LineaCombo,
  OfertaSemanaContent,
  PuertasContent,
  RegalosContent,
  ReelsContent,
  VarianteOferta,
} from "../lib/vidriera/tipos";

/**
 * Contenido por defecto de la home, editable desde la home por un usuario
 * admin (server actions en src/lib/home-acciones.ts). Cada sección de la DB
 * pisa a su default solo si valida (ver erroresSeccion).
 *
 * Los defaults reflejan el diseño aprobado ("Central Led — Diseño cálido sin
 * azul", guía §4/§6): textos literales del mockup e imágenes comprimidas en
 * public/images/ (.webp). `destacados.imagenes` asigna una foto (por posición)
 * a cada producto destacado: el catálogo (Alegra) no provee imágenes de
 * producto, así que la foto es contenido de la home, administrable.
 */

/** `visibilidad` (acá y en cada ítem de lista): dónde se ve. Ausente = siempre. */
export type Enlace = { label: string; href: string; visibilidad?: SoloEn };

/**
 * Título y bajada de una sección. El título marca su acento con `*así*`, en
 * cualquier posición ("Todo lo que *su proyecto* necesita"). Las versiones
 * `…Mobile` son opcionales: vacías ⇒ en mobile se usa la de desktop.
 *
 * `acento` es el formato viejo (acento siempre al final): las filas guardadas
 * así se convierten al leerlas (ver `migrarAcento`) y el editor ya no lo usa.
 */
/** Textos que el admin puede mostrar solo en un tamaño u ocultar sin borrarlos. */
export const CAMPOS_OCULTABLES = ["eyebrow", "titulo", "bajada"] as const;
export type CampoOcultable = (typeof CAMPOS_OCULTABLES)[number];
/** Los textos del recuadro de WhatsApp (no tiene eyebrow ni bajada). */
export const CAMPOS_WHATSAPP = ["titulo", "texto"] as const;
export type CampoWhatsapp = (typeof CAMPOS_WHATSAPP)[number];

/** Dónde se ve cada texto; ausente = siempre. */
export type VisibilidadTextos<K extends string> = Partial<Record<K, SoloEn>>;

export type TextosSeccion = {
  visibilidadTextos?: VisibilidadTextos<CampoOcultable>;
  /** @deprecated Formato viejo (textos apagados); se convierte a
   *  `visibilidadTextos` al leer (ver `migrarVisibilidad`). */
  camposOcultos?: CampoOcultable[];
  titulo?: string;
  tituloMobile?: string;
  /** @deprecated Formato viejo; use `*acento*` dentro de `titulo`. */
  acento?: string;
  bajada?: string;
  bajadaMobile?: string;
};

export type HeroContent = TextosSeccion & {
  eyebrow?: string;
  imagen: string;
  imagenAlt: string;
  ctas: Enlace[];
  usps: { label: string; visibilidad?: SoloEn }[];
};

/** Con `logo` el ítem se muestra como imagen y `texto` es el nombre de la marca (alt). */
export type ItemMarquee = { texto: string; logo?: string; visibilidad?: SoloEn };
/** Las filas viejas guardan los ítems como textos sueltos: se convierten al leer. */
export type MarqueeContent = { items: ItemMarquee[] };

/** Cuánto se oscurece la foto de un tile para que se lea el texto. Ausente = normal. */
export type VeloTile = "suave" | "fuerte";

export type TileContent = {
  eyebrow?: string;
  titulo?: string;
  imagen: string;
  href: string;
  visibilidad?: SoloEn;
  velo?: VeloTile;
};

export type SeccionTilesContent = TextosSeccion & {
  linkTodos?: string;
  items: TileContent[];
};

export type DestacadosContent = TextosSeccion & {
  linkTodos?: string;
  cantidad: number;
  /** Productos elegidos (SKUs de Alegra), en orden. El resto se completa con Iluminación. */
  skus?: string[];
  /** En desuso: fotos de relleno por posición. Ya no se editan ni se muestran
      (cada producto usa su foto); se conserva por las filas ya guardadas. */
  imagenes?: string[];
};

export type BannerDecoContent = TextosSeccion & {
  eyebrow?: string;
  cta?: Enlace;
  imagen: string;
};

export type DecoGridContent = TextosSeccion & {
  linkTodos?: string;
  items: TileContent[];
  chips: Enlace[];
};

export type ServiciosContent = { items: { titulo?: string; texto?: string; visibilidad?: SoloEn }[] };
export type NavBadgeContent = { categoria: string; texto: string };
export type WhatsappContent = {
  titulo?: string;
  texto?: string;
  href: string;
  visibilidadTextos?: VisibilidadTextos<CampoWhatsapp>;
};

/** "Cuéntenos qué necesita": textos del bloque y los ejemplos que se tocan
 *  (cada uno busca esa frase). El campo y el botón no se editan. */
export type ItemEjemplo = { texto: string; visibilidad?: SoloEn };
export type BusquedaAsistidaContent = TextosSeccion & {
  eyebrow?: string;
  placeholder?: string;
  ejemplosTitulo?: string;
  ejemplos: ItemEjemplo[];
};

/**
 * Banda "Visítenos": el local sobre la piedra (dirección, horarios y un enlace "Cómo llegar"). Sólo
 * se dibuja en los sitios con la textura de piedra prendida (`decoracion.piedra`) Y con la sección
 * visible: nace oculta ("nunca") en todos. La dirección y el enlace son datos del editor, no del
 * código.
 */
export type VisitenosContent = TextosSeccion & {
  eyebrow?: string;
  /** Dirección del local (texto libre). */
  direccion?: string;
  /** Días y horas de atención (texto libre, una línea por renglón). */
  horarios?: string;
  /** Botón "Cómo llegar": etiqueta y enlace (ruta interna o URL https). */
  cta?: Enlace;
  /**
   * Llamado a WhatsApp dentro de la misma banda (absorbe la sección `whatsapp`): un renglón de
   * texto opcional y un segundo botón que abre el WhatsApp del sitio (el `href` de la sección
   * `whatsapp`, no se carga acá). Ausente, o con `visibilidad: "nunca"`: no se dibuja.
   */
  whatsapp?: { label: string; texto?: string; visibilidad?: SoloEn };
};

/**
 * Bloque "Tienda oficial" de la home (spec 2026-10-20-marcas-tienda-oficial §9): destaca una
 * página de marca de nivel "oficial". Logo, nombre y bajada salen de esa página; si no existe o
 * no está publicada, el bloque no se dibuja. `slug` ausente: no destaca ninguna.
 */
export type TiendaOficialContent = {
  slug?: string;
  /** Vacío: la bajada de la página de marca. */
  titulo?: string;
  cta: string;
  /** Productos que se muestran (hasta 3); el resto se completa con la marca. */
  skus: string[];
  /** Foto del panel izquierdo (con velo). Vacía: la foto de fondo del encabezado de la página de marca. */
  imagen?: string;
  imagenAlt?: string;
};

/**
 * Promos de pago ("Hasta N cuotas sin interés", "10 % de descuento pagando con Transferencia"). Los
 * avisos salen de datos reales (cuotas de los medios de cobro y medio destacado, `lib/promos-pago.ts`):
 * del contenido se editan el título y los textos de las etiquetas (todos opcionales: sin valor va el
 * texto por defecto). El número de cuotas no se edita: es el real. Sin avisos la sección no se muestra.
 */
export type PromosPagoContent = {
  titulo?: string;
  /** Bajada de la etiqueta de cuotas. Por defecto "Con tarjeta de crédito.". */
  cuotasTexto?: string;
  /** Título de la etiqueta de descuento. Por defecto "Grandes descuentos". */
  descuentoTitulo?: string;
  /** Bajada de la etiqueta de descuento. Por defecto "Pagando con <medio destacado>.". */
  descuentoTexto?: string;
};

export type HomeContent = {
  anuncio: { texto?: string };
  hero: HeroContent;
  marquee: MarqueeContent;
  ambientes: SeccionTilesContent;
  destacados: DestacadosContent;
  tiendaOficial: TiendaOficialContent;
  promociones: PromocionesContent;
  promosPago: PromosPagoContent;
  bannerDeco: BannerDecoContent;
  decoGrid: DecoGridContent;
  servicios: ServiciosContent;
  /** null = la categoría del nav no lleva badge. */
  navBadge: NavBadgeContent | null;
  whatsapp: WhatsappContent;
  busquedaAsistida: BusquedaAsistidaContent;
  visitenos: VisitenosContent;
  /** Vidriera (`lib/vidriera/tipos.ts`): las secciones que empujan a comprar. */
  ofertaSemana: OfertaSemanaContent;
  reels: ReelsContent;
  combos: CombosContent;
  regalos: RegalosContent;
  puertas: PuertasContent;
  /** Dónde se ve cada sección que el admin restringió desde el editor (las
   *  que no figuran se ven siempre). Se guarda en su propia fila de
   *  home_content (`ocultas`), así no pisa el contenido de la sección. */
  visibilidad: MapaVisibilidad;
  /** Orden de las secciones del cuerpo (fila `orden`, "Ordenar secciones"). Ver `ORDEN_HOME`. */
  orden: SeccionOrdenable[];
};

/** Dónde se ve algo de la home. El corte es `md` (768px), el mismo de las
 *  versiones mobile de los textos. */
export const VISIBILIDADES = ["siempre", "desktop", "mobile", "nunca"] as const;
export type Visibilidad = (typeof VISIBILIDADES)[number];
/** Todo menos "siempre": lo que se guarda en textos e ítems (ausente = siempre). */
export type SoloEn = Exclude<Visibilidad, "siempre">;
/** Ausente = "siempre", salvo que el default diga otra cosa (anuncio). */
export type MapaVisibilidad = Partial<Record<SeccionHome, Visibilidad>>;

export const SECCIONES_HOME = [
  "anuncio",
  "hero",
  "marquee",
  "ambientes",
  "destacados",
  "tiendaOficial",
  "bannerDeco",
  "decoGrid",
  "servicios",
  "navBadge",
  "whatsapp",
  "busquedaAsistida",
  "promociones",
  "promosPago",
  "visitenos",
  "ofertaSemana",
  "reels",
  "combos",
  "regalos",
  "puertas",
] as const;

export type SeccionHome = (typeof SECCIONES_HOME)[number];

/**
 * Secciones del cuerpo de la home que se pueden ordenar, en su orden por defecto (el diseño
 * aprobado). El anuncio y el badge del menú no están: no van en el cuerpo. El orden elegido se
 * guarda en su propia fila (`orden`), como la visibilidad.
 */
export const ORDEN_HOME = [
  "hero",
  // Vidriera: la oferta de la semana y los videos, lo primero después del hero (change
  // `home-vidriera`). En una home con orden guardado entran detrás de su predecesora
  // (`completarOrden`): la oferta detrás del hero, los videos detrás de la oferta.
  "ofertaSemana",
  "reels",
  "promociones",
  "promosPago",
  "marquee",
  "busquedaAsistida",
  "combos",
  "ambientes",
  "destacados",
  "regalos",
  "tiendaOficial",
  "puertas",
  "bannerDeco",
  "decoGrid",
  "servicios",
  "visitenos",
  "whatsapp",
] as const satisfies readonly SeccionHome[];
export type SeccionOrdenable = (typeof ORDEN_HOME)[number];
export const KEY_ORDEN = "orden";

/** Botón de WhatsApp de Visítenos cuando la fila guardada no lo trae (filas anteriores al botón). */
export const WHATSAPP_VISITENOS_POR_DEFECTO: NonNullable<VisitenosContent["whatsapp"]> = {
  label: "Consultar por WhatsApp",
};

/** Sin dirección ni enlace: son datos de cada sitio (repo público). Trato de usted: tienda genérica. */
const VISITENOS_USTED: VisitenosContent = {
  eyebrow: "Nuestro local",
  titulo: "Visítenos en nuestro *local*",
  bajada: "Venga a conocer los productos y recibir asesoramiento en persona.",
  whatsapp: WHATSAPP_VISITENOS_POR_DEFECTO,
};

/** La de Central (Luz Atlántica): trato de vos, el de su base. */
const DEFAULTS_VISITENOS: VisitenosContent = {
  eyebrow: "Nuestro local",
  titulo: "Vení a conocer nuestro *local*",
  bajada: "Mirá los productos en persona y te asesoramos para tu proyecto.",
  whatsapp: WHATSAPP_VISITENOS_POR_DEFECTO,
};

/** WhatsApp y búsqueda asistida de una tienda genérica: trato de usted. */
const WHATSAPP_USTED: WhatsappContent = {
  titulo: "¿Necesita asesoramiento?",
  texto: "Escríbanos por WhatsApp y lo ayudamos a elegir el producto correcto.",
  href: "https://wa.me/",
};
const BUSQUEDA_ASISTIDA_USTED: BusquedaAsistidaContent = {
  eyebrow: "Búsqueda asistida",
  titulo: "Cuéntenos qué *necesita*",
  bajada: "Descríbalo con sus palabras y le mostramos los productos que le sirven.",
  placeholder: "Por ejemplo: luz cálida para el living",
  ejemplosTitulo: "Pruebe con",
  ejemplos: [{ texto: "luz cálida para el living" }, { texto: "reflector para el patio" }, { texto: "tira led para la cocina" }],
};

const CATALOGO_ILUMINACION = "/catalogo?categoria=ILUMINACION";

/**
 * Vidriera de la tienda de Central (Luz Atlántica), con productos reales del catálogo (SKUs de
 * Alegra) para que la home arranque armada; se re-curan desde el editor. Sin videos: son archivos
 * del bucket de cada tienda y se suben desde el editor («Lo viste en Instagram» no se muestra
 * hasta tener uno). Los textos van de vos: es el trato por defecto de la base "central".
 */
const DEFAULTS_VIDRIERA: Pick<HomeContent, "ofertaSemana" | "reels" | "combos" | "regalos" | "puertas"> = {
  // «Destacada», no «Oferta»: la galponera va a precio normal. Con precio de campaña, el editor puede
  // cambiarlo a «Oferta de la semana» (la vista tacha el precio de antes sola).
  ofertaSemana: {
    eyebrow: "Destacada de la semana",
    titulo: "Galponeras *UFO King*",
    bajada: "Para galpones, talleres y depósitos. Elegí la potencia y llevala hoy.",
    variantes: [
      { sku: "KHB-100-CW-KNG", etiqueta: "100 W" },
      { sku: "KHB-150-CW-KNG", etiqueta: "150 W" },
      { sku: "KHB-200-CW-KNG", etiqueta: "200 W" },
    ],
  },
  reels: {
    titulo: "Lo viste en *Instagram*",
    bajada: "Tocá el + y va directo al carrito.",
    items: [],
  },
  combos: {
    titulo: "Combos *listos*",
    bajada: "Todo lo que lleva el trabajo, en un solo toque.",
    items: [
      {
        eyebrow: "Para durlock",
        titulo: "Atornillador durlock completo",
        bajada: "Atornillador brushless 20 V, batería de 2 Ah, cargador, adaptador de tiras y una tira de tornillos.",
        lineas: [
          { sku: "JDDS204283-JDV", cantidad: 1 },
          { sku: "JDLBP520-JDV", cantidad: 1 },
          { sku: "JDFCP518-4-JDV", cantidad: 1 },
          { sku: "JDCDS2088-JDV", cantidad: 1 },
          { sku: "JDXS2512C-JDV", cantidad: 1 },
        ],
      },
      {
        eyebrow: "Para los cortes de luz",
        titulo: "Kit de 3 lámparas de emergencia",
        bajada: "Tres bulbos de 12 W con batería: siguen dando luz cuando se corta.",
        lineas: [{ sku: "5063-TCM", cantidad: 3 }],
      },
      {
        eyebrow: "Para el patio",
        titulo: "Guirnalda lista para colgar",
        bajada: "Guirnalda de 5 m con 8 portalámparas y 8 lámparas vintage de luz cálida.",
        lineas: [
          { sku: "8002-TCM", cantidad: 1 },
          { sku: "3350-AKAI", cantidad: 8 },
        ],
      },
    ],
  },
  regalos: {
    eyebrow: "Faltan {dias} para Navidad",
    fecha: "2026-12-24",
    hasta: "2026-12-25T00:00:00-03:00",
    titulo: "Regalos que *se encienden*",
    bajada: "Retiralo hoy en el local o recibilo en tu casa.",
    cortes: [30000, 80000],
    skus: [
      "FUNGUS-B-MCL",
      "IPT-FD-10A-INT",
      "5063-TCM",
      "3350-AKAI",
      "JDCDS520-JDV",
      "8002-TCM",
      "KHB-100-CW-KNG",
      "VULCANO-MCL",
      "JDDS204283-JDV",
      "JDMD15851-4-JDV",
    ],
  },
  puertas: {
    titulo: "¿Para qué lo *necesitás*?",
    items: [
      {
        titulo: "Para tu casa",
        bajada: "Veladores, colgantes, guirnaldas y todo para el patio.",
        imagen: "/images/deco-velador.webp",
        imagenAlt: "Velador encendido sobre una mesa de luz",
        href: CATALOGO_ILUMINACION,
      },
      {
        titulo: "Para el gremio",
        bajada: "Protecciones, cables, galponeras y precio por cantidad.",
        imagen: "/images/prod-panel-warm.webp",
        imagenAlt: "Panel LED",
        href: "/catalogo?categoria=ELECTRICIDAD",
        oscura: true,
      },
    ],
  },
};

export const DEFAULTS_HOME: HomeContent = {
  anuncio: {
    texto: "Retiro en local sin cargo · Stock en tiempo real · Asesoramiento por WhatsApp",
  },
  hero: {
    eyebrow: "Iluminación LED · Ingresos 2026",
    titulo: "Todo para iluminar *tu casa y tu obra*",
    bajada:
      "Lámparas, colgantes, guirnaldas y artefactos LED de marcas líderes. Fichas técnicas claras, stock real de depósito y precios para profesionales y particulares.",
    imagen: "/images/hero-neutral.webp",
    imagenAlt: "Living con lámparas de pie y de mesa",
    ctas: [
      { label: "Comprar ahora →", href: "/catalogo" },
      { label: "Línea decorativa", href: CATALOGO_ILUMINACION },
    ],
    usps: [
      { label: "Retiro en local sin cargo" },
      { label: "Stock en tiempo real" },
      { label: "Asesoramiento por WhatsApp" },
    ],
  },
  marquee: {
    items: [
      { texto: "Weidmüller", logo: "/images/marcas/weidmuller.webp" },
      { texto: "Uniview", logo: "/images/marcas/uniview.webp" },
      { texto: "Powerswitch", logo: "/images/marcas/powerswitch.webp" },
      { texto: "Macroled", logo: "/images/marcas/macroled.webp" },
      { texto: "CHINT", logo: "/images/marcas/chint.webp" },
      { texto: "Jadever", logo: "/images/marcas/jadever.webp" },
      { texto: "Inteck", logo: "/images/marcas/inteck.webp" },
    ],
  },
  ambientes: {
    titulo: "Comprá por *ambiente*",
    bajada: "Interior, exterior, cálida o fría: cada ambiente pide su artefacto y su temperatura de color.",
    linkTodos: "/catalogo",
    items: [
      { eyebrow: "Interior", titulo: "Colgantes y lámparas de diseño", imagen: "/images/deco-colgante.webp", href: CATALOGO_ILUMINACION },
      { eyebrow: "Exterior", titulo: "Patio y jardín", imagen: "/images/deco-guirnalda.webp", href: CATALOGO_ILUMINACION },
      { eyebrow: "Interior", titulo: "Dormitorio", imagen: "/images/deco-velador.webp", href: CATALOGO_ILUMINACION },
    ],
  },
  destacados: {
    titulo: "Los más *vendidos*",
    bajada: "Rotación real del local y la web: especificaciones completas y stock confirmado.",
    linkTodos: "/catalogo",
    cantidad: 4,
    // Productos reales del catálogo (los del diseño aprobado que existen en
    // Alegra). Se re-curan desde el editor de la home.
    skus: ["ADF-D8-BCO-CO", "ADM-D10-BCO-CO", "ADM-D8-BCO-CO"],
    imagenes: [
      "/images/prod-bulb-warm.webp",
      "/images/prod-panel-warm.webp",
      "/images/prod-spot-warm.webp",
      "/images/prod-string-warm.webp",
    ],
  },
  tiendaOficial: {
    slug: "led-premium",
    cta: "Entrar a la tienda oficial",
    skus: [],
  },
  // Sin productos ni fechas: la sección no se dibuja hasta que el admin carga la promo.
  promociones: {
    eyebrow: "Abrimos la tienda online",
    titulo: "Promoción de *lanzamiento*",
    bajada: "Precios de apertura por tiempo limitado y con unidades contadas.",
    items: [],
    etiquetaBadge: ETIQUETA_BADGE_DEFAULT,
    legales: LEGALES_DEFAULT,
  },
  bannerDeco: {
    eyebrow: "Línea decorativa · Nuevo",
    titulo: "Ambientá tus noches con *luz cálida*",
    bajada: "Guirnaldas IP44, neones flex 12V, veladores y colgantes: línea deco con specs de instalación serias.",
    cta: { label: "Descubrir la línea →", href: CATALOGO_ILUMINACION },
    imagen: "/images/deco-guirnalda.webp",
  },
  decoGrid: {
    titulo: "Decorativa para *cada rincón*",
    linkTodos: "/catalogo",
    items: [
      { eyebrow: "Exterior", titulo: "Guirnaldas", imagen: "/images/deco-guirnalda.webp", href: CATALOGO_ILUMINACION },
      { eyebrow: "Interior", titulo: "Neones y tiras", imagen: "/images/deco-neon.webp", href: CATALOGO_ILUMINACION },
      { eyebrow: "Interior", titulo: "Veladores", imagen: "/images/deco-velador.webp", href: CATALOGO_ILUMINACION },
      { eyebrow: "Interior", titulo: "Colgantes", imagen: "/images/deco-colgante.webp", href: CATALOGO_ILUMINACION },
    ],
    chips: [
      { label: "Apliques de pared", href: CATALOGO_ILUMINACION },
      { label: "Faroles solares", href: CATALOGO_ILUMINACION },
      { label: "Smart / Wi-Fi", href: CATALOGO_ILUMINACION },
      { label: "Efecto fuego", href: CATALOGO_ILUMINACION },
      { label: "Listones y tubos", href: CATALOGO_ILUMINACION },
    ],
  },
  servicios: {
    items: [
      { titulo: "Retiro en local", texto: "Sin cargo. Coordinamos con vos el día y el horario." },
      { titulo: "Stock real", texto: "Disponibilidad online sincronizada con nuestro depósito." },
      { titulo: "Pedido sin pago online", texto: "Armá tu pedido y un asesor te contacta para coordinar el pago." },
      { titulo: "Asesoramiento personalizado", texto: "Te ayudamos por WhatsApp a elegir el producto correcto y a armar tu pedido." },
    ],
  },
  navBadge: { categoria: "ILUMINACION", texto: "Nuevo" },
  promosPago: {},
  whatsapp: {
    titulo: "¿Necesitás asesoramiento?",
    texto: "Escribinos por WhatsApp y te ayudamos a elegir el producto correcto.",
    // El número real vive en el contenido editable (home_content): acá sólo un
    // enlace neutro que pasa la validación, sin datos de la tienda (repo público).
    href: "https://wa.me/",
  },
  busquedaAsistida: {
    eyebrow: "Búsqueda asistida",
    titulo: "Contanos qué *necesitás*",
    bajada: "Describilo con tus palabras y te mostramos los productos que te sirven.",
    placeholder: "Por ejemplo: luz cálida para el living",
    ejemplosTitulo: "Probá con",
    // Una necesidad, un ambiente y un uso.
    ejemplos: [
      { texto: "luz cálida para el living" },
      { texto: "reflector para el patio" },
      { texto: "tira led para la cocina" },
    ],
  },
  visitenos: DEFAULTS_VISITENOS,
  ...DEFAULTS_VIDRIERA,
  // El anuncio en mobile ocupa varias filas: arranca solo en desktop hasta que
  // sea un carrusel de mensajes. El admin lo puede cambiar desde el editor.
  // "Visítenos" nace oculta en todos los sitios: el editor la muestra cuando la arma.
  visibilidad: { anuncio: "desktop", visitenos: "nunca" },
  orden: [...ORDEN_HOME],
};

/**
 * Home de una tienda con `marca.base = "generica"` (change `shop-para-avantec`): nada de Central
 * (ni su texto, ni sus marcas, ni su ciudad). Arranca con el héroe, la cinta de marcas, los
 * ambientes y los banners decorativos OCULTOS ("nunca") hasta que el editor los arme y los muestre;
 * quedan visibles los destacados, los servicios y el WhatsApp. Las imágenes son las neutras del
 * sitio (fotos de producto genéricas, no de ninguna empresa).
 */
export function defaultsHomeGenerica(marca: Pick<Marca, "nombre">): HomeContent {
  return {
    anuncio: {},
    hero: {
      titulo: `Bienvenido a ${marca.nombre}`,
      imagen: "/images/hero-neutral.webp",
      imagenAlt: "Imagen principal de la tienda",
      ctas: [{ label: "Comprar ahora →", href: "/catalogo" }],
      usps: [],
    },
    marquee: { items: [] },
    ambientes: {
      titulo: "Compre por *ambiente*",
      linkTodos: "/catalogo",
      items: [],
    },
    destacados: {
      titulo: "Productos *destacados*",
      linkTodos: "/catalogo",
      cantidad: 4,
      skus: [],
      imagenes: DEFAULTS_HOME.destacados.imagenes,
    },
    bannerDeco: {
      titulo: "Conozca nuestras *novedades*",
      cta: { label: "Ver catálogo →", href: "/catalogo" },
      imagen: "/images/deco-guirnalda.webp",
    },
    decoGrid: {
      titulo: "Más *productos*",
      linkTodos: "/catalogo",
      items: [],
      chips: [],
    },
    servicios: {
      items: [
        {
          titulo: "Asesoramiento personalizado",
          texto: "Escríbanos por WhatsApp y lo ayudamos a elegir el producto correcto.",
        },
      ],
    },
    navBadge: null,
    tiendaOficial: { cta: DEFAULTS_HOME.tiendaOficial.cta, skus: [] },
    promociones: DEFAULTS_HOME.promociones,
    promosPago: DEFAULTS_HOME.promosPago,
    whatsapp: WHATSAPP_USTED,
    busquedaAsistida: BUSQUEDA_ASISTIDA_USTED,
    visitenos: VISITENOS_USTED,
    // Vidriera: sin productos de otra empresa (los SKUs de Central no existen en otro catálogo) y
    // oculta hasta que el editor la arme. Textos neutros o de usted: el trato por defecto de una
    // tienda genérica.
    ofertaSemana: { eyebrow: "Destacado de la semana", variantes: [] },
    reels: { titulo: "Nuestros *videos*", items: [] },
    combos: { titulo: "Combos *listos*", items: [] },
    regalos: { titulo: "Ideas para *regalar*", cortes: [30000, 80000], skus: [] },
    puertas: { items: [] },
    visibilidad: {
      hero: "nunca",
      ofertaSemana: "nunca",
      reels: "nunca",
      combos: "nunca",
      regalos: "nunca",
      puertas: "nunca",
      marquee: "nunca",
      ambientes: "nunca",
      bannerDeco: "nunca",
      decoGrid: "nunca",
      tiendaOficial: "nunca",
      promociones: "nunca",
      visitenos: "nunca",
    },
    orden: [...ORDEN_HOME],
  };
}

/** Defaults de la home según la base de la marca: la de Central, o la genérica. */
export function defaultsHomeDe(marca: Pick<Marca, "base" | "nombre">): HomeContent {
  return marca.base === "generica" ? defaultsHomeGenerica(marca) : DEFAULTS_HOME;
}

// ---------------------------------------------------------------------------
// Validación por sección (la usan las server actions y combinarContenidoHome)
// ---------------------------------------------------------------------------

function esTexto(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

/** Ausente o texto no vacío (los opcionales vacíos se descartan antes de guardar). */
function esSoloEnOpcional(v: unknown): boolean {
  return v === undefined || v === "desktop" || v === "mobile" || v === "nunca";
}

/** `visibilidadTextos` válido para esos campos (ausente también vale). */
function esVisibilidadTextos(v: unknown, campos: readonly string[]): boolean {
  if (v === undefined) return true;
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  return Object.entries(v).every(([k, val]) => campos.includes(k) && esSoloEnOpcional(val));
}

function esTextoOpcional(v: unknown): boolean {
  return v === undefined || esTexto(v);
}

/**
 * `true` sii `v` es una ruta interna (empieza con "/" y no con "//", que es
 * protocol-relative) o una URL `https:` completa. Rechaza `http:`,
 * `javascript:`, `mailto:` y cualquier otro esquema.
 */
export function esHref(v: unknown): v is string {
  if (!esTexto(v)) return false;
  const h = v.trim();
  if (h.startsWith("/")) return !h.startsWith("//");
  try {
    return new URL(h).protocol === "https:";
  } catch {
    return false;
  }
}

function esEnlace(v: unknown): v is Enlace {
  const o = v as Enlace;
  return !!v && typeof v === "object" && esTexto(o.label) && esHref(o.href) && esSoloEnOpcional(o.visibilidad);
}

/**
 * Motivo por el que `v` no es una imagen válida, o `null` si es válida.
 * `true` sii `v` es una ruta interna (empieza con "/" y no con "//") o una
 * URL `https:` cuyo `hostname` está en `hosts`.
 */
export function motivoImagenInvalida(v: unknown, hosts: readonly string[]): null | "host" | "formato" {
  if (!esTexto(v)) return "formato";
  const u = v.trim();
  if (u.startsWith("/")) return u.startsWith("//") ? "formato" : null;
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    return "formato";
  }
  if (parsed.protocol !== "https:") return "formato";
  return hosts.includes(parsed.hostname) ? null : "host";
}

export function esImagen(v: unknown, hosts: readonly string[]): v is string {
  return motivoImagenInvalida(v, hosts) === null;
}

function esTile(v: unknown, hosts: readonly string[]): v is TileContent {
  const o = v as TileContent;
  return (
    !!v &&
    typeof v === "object" &&
    esTextoOpcional(o.eyebrow) &&
    esTextoOpcional(o.titulo) &&
    esImagen(o.imagen, hosts) &&
    esHref(o.href) &&
    esSoloEnOpcional(o.visibilidad) &&
    (o.velo === undefined || o.velo === "suave" || o.velo === "fuerte")
  );
}

/** Largos máximos de los textos libres de "Visítenos". */
export const MAX_VISITENOS = { direccion: 200, horarios: 400, textoWhatsapp: 200 } as const;

/** Devuelve la lista de problemas del payload para la sección ([] = válido). */
export function erroresSeccion(key: string, payload: unknown, hosts: readonly string[] = hostsDeMedios()): string[] {
  if (key === "navBadge") {
    if (payload === null) return [];
    const o = payload as NavBadgeContent;
    return !!payload && typeof payload === "object" && esTexto(o.categoria) && esTexto(o.texto)
      ? []
      : ["navBadge debe ser null o { categoria, texto }"];
  }

  if (!(SECCIONES_HOME as readonly string[]).includes(key)) {
    return [`sección desconocida: ${key}`];
  }
  if (!payload || typeof payload !== "object") return ["payload debe ser un objeto"];

  const o = payload as Record<string, unknown>;
  const errores: string[] = [];
  const texto = (campo: string, opcional = false) => {
    if (opcional && (o[campo] === undefined || o[campo] === null)) return;
    if (!esTexto(o[campo])) errores.push(`${campo} debe ser un texto no vacío`);
  };
  const imagen = (campo: string, v: unknown) => {
    const m = motivoImagenInvalida(v, hosts);
    if (m === "host") errores.push(`${campo}: el host de la imagen no está habilitado (SHOP_MEDIA_HOSTS).`);
    else if (m === "formato") errores.push(`${campo} debe ser una ruta local (/images/...) o una URL https de un host habilitado.`);
  };
  /** Título, acento viejo, título mobile y bajadas: todos opcionales. */
  const textosTitulo = () => {
    for (const campo of ["titulo", "tituloMobile", "acento", "bajada", "bajadaMobile"]) texto(campo, true);
    const ocultos = o.camposOcultos;
    if (
      ocultos !== undefined &&
      (!Array.isArray(ocultos) || !ocultos.every((c) => (CAMPOS_OCULTABLES as readonly unknown[]).includes(c)))
    )
      errores.push(`camposOcultos debe ser un array de ${CAMPOS_OCULTABLES.join(", ")}`);
    if (!esVisibilidadTextos(o.visibilidadTextos, CAMPOS_OCULTABLES))
      errores.push(`visibilidadTextos debe indicar desktop, mobile o nunca para ${CAMPOS_OCULTABLES.join(", ")}`);
  };
  const linkOpcional = (campo: string) => {
    if (o[campo] !== undefined && !esHref(o[campo])) errores.push(`${campo} debe ser una ruta interna (/) o una URL https`);
  };
  const lista = (campo: string, esItem: (v: unknown) => boolean, forma: string) => {
    if (!Array.isArray(o[campo]) || !(o[campo] as unknown[]).every(esItem)) errores.push(`${campo} debe ser un array de ${forma}`);
  };

  // Los textos son todos opcionales: lo que el admin deja vacío no se
  // muestra. Solo son obligatorios los datos sin los que la sección no se
  // puede dibujar (imágenes, destino de los enlaces, cantidad).
  switch (key) {
    case "anuncio":
      texto("texto", true);
      break;
    case "hero": {
      texto("eyebrow", true);
      textosTitulo();
      imagen("imagen", o.imagen);
      texto("imagenAlt", true);
      lista("ctas", esEnlace, "{ label, href }");
      lista(
        "usps",
        (u) => esTextoOpcional((u as { label?: unknown })?.label) && esSoloEnOpcional((u as { visibilidad?: unknown })?.visibilidad),
        "{ label, visibilidad? }",
      );
      break;
    }
    case "marquee":
      // Textos sueltos (formato viejo) o { texto, logo?, visibilidad? }.
      lista(
        "items",
        (v) =>
          esTexto(v) ||
          (!!v &&
            typeof v === "object" &&
            esTexto((v as ItemMarquee).texto) &&
            ((v as ItemMarquee).logo === undefined || esImagen((v as ItemMarquee).logo, hosts)) &&
            esSoloEnOpcional((v as ItemMarquee).visibilidad)),
        "{ texto, logo?, visibilidad? }",
      );
      break;
    case "ambientes":
    case "decoGrid": {
      textosTitulo();
      linkOpcional("linkTodos");
      lista("items", (t) => esTile(t, hosts), "tiles { eyebrow?, titulo?, imagen, href, velo? }");
      if (key === "decoGrid") lista("chips", esEnlace, "{ label, href }");
      break;
    }
    case "destacados": {
      textosTitulo();
      linkOpcional("linkTodos");
      if (typeof o.cantidad !== "number" || o.cantidad < 1 || o.cantidad > 24)
        errores.push("cantidad debe ser un número entre 1 y 24");
      if (o.skus !== undefined &&
          (!Array.isArray(o.skus) || !(o.skus as unknown[]).every(esTexto)))
        errores.push("skus debe ser un array de SKUs no vacíos");
      if (o.imagenes !== undefined) {
        if (!Array.isArray(o.imagenes) || !(o.imagenes as unknown[]).every(esTexto)) {
          errores.push("imagenes debe ser un array de textos");
        } else if ((o.imagenes as string[]).some((u) => motivoImagenInvalida(u, hosts) !== null)) {
          imagen("imagenes", (o.imagenes as string[]).find((u) => motivoImagenInvalida(u, hosts) !== null));
        }
      }
      break;
    }
    case "bannerDeco": {
      texto("eyebrow", true);
      textosTitulo();
      imagen("imagen", o.imagen);
      if (o.cta !== undefined && !esEnlace(o.cta)) errores.push("cta debe ser { label, href }");
      break;
    }
    case "servicios":
      lista(
        "items",
        (v) => {
          const it = v as { titulo?: unknown; texto?: unknown; visibilidad?: unknown };
          return (
            !!v &&
            typeof v === "object" &&
            esTextoOpcional(it.titulo) &&
            esTextoOpcional(it.texto) &&
            esSoloEnOpcional(it.visibilidad)
          );
        },
        "{ titulo?, texto? }",
      );
      break;
    case "whatsapp":
      texto("titulo", true);
      texto("texto", true);
      if (!esVisibilidadTextos(o.visibilidadTextos, CAMPOS_WHATSAPP))
        errores.push(`visibilidadTextos debe indicar desktop, mobile o nunca para ${CAMPOS_WHATSAPP.join(", ")}`);
      if (!esHref(o.href)) errores.push("href debe ser una ruta interna (/) o una URL https");
      break;
    case "tiendaOficial":
      if (o.slug !== undefined && (typeof o.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o.slug)))
        errores.push("slug debe ser la dirección de una página de marca (minúsculas, números y guiones)");
      texto("titulo", true);
      texto("cta");
      lista("skus", esTexto, "códigos de producto");
      if (Array.isArray(o.skus) && o.skus.length > 3) errores.push("skus admite hasta 3 productos");
      if (o.imagen !== undefined) imagen("imagen", o.imagen);
      texto("imagenAlt", true);
      break;
    case "promosPago":
      for (const campo of ["titulo", "cuotasTexto", "descuentoTitulo", "descuentoTexto"]) texto(campo, true);
      break;
    case "promociones":
      errores.push(...erroresPromociones(o, texto, textosTitulo, linkOpcional));
      break;
    case "visitenos":
      texto("eyebrow", true);
      textosTitulo();
      texto("direccion", true);
      texto("horarios", true);
      if (typeof o.direccion === "string" && o.direccion.length > MAX_VISITENOS.direccion)
        errores.push(`direccion no puede superar los ${MAX_VISITENOS.direccion} caracteres`);
      if (typeof o.horarios === "string" && o.horarios.length > MAX_VISITENOS.horarios)
        errores.push(`horarios no puede superar los ${MAX_VISITENOS.horarios} caracteres`);
      if (o.cta !== undefined && !esEnlace(o.cta)) errores.push("cta debe ser { label, href }");
      if (o.whatsapp !== undefined) {
        const w = o.whatsapp as { label?: unknown; texto?: unknown; visibilidad?: unknown } | null;
        const ok =
          !!w && typeof w === "object" && !Array.isArray(w) && esTexto(w.label) && (w.texto === undefined || (esTexto(w.texto) && w.texto.length <= MAX_VISITENOS.textoWhatsapp)) && esSoloEnOpcional(w.visibilidad);
        if (!ok) errores.push("whatsapp debe ser { label, texto?, visibilidad? }");
      }
      break;
    case "ofertaSemana":
    case "reels":
    case "combos":
    case "regalos":
    case "puertas": {
      const v: Validadores = {
        errores,
        texto,
        textosTitulo,
        linkOpcional,
        esTexto,
        esHref,
        esImagen: (x: unknown): x is string => esImagen(x, hosts),
        esSoloEnOpcional,
        hosts,
      };
      ({ ofertaSemana: erroresOfertaSemana, reels: erroresReels, combos: erroresCombos, regalos: erroresRegalos, puertas: erroresPuertas })[key](o, v);
      break;
    }
    case "busquedaAsistida":
      texto("eyebrow", true);
      textosTitulo();
      texto("placeholder", true);
      texto("ejemplosTitulo", true);
      lista(
        "ejemplos",
        (v) =>
          !!v &&
          typeof v === "object" &&
          esTexto((v as ItemEjemplo).texto) &&
          (v as ItemEjemplo).texto.length <= 120 &&
          esSoloEnOpcional((v as ItemEjemplo).visibilidad),
        "{ texto (hasta 120 caracteres), visibilidad? }",
      );
      break;
  }
  return errores;
}

/**
 * La sección sin los textos que el admin puso en "Nunca" (ni sus versiones
 * mobile). Se aplica al pintar: el editor sigue viendo los textos. Los que se
 * ven solo en un tamaño quedan: se ocultan por CSS (ver `textoVisibleOn`).
 */
export function sinCamposOcultos<T extends { visibilidadTextos?: Partial<Record<string, SoloEn>> }>(seccion: T): T {
  const nunca = Object.entries(seccion.visibilidadTextos ?? {}).filter(([, v]) => v === "nunca");
  if (nunca.length === 0) return seccion;
  const copia: Record<string, unknown> = { ...seccion };
  for (const [campo] of nunca) {
    delete copia[campo];
    delete copia[`${campo}Mobile`];
  }
  return copia as T;
}

/** Visibilidad → prop `visibleOn` del DS ("siempre" y "nunca" no llevan). */
export function aVisibleOn(v: Visibilidad | undefined): VisibleOn | undefined {
  return v === "desktop" || v === "mobile" ? v : undefined;
}

/** `visibleOn` de un texto de la sección. */
export function textoVisibleOn<K extends string>(
  seccion: { visibilidadTextos?: VisibilidadTextos<K> },
  campo: NoInfer<K>,
): VisibleOn | undefined {
  return aVisibleOn(seccion.visibilidadTextos?.[campo]);
}

/** Los ítems sin los que están en "Nunca". */
export function sinItemsOcultos<T extends { visibilidad?: SoloEn }>(items: readonly T[]): T[] {
  return items.filter((it) => it.visibilidad !== "nunca");
}

/** Los ítems que se ven en ese tamaño. */
export function itemsEn<T extends { visibilidad?: SoloEn }>(items: readonly T[], tamano: VisibleOn): T[] {
  return items.filter((it) => it.visibilidad === undefined || it.visibilidad === tamano);
}

/** `true` si algún ítem se ve solo en un tamaño (hay que pintar dos versiones). */
export function difierePorTamano<T extends { visibilidad?: SoloEn }>(items: readonly T[]): boolean {
  return items.some((it) => it.visibilidad === "desktop" || it.visibilidad === "mobile");
}

/**
 * El título sin las marcas `*acento*` (para aria-label). Local y no el
 * `stripAccent` del DS: el bundle del DS es "use client" y no se puede llamar
 * desde un Server Component.
 */
export function sinMarcasDeAcento(texto: string): string {
  return texto.replace(/\*([^*]+)\*/g, "$1");
}

/**
 * Pasa el formato viejo `{ titulo, acento }` (acento siempre al final) al
 * nuevo `{ titulo: "… *acento*" }`. Idempotente: sin `acento`, no toca nada.
 */
export function migrarAcento<T>(payload: T): T {
  if (!payload || typeof payload !== "object") return payload;
  const { acento, ...resto } = payload as Record<string, unknown>;
  if (acento === undefined) return payload;
  if (typeof acento !== "string" || acento.trim() === "") return resto as T;
  const titulo = typeof resto.titulo === "string" ? resto.titulo.trim() : "";
  return { ...resto, titulo: `${titulo} *${acento.trim()}*`.trim() } as T;
}

/**
 * Pasa los formatos viejos de visibilidad al actual: `camposOcultos` ⇒
 * `visibilidadTextos` en "nunca", y los ítems de la cinta como textos sueltos
 * ⇒ `{ texto }`. Idempotente.
 */
export function migrarVisibilidad<T>(payload: T): T {
  if (!payload || typeof payload !== "object") return payload;
  let o = payload as Record<string, unknown>;
  if (Array.isArray(o.camposOcultos)) {
    const { camposOcultos, ...resto } = o;
    const previos = (resto.visibilidadTextos ?? {}) as Record<string, SoloEn>;
    const convertidos = Object.fromEntries((camposOcultos as string[]).map((c) => [c, "nunca"]));
    const visibilidadTextos = { ...convertidos, ...previos };
    o = Object.keys(visibilidadTextos).length > 0 ? { ...resto, visibilidadTextos } : resto;
  }
  if (Array.isArray(o.items) && o.items.some((it) => typeof it === "string")) {
    o = { ...o, items: o.items.map((it) => (typeof it === "string" ? { texto: it } : it)) };
  }
  return o as T;
}

/** Payload usable para la sección, o null si hay que quedarse con el default. */
export function resolverSeccion(key: string, payload: unknown): unknown {
  if (!(SECCIONES_HOME as readonly string[]).includes(key)) return null;
  return erroresSeccion(key, payload).length === 0 ? payload : null;
}

/** Key de home_content con la visibilidad de las secciones. Se llama así
 *  porque antes guardaba sólo la lista de secciones ocultas. */
export const KEY_OCULTAS = "ocultas";


/**
 * Datos legales del comercio (páginas legales + footer). Viven en home_content
 * bajo su propia key, pero NO son una sección de la home: no están en
 * `SECCIONES_HOME` ni en la visibilidad, y `combinarContenidoHome` los ignora.
 * Defaults vacíos a propósito: ningún dato del comercio vive en el código.
 */
export const KEY_LEGAL = "legal";

export type DatosLegales = {
  razonSocial?: string;
  cuit?: string;
  domicilio?: string;
  email?: string;
  dataFiscalUrl?: string;
};

export const DEFAULTS_LEGAL: DatosLegales = {};

export const MAX_LEGAL = { razonSocial: 200, cuit: 13, domicilio: 300, email: 254, dataFiscalUrl: 500 } as const;

const CAMPOS_LEGALES = ["razonSocial", "cuit", "domicilio", "email", "dataFiscalUrl"] as const;

const ETIQUETA_LEGAL: Record<(typeof CAMPOS_LEGALES)[number], string> = {
  razonSocial: "Razón social",
  cuit: "CUIT",
  domicilio: "Domicilio",
  email: "Correo electrónico",
  dataFiscalUrl: "Enlace del QR de Data Fiscal",
};

/** Mismo criterio que el resto del Shop (ver `looksLikeEmail` en comprobantes/mail.ts). */
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Lectura tolerante de la fila (jsonb desconocido): solo strings, recortados; vacío = ausente. */
export function resolverDatosLegales(raw: unknown): DatosLegales {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const o = raw as Record<string, unknown>;
  const datos: DatosLegales = {};
  for (const campo of CAMPOS_LEGALES) {
    const v = o[campo];
    if (typeof v === "string" && v.trim()) datos[campo] = v.trim();
  }
  return datos;
}

/**
 * Enlace del QR de Data Fiscal normalizado a https, o null. Solo el host
 * exacto de ARCA (sin puerto) y con `qr` no vacío: el link se muestra en el
 * footer de todas las páginas, no puede apuntar a cualquier lado.
 */
export function normalizarUrlDataFiscal(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.hostname !== "qr.afip.gob.ar" || url.port !== "") return null;
  if (!url.searchParams.get("qr")?.trim()) return null;
  url.protocol = "https:";
  return url.toString();
}

/** Valida y normaliza lo que manda el editor. Errores en usted, sin lanzar. */
export function validarDatosLegales(
  payload: unknown,
): { ok: true; datos: DatosLegales } | { ok: false; errores: string[] } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, errores: ["Los datos enviados no son válidos."] };
  }
  const crudos = resolverDatosLegales(payload);
  const errores: string[] = [];
  const datos: DatosLegales = {};

  for (const campo of CAMPOS_LEGALES) {
    const valor = crudos[campo];
    if (valor === undefined) continue;
    if (valor.length > MAX_LEGAL[campo]) {
      errores.push(`El campo ${ETIQUETA_LEGAL[campo]} supera los ${MAX_LEGAL[campo]} caracteres.`);
      continue;
    }
    if (campo === "cuit") {
      if (!cuitValido(valor)) errores.push("Indique un CUIT válido (11 dígitos).");
      else datos.cuit = formatearCuit(valor);
    } else if (campo === "email") {
      const email = valor.toLowerCase();
      if (!EMAIL_RE.test(email)) errores.push("Indique un correo electrónico válido.");
      else datos.email = email;
    } else if (campo === "dataFiscalUrl") {
      const url = normalizarUrlDataFiscal(valor);
      if (!url) errores.push("Pegue el enlace del QR que le entrega ARCA (qr.afip.gob.ar).");
      else datos.dataFiscalUrl = url;
    } else {
      datos[campo] = valor;
    }
  }

  return errores.length > 0 ? { ok: false, errores } : { ok: true, datos };
}

/**
 * Visibilidad por sección saneada: sólo keys y valores conocidos. Acepta el
 * formato viejo (array de secciones ocultas ⇒ "nunca"). "siempre" se guarda
 * explícito porque algunas secciones tienen otro default.
 */
export function resolverVisibilidad(payload: unknown): MapaVisibilidad {
  const mapa: MapaVisibilidad = {};
  if (Array.isArray(payload)) {
    for (const s of SECCIONES_HOME) if (payload.includes(s)) mapa[s] = "nunca";
    return mapa;
  }
  if (!payload || typeof payload !== "object") return mapa;
  const o = payload as Record<string, unknown>;
  for (const s of SECCIONES_HOME) {
    const v = o[s];
    if ((VISIBILIDADES as readonly unknown[]).includes(v)) mapa[s] = v as Visibilidad;
  }
  return mapa;
}

/** Dónde se ve una sección. */
export function visibilidadDe(mapa: MapaVisibilidad, seccion: SeccionHome): Visibilidad {
  return mapa[seccion] ?? "siempre";
}

/**
 * Clases que ocultan algo según dónde se ve, por CSS (sin JS, sin salto de
 * hidratación). "nunca" no tiene clase: eso se resuelve no pintándolo.
 */
export function clasesVisibilidad(v: Visibilidad | undefined): string {
  if (v === "desktop") return "max-md:hidden";
  if (v === "mobile") return "md:hidden";
  return "";
}

/** Mergea filas de la DB sobre los defaults, sección por sección. */
export function combinarContenidoHome(
  filas: { key: string; payload: unknown }[],
  defaults: HomeContent = DEFAULTS_HOME,
): HomeContent {
  const porKey = new Map(filas.map((f) => [f.key, f.payload]));
  const resultado: HomeContent = { ...defaults };
  for (const key of SECCIONES_HOME) {
    if (!porKey.has(key)) continue;
    const payload = resolverSeccion(key, porKey.get(key));
    if (payload !== null) {
      // Filas guardadas antes de que existieran skus/imagenes no traen esos
      // campos: se heredan del default en vez de apagar los destacados
      // curados (el reemplazo es de sección entera, no por campo).
      const seccion =
        key === "destacados" && typeof payload === "object"
          ? {
              skus: defaults.destacados.skus,
              imagenes: defaults.destacados.imagenes,
              ...(payload as Record<string, unknown>),
            }
          : payload;
      Object.assign(resultado, { [key]: migrarVisibilidad(migrarAcento(seccion)) });
    } else if (key === "navBadge") {
      resultado.navBadge = null;
    }
  }
  if (porKey.has(KEY_ORDEN)) {
    const fila = porKey.get(KEY_ORDEN) as { secciones?: unknown } | null;
    resultado.orden = completarOrden(fila?.secciones, ORDEN_HOME);
  }
  if (porKey.has(KEY_OCULTAS)) {
    resultado.visibilidad = { ...defaults.visibilidad, ...resolverVisibilidad(porKey.get(KEY_OCULTAS)) };
  }
  return resultado;
}

const RE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** ISO con fecha, hora y offset explícito (Z o ±hh:mm): sin offset la hora sería ambigua. */
const RE_ISO_CON_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const esEnteroPositivo = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v > 0;
const esFechaIso = (v: unknown) => typeof v === "string" && RE_ISO_CON_OFFSET.test(v) && !Number.isNaN(Date.parse(v));

/** Validación de `promociones` (spec 2026-10-26-promociones-home §1). */
function erroresPromociones(
  o: Record<string, unknown>,
  texto: (campo: string, opcional?: boolean) => void,
  textosTitulo: () => void,
  linkOpcional: (campo: string) => void,
): string[] {
  const errores: string[] = [];
  texto("eyebrow", true);
  textosTitulo();
  texto("etiquetaBadge");
  texto("tituloComparador", true);
  texto("legales", true);
  linkOpcional("linkTodos");

  const skus: string[] = [];
  const item = (v: unknown, campo: string) => {
    if (!v || typeof v !== "object") return errores.push(`${campo} debe ser un objeto { sku, precioHabitual?, referencias? }`);
    const i = v as Record<string, unknown>;
    if (!esTexto(i.sku)) errores.push(`${campo}.sku debe ser un texto no vacío`);
    else skus.push(i.sku.trim().toUpperCase());
    if (i.precioHabitual !== undefined && !esEnteroPositivo(i.precioHabitual))
      errores.push(`${campo}.precioHabitual debe ser un entero positivo`);
    if (i.referencias !== undefined) {
      const refs = i.referencias;
      if (!Array.isArray(refs) || refs.length > MAX_REFERENCIAS)
        errores.push(`${campo}.referencias admite hasta ${MAX_REFERENCIAS} precios`);
      else
        refs.forEach((r, n) => {
          const ref = r as Record<string, unknown> | null;
          if (!ref || !esTexto(ref.etiqueta) || (ref.etiqueta as string).length > 40)
            errores.push(`${campo}.referencias[${n}].etiqueta debe ser un texto de hasta 40 caracteres`);
          if (!ref || !esEnteroPositivo(ref.precio)) errores.push(`${campo}.referencias[${n}].precio debe ser un entero positivo`);
        });
    }
  };

  const e = o.estrella as Record<string, unknown> | undefined;
  if (e !== undefined) {
    item(e, "estrella");
    if (e && typeof e === "object") {
      if (e.video !== undefined && !videoEmbebible(e.video)) errores.push("estrella.video debe ser un link de YouTube o Vimeo");
      if (e.unidadesPromo !== undefined && !esEnteroPositivo(e.unidadesPromo))
        errores.push("estrella.unidadesPromo debe ser un entero mayor o igual a 1");
      // Sin el stock base el contador no descuenta ventas: "quedan 5 de 5" para siempre.
      if (e.unidadesPromo !== undefined && e.stockBase === undefined)
        errores.push("Espere a que se lea el stock del producto estrella antes de guardar las unidades de promo.");
      if (e.stockBase !== undefined && !(typeof e.stockBase === "number" && Number.isInteger(e.stockBase) && e.stockBase >= 0))
        errores.push("estrella.stockBase debe ser un entero no negativo");
      if (e.sucursal !== undefined && !(typeof e.sucursal === "string" && RE_SLUG.test(e.sucursal)))
        errores.push("estrella.sucursal debe ser el slug de una sucursal");
      for (const campo of ["titulo", "bajada"]) if (e[campo] !== undefined && !esTexto(e[campo])) errores.push(`estrella.${campo} debe ser un texto no vacío`);
    }
  }

  if (!Array.isArray(o.items)) errores.push("items debe ser un array");
  else {
    if (o.items.length > MAX_ITEMS_PROMO) errores.push(`items admite hasta ${MAX_ITEMS_PROMO} productos`);
    o.items.forEach((v, n) => item(v, `items[${n}]`));
  }
  if (new Set(skus).size !== skus.length) errores.push("un producto no puede repetirse en la promo");

  for (const campo of ["inicio", "fin"] as const)
    if (o[campo] !== undefined && !esFechaIso(o[campo])) errores.push(`${campo} debe ser una fecha ISO con zona horaria`);
  if (esFechaIso(o.inicio) && esFechaIso(o.fin) && Date.parse(o.fin as string) <= Date.parse(o.inicio as string))
    errores.push("fin debe ser posterior a inicio");
  if (o.campaniaId !== undefined && !(typeof o.campaniaId === "string" && RE_UUID_CAMPANIA.test(o.campaniaId)))
    errores.push("campaniaId debe ser el id de una campaña");
  // Con campaña de precios asociada, las fechas son las de la campaña.
  if (skus.length > 0 && o.fin === undefined && o.campaniaId === undefined) errores.push("fin es obligatorio si la promo tiene productos");
  if (skus.length > 0 && typeof o.legales === "string" && o.legales.includes("{inicio}") && o.inicio === undefined)
    errores.push("Indique la fecha de inicio: los legales la mencionan con {inicio}.");
  return errores;
}
