/**
 * Metas de compra que carga el comercio (fila `metasCompra` de `shop.home_content`, «Metas del
 * carrito» en la barra de edición): «comprando desde $ X» pasa algo. Un sorteo, un regalo por
 * compra, una promo de temporada: el objetivo y sus textos son contenido, no código. En el carrito
 * se muestran como una barra más, junto a las de envío gratis y cuotas sin interés
 * (`lib/metas-carrito.ts`).
 *
 * Módulo puro. La base son los productos con impuestos (subtotal + impuestos del resumen del
 * carrito), sin el envío ni el cupón.
 */
import { fmtPesosEnteros } from "./format";
import type { MetaCarrito, SoloEnMeta } from "./metas-carrito";

export type MetaCompra = {
  /** Mientras falta. `{monto}` se reemplaza por lo que falta: «Te faltan {monto} para el sorteo». */
  texto: string;
  /** Al alcanzar el monto: «Ya participás del sorteo». */
  textoAlcanzado: string;
  /** Mínimo de la compra, con impuestos, en pesos enteros. */
  monto: number;
  /** Desde cuándo se muestra (ISO con zona horaria). Ausente: desde ya. */
  desde?: string;
  /** Hasta cuándo se muestra (ISO con zona horaria). Ausente: hasta que se quite. */
  hasta?: string;
  /** Enlace a las bases o al detalle de la promo. */
  enlace?: { label: string; href: string };
};

export type MetasCompraContent = { items: MetaCompra[] };

export const MAX_METAS_COMPRA = 3;
export const MAX_TEXTO_META = 120;
export const MARCA_MONTO = "{monto}";

/** Las metas que se muestran ahora: dentro de su ventana `desde`/`hasta`. Una fecha ilegible no apaga nada. */
export function metasCompraVigentes(items: readonly MetaCompra[], ahora: number): MetaCompra[] {
  const antes = (iso: string | undefined) => {
    const t = iso ? Date.parse(iso) : Number.NaN;
    return Number.isNaN(t) ? null : t;
  };
  return items.filter((m) => {
    const desde = antes(m.desde);
    const hasta = antes(m.hasta);
    return (desde === null || ahora >= desde) && (hasta === null || ahora < hasta);
  });
}

/**
 * La barra de una meta para el total de hoy. Sin total (cotizando) no se dibuja: no se promete
 * un faltante que todavía no se sabe.
 */
export function metaDeCompra(
  meta: MetaCompra,
  totalConImpuestos: number | null,
  indice: number,
  soloEn?: SoloEnMeta,
): MetaCarrito | null {
  if (totalConImpuestos === null || !(meta.monto > 0)) return null;
  const faltante = Math.max(0, meta.monto - totalConImpuestos);
  const alcanzada = faltante === 0;
  // En pesos enteros, redondeado para arriba: nunca se promete llegar con menos de lo que falta.
  const monto = fmtPesosEnteros(Math.ceil(faltante));
  return {
    id: `compra-${indice}`,
    texto: alcanzada ? meta.textoAlcanzado : meta.texto.replaceAll(MARCA_MONTO, monto),
    ...(!alcanzada && meta.texto.includes(MARCA_MONTO) ? { enfasis: monto } : {}),
    pct: Math.min(100, Math.floor((totalConImpuestos / meta.monto) * 100)),
    alcanzada,
    aria: alcanzada ? meta.textoAlcanzado : meta.texto.replaceAll(MARCA_MONTO, monto),
    ...(meta.enlace ? { enlace: meta.enlace } : {}),
    ...(soloEn ? { soloEn } : {}),
  };
}

type Validar = {
  errores: string[];
  esTexto: (v: unknown) => v is string;
  esHref: (v: unknown) => v is string;
  esFechaHoraIso: (v: unknown) => v is string;
};

/** Problemas del payload de `metasCompra` ([] = válido). Mensajes para quien edita. */
export function erroresMetasCompra(o: Record<string, unknown>, v: Validar): void {
  const items = o.items;
  if (!Array.isArray(items)) {
    v.errores.push("items debe ser una lista de metas");
    return;
  }
  if (items.length > MAX_METAS_COMPRA) v.errores.push(`Hasta ${MAX_METAS_COMPRA} metas a la vez.`);
  items.forEach((x, i) => {
    if (!x || typeof x !== "object" || Array.isArray(x)) {
      v.errores.push(`items[${i}] debe ser { texto, textoAlcanzado, monto }`);
      return;
    }
    const m = x as Record<string, unknown>;
    for (const campo of ["texto", "textoAlcanzado"] as const) {
      if (!v.esTexto(m[campo])) v.errores.push(`Meta ${i + 1}: falta el ${campo === "texto" ? "texto mientras falta" : "texto al alcanzarla"}.`);
      else if ((m[campo] as string).length > MAX_TEXTO_META)
        v.errores.push(`Meta ${i + 1}: los textos van hasta ${MAX_TEXTO_META} caracteres.`);
    }
    if (typeof m.monto !== "number" || !Number.isInteger(m.monto) || m.monto < 1 || m.monto > 100_000_000)
      v.errores.push(`Meta ${i + 1}: el monto debe ser un entero en pesos.`);
    for (const campo of ["desde", "hasta"] as const)
      if (m[campo] !== undefined && !v.esFechaHoraIso(m[campo])) v.errores.push(`Meta ${i + 1}: ${campo} debe ser una fecha con hora.`);
    if (v.esFechaHoraIso(m.desde) && v.esFechaHoraIso(m.hasta) && Date.parse(m.desde) >= Date.parse(m.hasta))
      v.errores.push(`Meta ${i + 1}: «desde» tiene que ser antes que «hasta».`);
    if (m.enlace !== undefined) {
      const e = m.enlace as { label?: unknown; href?: unknown } | null;
      if (!e || typeof e !== "object" || !v.esTexto(e.label) || !v.esHref(e.href))
        v.errores.push(`Meta ${i + 1}: el enlace necesita texto y una ruta interna (/) o una URL https.`);
    }
  });
}
