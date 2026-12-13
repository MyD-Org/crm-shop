/**
 * Validación de las secciones de vidriera (la llama `erroresSeccion` de `data/home-defaults.ts`,
 * que la usan las acciones del editor y la lectura de la home: una fila inválida no pisa el
 * default). Mensajes técnicos, en el registro del admin: los ve quien edita.
 */
import {
  MAX_CANTIDAD_LINEA,
  MAX_COMBOS,
  MAX_CORTES_REGALOS,
  MAX_LINEAS_COMBO,
  MAX_PUERTAS,
  MAX_REELS,
  MAX_SKUS_REEL,
  MAX_SKUS_REGALOS,
  MAX_VARIANTES_OFERTA,
} from "./tipos";

/** Las piezas de validación comunes que ya arma `erroresSeccion` (mismos mensajes en toda la home). */
export type Validadores = {
  errores: string[];
  /** Texto obligatorio, u opcional si `opcional`. */
  texto: (campo: string, opcional?: boolean) => void;
  textosTitulo: () => void;
  linkOpcional: (campo: string) => void;
  esTexto: (v: unknown) => v is string;
  esHref: (v: unknown) => v is string;
  esImagen: (v: unknown) => v is string;
  esSoloEnOpcional: (v: unknown) => boolean;
  hosts: readonly string[];
};

/** ISO con fecha, hora y offset explícito (Z o ±hh:mm): sin offset la hora sería ambigua. */
const RE_ISO_CON_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
export const esFechaHoraIso = (v: unknown): v is string =>
  typeof v === "string" && RE_ISO_CON_OFFSET.test(v) && !Number.isNaN(Date.parse(v));
const esFechaDia = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const esEnteroEntre = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

const EXTENSIONES_VIDEO = ["mp4", "webm"];

/**
 * Motivo por el que `v` no es un video válido, o null. Igual que las imágenes: una ruta local o
 * una URL https de un host de medios habilitado, y además con extensión de video (no se embeben
 * URLs libres: el `<video>` sólo carga lo que sube el editor).
 */
export function motivoVideoInvalido(v: unknown, hosts: readonly string[]): null | "host" | "formato" {
  if (typeof v !== "string" || !v.trim()) return "formato";
  const u = v.trim();
  const ext = (ruta: string) => ruta.split(".").pop()?.toLowerCase() ?? "";
  if (u.startsWith("/")) return !u.startsWith("//") && EXTENSIONES_VIDEO.includes(ext(u)) ? null : "formato";
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return "formato";
  }
  if (url.protocol !== "https:" || url.search || url.hash || !EXTENSIONES_VIDEO.includes(ext(url.pathname))) return "formato";
  return hosts.includes(url.hostname) ? null : "host";
}

function video(v: Validadores, campo: string, valor: unknown) {
  const m = motivoVideoInvalido(valor, v.hosts);
  if (m === "host") v.errores.push(`${campo}: el host del video no está habilitado (SHOP_MEDIA_HOSTS).`);
  else if (m === "formato") v.errores.push(`${campo} debe ser un video mp4 subido desde el editor.`);
}

function imagenOpcional(v: Validadores, campo: string, valor: unknown) {
  if (valor !== undefined && !v.esImagen(valor))
    v.errores.push(`${campo} debe ser una ruta local (/images/...) o una URL https de un host habilitado.`);
}

function lista(v: Validadores, o: Record<string, unknown>, campo: string, max: number): unknown[] | null {
  const valor = o[campo];
  if (!Array.isArray(valor)) {
    v.errores.push(`${campo} debe ser una lista`);
    return null;
  }
  if (valor.length > max) v.errores.push(`${campo} admite hasta ${max} elementos`);
  return valor;
}

const esObjeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

export function erroresOfertaSemana(o: Record<string, unknown>, v: Validadores): void {
  v.texto("eyebrow", true);
  v.textosTitulo();
  const variantes = lista(v, o, "variantes", MAX_VARIANTES_OFERTA);
  const vistos = new Set<string>();
  variantes?.forEach((x, i) => {
    if (!esObjeto(x) || !v.esTexto(x.sku)) return v.errores.push(`variantes[${i}].sku debe ser un código de producto`);
    if (x.etiqueta !== undefined && (!v.esTexto(x.etiqueta) || x.etiqueta.length > 24))
      v.errores.push(`variantes[${i}].etiqueta debe ser un texto de hasta 24 caracteres`);
    const k = x.sku.trim().toUpperCase();
    if (vistos.has(k)) v.errores.push("un producto no puede repetirse en la oferta");
    vistos.add(k);
  });
  if (o.video !== undefined) video(v, "video", o.video);
  imagenOpcional(v, "poster", o.poster);
  if (o.hasta !== undefined && !esFechaHoraIso(o.hasta)) v.errores.push("hasta debe ser una fecha ISO con zona horaria");
}

