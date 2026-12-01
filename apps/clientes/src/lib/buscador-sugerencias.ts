/**
 * Armado del desplegable del buscador del header con texto escrito (tanda 2,
 * buscador 4A): arriba hasta 4 sugerencias que completan lo escrito
 * (búsquedas frecuentes que empiezan con el texto y la categoría que más
 * aparece entre los productos encontrados), después la fila «Ver todos los
 * resultados» (el mismo destino que Enter) y abajo 3 productos.
 *
 * Módulo puro (lo usa SearchAutocomplete): las opciones salen en el orden en
 * que las recorren las flechas, cada una con su href y un id estable, así el
 * componente sólo pinta y navega.
 */
import type { Product } from "@/data/products";
import { normalizarTexto } from "./catalogo-atributos";
import { IA_PLAN, hrefCatalogo, leerEstado } from "./catalogo-url";
import { hrefBusqueda } from "./busqueda-inteligente/descubrimiento";

/** Sugerencias arriba, contando la de categoría. */
export const MAX_SUGERENCIAS = 4;
/** Productos que se muestran abajo. */
export const PRODUCTOS_EN_DESPLEGABLE = 3;

/** Minúsculas, sin tildes y con los espacios colapsados: lo que se compara. */
export function normalizarConsulta(texto: string): string {
  return normalizarTexto(texto).trim().replace(/\s+/g, " ");
}

/**
 * Búsquedas frecuentes que completan lo escrito: empiezan con el texto (sin
 * importar tildes, mayúsculas ni espacios de más), sin la que es igual a lo
 * escrito y sin repetidas, en el orden en que vienen (el de más usos).
 */
export function frecuentesQueCompletan(frecuentes: readonly string[], texto: string, max = MAX_SUGERENCIAS): string[] {
  const escrito = normalizarConsulta(texto);
  if (!escrito || max <= 0) return [];
  const vistas = new Set<string>([escrito]);
  const salida: string[] = [];
  for (const f of frecuentes) {
    const limpia = f.trim().replace(/\s+/g, " ");
    const n = normalizarConsulta(limpia);
    if (!n.startsWith(escrito) || vistas.has(n)) continue;
    vistas.add(n);
    salida.push(limpia);
    if (salida.length >= max) break;
  }
  return salida;
}

/**
 * Parte una sugerencia en lo escrito y lo agregado (lo agregado va en
 * negrita). El corte se busca sobre la sugerencia ORIGINAL: al sacar tildes el
 * largo puede cambiar («lámpara» escrita como «lampara»), así que se avanza
 * letra por letra hasta cubrir lo escrito ya normalizado. Si la sugerencia no
 * empieza con el texto, todo es agregado.
 */
export function partirSugerencia(sugerencia: string, texto: string): { escrito: string; agregado: string } {
  const objetivo = normalizarConsulta(texto);
  if (!objetivo || !normalizarConsulta(sugerencia).startsWith(objetivo)) return { escrito: "", agregado: sugerencia };
  const letras = [...sugerencia];
  for (let i = 1; i <= letras.length; i++) {
    const prefijo = letras.slice(0, i).join("");
    if (normalizarConsulta(prefijo) === objetivo) {
      // Lo que sigue a lo escrito empieza en la letra siguiente (incluido un espacio).
      let fin = i;
      // Marcas de tilde sueltas (texto en NFD) quedan con la letra escrita.
      while (fin < letras.length && /\p{M}/u.test(letras[fin])) fin++;
      return { escrito: letras.slice(0, fin).join(""), agregado: letras.slice(fin).join("") };
    }
  }
  return { escrito: "", agregado: sugerencia };
}

/**
 * Nombres de las categorías propias por id (`/api/shop/categorias-propias`).
 * Vacío = el comercio no armó árbol: vale la categoría de Alegra del producto.
 * `null` = todavía no se sabe (o no se pudo leer): no se sugiere categoría.
 */
export type NombresCategoria = Readonly<Record<string, string>> | null;

/**
 * Categoría del producto tal como la filtra `?categoria=`: con árbol propio,
 * el nombre de su categoría propia; sin árbol, la de Alegra (mismo criterio
 * que `facetasDeProductos` del chat).
 */
function categoriaDe(p: Pick<Product, "category" | "categoriaPropiaId">, nombres: Readonly<Record<string, string>>): string | undefined {
  const conArbol = Object.keys(nombres).length > 0;
  if (!conArbol) return p.category || undefined;
  return p.categoriaPropiaId ? nombres[p.categoriaPropiaId] : undefined;
}

