import type { ComponentType } from "react";
import type { SeccionHome } from "@/data/home-defaults";
import { EditorAnuncio } from "./EditorAnuncio";
import { EditorBusquedaAsistida } from "./EditorBusquedaAsistida";
import { EditorBannerDeco } from "./EditorBannerDeco";
import { EditorDestacados } from "./EditorDestacados";
import { EditorHero } from "./EditorHero";
import { EditorMarquee } from "./EditorMarquee";
import { EditorMetasCompra } from "./EditorMetasCompra";
import { EditorNavBadge } from "./EditorNavBadge";
import { EditorPromociones } from "./EditorPromociones";
import { EditorPromosPago } from "./EditorPromosPago";
import { EditorServicios } from "./EditorServicios";
import { EditorTiendaOficial } from "./EditorTiendaOficial";
import { EditorTiles } from "./EditorTiles";
import { EditorVisitenos } from "./EditorVisitenos";
import { EditorWhatsapp } from "./EditorWhatsapp";
import { EditorCombos, EditorOfertaSemana, EditorPuertas, EditorReels, EditorRegalos } from "./EditoresVidriera";

export interface EditorProps<T> {
  valor: T;
  onChange: (v: T) => void;
}

/**
 * Registro de editores por sección. Quedan todas las `SECCIONES_HOME`
 * cubiertas: `ambientes`/`decoGrid` comparten `EditorTiles` (mismo
 * contrato `SeccionTilesContent`, `decoGrid` además con `chips`).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- registro heterogéneo por sección: cada Editor tipa su propio payload
export const EDITORES: Record<SeccionHome, ComponentType<EditorProps<any>>> = {
  anuncio: EditorAnuncio,
  hero: EditorHero,
  marquee: EditorMarquee,
  ambientes: EditorTiles,
  destacados: EditorDestacados,
  tiendaOficial: EditorTiendaOficial,
  bannerDeco: EditorBannerDeco,
  decoGrid: EditorTiles,
  servicios: EditorServicios,
  navBadge: EditorNavBadge,
  whatsapp: EditorWhatsapp,
  busquedaAsistida: EditorBusquedaAsistida,
  promociones: EditorPromociones,
  promosPago: EditorPromosPago,
  visitenos: EditorVisitenos,
  ofertaSemana: EditorOfertaSemana,
  reels: EditorReels,
  combos: EditorCombos,
  regalos: EditorRegalos,
  puertas: EditorPuertas,
  metasCompra: EditorMetasCompra,
};