export function erroresReels(o: Record<string, unknown>, v: Validadores): void {
  v.textosTitulo();
  if (o.perfil !== undefined) {
    const p = o.perfil;
    if (!esObjeto(p) || !v.esTexto(p.label) || !v.esHref(p.href)) v.errores.push("perfil debe ser { label, href }");
  }
  if (o.historias !== undefined && typeof o.historias !== "boolean") v.errores.push("historias debe ser verdadero o falso");
  const items = lista(v, o, "items", MAX_REELS);
  items?.forEach((x, i) => {
    if (!esObjeto(x)) return v.errores.push(`items[${i}] debe ser { video, poster?, sku?, etiqueta? }`);
    video(v, `items[${i}].video`, x.video);
    imagenOpcional(v, `items[${i}].poster`, x.poster);
    if (x.sku !== undefined && !v.esTexto(x.sku)) v.errores.push(`items[${i}].sku debe ser un código de producto`);
    if (x.skus !== undefined && (!Array.isArray(x.skus) || x.skus.length > MAX_SKUS_REEL || !x.skus.every((s) => v.esTexto(s))))
      v.errores.push(`items[${i}].skus debe ser una lista de hasta ${MAX_SKUS_REEL} códigos de producto`);
    if (x.etiqueta !== undefined && (!v.esTexto(x.etiqueta) || x.etiqueta.length > 16))
      v.errores.push(`items[${i}].etiqueta debe ser un texto de hasta 16 caracteres`);
    if (x.enlace !== undefined) {
      const e = x.enlace;
      if (!esObjeto(e) || !v.esTexto(e.label) || e.label.length > 40 || !v.esHref(e.href))
        v.errores.push(`items[${i}].enlace debe ser { label (hasta 40 caracteres), href (ruta interna o URL https) }`);
    }
    if (!v.esSoloEnOpcional(x.visibilidad)) v.errores.push(`items[${i}].visibilidad no es válida`);
  });
}

export function erroresCombos(o: Record<string, unknown>, v: Validadores): void {
  v.textosTitulo();
  v.linkOpcional("linkTodos");
  const items = lista(v, o, "items", MAX_COMBOS);
  items?.forEach((x, i) => {
    if (!esObjeto(x)) return v.errores.push(`items[${i}] debe ser { titulo, lineas }`);
    if (!v.esTexto(x.titulo)) v.errores.push(`items[${i}].titulo debe ser un texto no vacío`);
    for (const campo of ["eyebrow", "bajada"])
      if (x[campo] !== undefined && !v.esTexto(x[campo])) v.errores.push(`items[${i}].${campo} debe ser un texto no vacío`);
    imagenOpcional(v, `items[${i}].imagen`, x.imagen);
    if (!v.esSoloEnOpcional(x.visibilidad)) v.errores.push(`items[${i}].visibilidad no es válida`);
    const lineas = x.lineas;
    if (!Array.isArray(lineas) || lineas.length === 0 || lineas.length > MAX_LINEAS_COMBO) {
      v.errores.push(`items[${i}].lineas debe tener entre 1 y ${MAX_LINEAS_COMBO} productos`);
      return;
    }
    const vistos = new Set<string>();
    lineas.forEach((l, j) => {
      if (!esObjeto(l) || !v.esTexto(l.sku)) return v.errores.push(`items[${i}].lineas[${j}].sku debe ser un código de producto`);
      if (!esEnteroEntre(l.cantidad, 1, MAX_CANTIDAD_LINEA))
        v.errores.push(`items[${i}].lineas[${j}].cantidad debe ser un entero entre 1 y ${MAX_CANTIDAD_LINEA}`);
      const k = l.sku.trim().toUpperCase();
      if (vistos.has(k)) v.errores.push(`items[${i}]: un producto no puede repetirse en el combo (sume la cantidad)`);
      vistos.add(k);
    });
  });
}

export function erroresRegalos(o: Record<string, unknown>, v: Validadores): void {
  v.texto("eyebrow", true);
  v.textosTitulo();
  v.linkOpcional("linkTodos");
  v.texto("linkTodosTexto", true);
  imagenOpcional(v, "fondo", o.fondo);
  if (o.fecha !== undefined && !esFechaDia(o.fecha)) v.errores.push("fecha debe ser un día AAAA-MM-DD");
  if (o.hasta !== undefined && !esFechaHoraIso(o.hasta)) v.errores.push("hasta debe ser una fecha ISO con zona horaria");
  if (typeof o.eyebrow === "string" && o.eyebrow.includes("{dias}") && o.fecha === undefined)
    v.errores.push("Indique la fecha: el texto superior usa {dias}.");
  const cortes = lista(v, o, "cortes", MAX_CORTES_REGALOS);
  if (cortes && !cortes.every((c) => esEnteroEntre(c, 1, 100_000_000)))
    v.errores.push("cortes debe ser una lista de montos enteros en pesos");
  const skus = lista(v, o, "skus", MAX_SKUS_REGALOS);
  if (skus && !skus.every(v.esTexto)) v.errores.push("skus debe ser una lista de códigos de producto");
}

export function erroresPuertas(o: Record<string, unknown>, v: Validadores): void {
  v.textosTitulo();
  const items = lista(v, o, "items", MAX_PUERTAS);
  items?.forEach((x, i) => {
    if (!esObjeto(x)) return v.errores.push(`items[${i}] debe ser { titulo, imagen, href }`);
    if (!v.esTexto(x.titulo)) v.errores.push(`items[${i}].titulo debe ser un texto no vacío`);
    for (const campo of ["bajada", "imagenAlt"])
      if (x[campo] !== undefined && !v.esTexto(x[campo])) v.errores.push(`items[${i}].${campo} debe ser un texto no vacío`);
    if (!v.esImagen(x.imagen)) v.errores.push(`items[${i}].imagen debe ser una ruta local o una URL https de un host habilitado`);
    if (!v.esHref(x.href)) v.errores.push(`items[${i}].href debe ser una ruta interna (/) o una URL https`);
    if (x.oscura !== undefined && typeof x.oscura !== "boolean") v.errores.push(`items[${i}].oscura debe ser verdadero o falso`);
    if (!v.esSoloEnOpcional(x.visibilidad)) v.errores.push(`items[${i}].visibilidad no es válida`);
  });
}