/**
 * La categoría que más aparece entre los productos encontrados (todos los que
 * devolvió la búsqueda, no sólo los que se muestran). Empate: la que aparece
 * primero (el orden es el de relevancia). Si ninguna se repite, la del primero
 * que tenga categoría.
 */
export function categoriaSugerida(
  productos: readonly Pick<Product, "category" | "categoriaPropiaId">[],
  nombres: NombresCategoria,
): string | undefined {
  if (!nombres) return undefined;
  const conteo = new Map<string, number>();
  for (const p of productos) {
    const c = categoriaDe(p, nombres);
    if (c) conteo.set(c, (conteo.get(c) ?? 0) + 1);
  }
  let mejor: string | undefined;
  let max = 0;
  // Map conserva el orden de inserción: ante un empate gana la primera.
  for (const [c, n] of conteo) {
    if (n > max) {
      mejor = c;
      max = n;
    }
  }
  return mejor;
}

/**
 * Búsqueda filtrada por una categoría: directo al catálogo (`/buscar` no lleva
 * filtros). Con el flag `busqueda-ia` lleva `ia=1`: la página usa el plan de la
 * consulta (el mismo que usó el desplegable para encontrar los productos), así
 * una consulta en lenguaje natural no cae en la búsqueda clásica y da 0.
 */
export function hrefBusquedaEnCategoria(texto: string, categoria: string, busquedaIa = false): string {
  // Por `leerEstado`, así el orden es el default con búsqueda (relevancia) y no se escribe.
  return hrefCatalogo(leerEstado({ q: texto, categoria: [categoria], ...(busquedaIa ? { ia: IA_PLAN } : {}) }));
}

export type OpcionBuscador =
  | { tipo: "todos"; id: string; texto: string; href: string }
  | { tipo: "sugerencia"; id: string; texto: string; href: string; escrito: string; agregado: string }
  | { tipo: "categoria"; id: string; texto: string; categoria: string; href: string }
  | { tipo: "filtro"; id: string; nombre: string; clase: "categoria" | "marca"; href: string }
  | { tipo: "producto"; id: string; productoId: string; href: string };

/** Categorías y marcas cuyo nombre coincide con lo escrito (`/api/shop/sugerencias`). */
export interface PorNombre {
  categorias: readonly string[];
  marcas: readonly string[];
}

/** Filas de categoría o marca por nombre, como mucho. */
export const MAX_FILTROS = 3;

/**
 * Opciones del desplegable en el orden de las flechas:
 *
 * 1. «Ver todos» (lo escrito tal cual, el mismo destino que Enter): primero, para que quede claro
 *    que Enter muestra todo.
 * 2. Búsquedas que completan lo escrito y, al final, la búsqueda dentro de la categoría que más
 *    aparece entre los productos (hasta `MAX_SUGERENCIAS` entre todas).
 * 3. Categorías y marcas cuyo nombre coincide (hasta `MAX_FILTROS`): llevan al catálogo filtrado.
 * 4. Hasta 3 productos.
 *
 * - `texto`: lo escrito ahora (las sugerencias y «Ver todos», que es el Enter).
 * - `textoProductos`: para qué texto se buscaron los productos (la categoría cita ese texto; puede
 *   ir un instante detrás de lo escrito).
 * - `conVerTodos`: falso cuando la búsqueda ya terminó sin productos.
 */
