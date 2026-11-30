/**
 * Hub de la cuenta (`/cuenta`, ítem Cuenta del menú inferior): qué entradas de
 * «Mis cosas» ve cada identidad y la lista de «Ayuda y contacto». Módulo PURO:
 * las listas salen de las mismas fuentes que Mi cuenta y el footer
 * (`seccionesVisibles`, `columnasFooter`, `linksContacto`), sin duplicarlas.
 */
import { hrefInstagram, type DatosFooter } from "@/data/footer";
import { columnasFooter, linksContacto } from "./legales/footer";
import {
  seccionesVisibles,
  type Capacidades,
  type CapacidadesDespliegue,
  type IdSeccion,
} from "./mi-cuenta-nav";

export interface EnlaceCuenta {
  id: string;
  label: string;
  href: string;
  /** Sitio de afuera (WhatsApp, mapa, Instagram, Defensa del Consumidor): abre en otra pestaña. */
  externo: boolean;
}

/**
 * Secciones de Mi cuenta que el hub ofrece, en este orden. El resto
 * (Pagos, Presupuestos, Seguridad…) sigue en el menú de Mi cuenta.
 */
const SECCIONES_HUB: readonly IdSeccion[] = ["pedidos", "favoritos", "facturas", "direcciones", "datos"];

/** Rótulos más cortos que los del menú de Mi cuenta, como en el diseño del hub. */
const LABEL_HUB: Partial<Record<IdSeccion, string>> = {
  pedidos: "Mis pedidos",
  direcciones: "Direcciones",
};

/**
 * «Mis cosas»: con la visibilidad de Mi cuenta (favoritos y datos sólo con
 * Clerk, facturas sólo a cuenta corriente, direcciones sólo con envío a
 * domicilio). Sin identidad no se llama: el hub muestra la tarjeta de ingreso.
 */
export function misCosas(c: Capacidades, despliegue: CapacidadesDespliegue): EnlaceCuenta[] {
  const visibles = seccionesVisibles(c, despliegue);
  return SECCIONES_HUB.flatMap((id) => {
    const s = visibles.find((v) => v.id === id);
    return s?.href ? [{ id, label: LABEL_HUB[id] ?? s.label, href: s.href, externo: false }] : [];
  });
}

const esExterno = (href: string) => !href.startsWith("/");

/**
 * «Ayuda y contacto»: lo del footer, a dos toques desde cualquier página (en el
 * catálogo infinito el footer no se alcanza). Orden: contacto (WhatsApp,
 * locales y enlaces extra de la fila `footer`), cuentas de Instagram, páginas
 * institucionales publicadas y, al final, la columna Legales con «Envíos y
 * pagos» primero (es lo que más se consulta antes de comprar).
 */
export function ayudaYContacto(ctx: {
  footer: DatosFooter;
  paginas?: readonly { label: string; href: string }[];
}): EnlaceCuenta[] {
  const contacto = linksContacto(ctx.footer).map((l, i) => ({
    id: `contacto-${i}`,
    label: l.label,
    href: l.href,
    externo: esExterno(l.href),
  }));
  const redes = ctx.footer.redes.map((r) => ({
    id: `instagram-${r.usuario}`,
    // Siempre el usuario: el nombre cargado a veces ya es «Instagram» y quedaba «Instagram Instagram».
    label: `Instagram @${r.usuario}`,
    href: hrefInstagram(r.usuario),
    externo: true,
  }));
  const paginas = (ctx.paginas ?? []).map((p) => ({
    id: `pagina-${p.href}`,
    label: p.label,
    href: p.href,
    externo: esExterno(p.href),
  }));
  const legales = (
    columnasFooter({ arrepentimiento: true, footer: ctx.footer }).find((c) => c.title === "Legales")?.links ?? []
  ).map((l) => ({ id: `legal-${l.href}`, label: l.label, href: l.href, externo: esExterno(l.href) }));
  const envios = legales.filter((l) => l.href === "/envios-y-pagos");
  const resto = legales.filter((l) => l.href !== "/envios-y-pagos");
  return [...contacto, ...redes, ...paginas, ...envios, ...resto];
}