export function opcionesBuscador(args: {
  texto: string;
  textoProductos: string;
  completas: readonly string[] | null;
  categoria?: string;
  porNombre?: PorNombre | null;
  productos: readonly Pick<Product, "id">[];
  busquedaIa: boolean;
  conVerTodos: boolean;
}): OpcionBuscador[] {
  const texto = args.texto.trim();
  if (!texto) return [];
  const opciones: OpcionBuscador[] = [];
  if (args.conVerTodos) opciones.push({ tipo: "todos", id: "todos", texto, href: hrefBusqueda(texto, args.busquedaIa) });

  // «x en Categoría» no va si la categoría ya aparece por nombre (llevaría casi al mismo lugar) ni si
  // lo escrito es una marca («macro en Bulbos» no dice nada: la fila de la marca sí).
  const porNombreCat = new Set((args.porNombre?.categorias ?? []).map(normalizarConsulta));
  const esMarca = (args.porNombre?.marcas ?? []).length > 0;
  const conCategoria =
    !!args.categoria && !!args.textoProductos.trim() && !esMarca && !porNombreCat.has(normalizarConsulta(args.categoria));
  const lugares = MAX_SUGERENCIAS - (conCategoria ? 1 : 0);
  for (const s of frecuentesQueCompletan(args.completas ?? [], texto, lugares)) {
    opciones.push({ tipo: "sugerencia", id: `sugerencia:${normalizarConsulta(s)}`, texto: s, href: hrefBusqueda(s, args.busquedaIa), ...partirSugerencia(s, texto) });
  }
  if (conCategoria) {
    const t = args.textoProductos.trim();
    opciones.push({ tipo: "categoria", id: "categoria", texto: t, categoria: args.categoria!, href: hrefBusquedaEnCategoria(t, args.categoria!, args.busquedaIa) });
  }

  const filtros: OpcionBuscador[] = [
    ...(args.porNombre?.categorias ?? []).map((nombre) => ({
      tipo: "filtro" as const,
      id: `filtro:categoria:${normalizarConsulta(nombre)}`,
      nombre,
      clase: "categoria" as const,
      href: hrefCatalogo(leerEstado({ categoria: [nombre] })),
    })),
    ...(args.porNombre?.marcas ?? []).map((nombre) => ({
      tipo: "filtro" as const,
      id: `filtro:marca:${normalizarConsulta(nombre)}`,
      nombre,
      clase: "marca" as const,
      href: hrefCatalogo(leerEstado({ marca: [nombre] })),
    })),
  ];
  opciones.push(...filtros.slice(0, MAX_FILTROS));

  for (const p of args.productos.slice(0, PRODUCTOS_EN_DESPLEGABLE)) {
    opciones.push({ tipo: "producto", id: `producto:${p.id}`, productoId: p.id, href: `/producto/${p.id}` });
  }
  return opciones;
}

/**
 * Opción activa después de una flecha. `actual` es el id de la activa (o
 * `null`, con el foco "en el campo"): ↓ desde el campo va a la primera; ↑
 * desde la primera vuelve al campo; ↑ desde el campo va a la última. En los
 * bordes no da la vuelta.
 */
export function moverActiva(opciones: readonly Pick<OpcionBuscador, "id">[], actual: string | null, tecla: "ArrowDown" | "ArrowUp"): string | null {
  if (!opciones.length) return null;
  const i = actual == null ? -1 : opciones.findIndex((o) => o.id === actual);
  if (tecla === "ArrowDown") return opciones[Math.min(i + 1, opciones.length - 1)].id;
  if (i < 0) return opciones[opciones.length - 1].id;
  return i === 0 ? null : opciones[i - 1].id;
}

/** Categorías o marcas que se sugieren por nombre (como mucho). */
export const MAX_POR_NOMBRE = 2;

/**
 * Nombres (de categoría o de marca) que coinciden con lo escrito: cada palabra escrita (desde 2
 * letras) es el comienzo de alguna palabra del nombre, sin importar tildes ni mayúsculas
 * («refl» → «Reflectores», «tira led» → «Tiras LED»). Primero los que arrancan con lo escrito y,
 * entre iguales, los más cortos (lo más general). Sin repetidos.
 */
export function coincidenPorNombre(nombres: readonly string[], texto: string, max = MAX_POR_NOMBRE): string[] {
  const palabras = normalizarConsulta(texto).split(" ").filter((p) => p.length >= 2);
  if (!palabras.length || max <= 0) return [];
  const vistos = new Set<string>();
  const candidatos: { nombre: string; alInicio: boolean }[] = [];
  for (const nombre of nombres) {
    const n = normalizarConsulta(nombre);
    if (!n || vistos.has(n)) continue;
    const propias = n.split(/[\s/-]+/);
    if (!palabras.every((p) => propias.some((w) => w.startsWith(p)))) continue;
    vistos.add(n);
    candidatos.push({ nombre, alInicio: n.startsWith(palabras[0]) });
  }
  return candidatos
    .sort((a, b) => Number(b.alInicio) - Number(a.alInicio) || a.nombre.length - b.nombre.length || a.nombre.localeCompare(b.nombre, "es"))
    .slice(0, max)
    .map((c) => c.nombre);
}
