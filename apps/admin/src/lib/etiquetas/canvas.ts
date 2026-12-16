/**
 * Dibujo en canvas (navegador) de las etiquetas que van como BITMAP, y de la vista previa del
 * 29x20. Las mismas funciones alimentan la vista previa y la impresión. Nada toca el DOM al
 * importar: `ajustarTexto` y `moduloQr` son puros y se testean sin DOM.
 */
import { matrizQr } from "./qr"
import { PRECIO4, PRECIO55, QR6, type CeldaPrecio, type CodigoPrecio4, type FilaTspl, type HojaPrecio, type HojaQr, type CeldaPrecio55 } from "./trabajos"

/** px por mm de la impresora (203 dpi). */
const PUNTOS_POR_MM = 8

// Posiciones dentro de la celda de 400x400 del QR 6 por hoja (la hoja que aprobó la usuaria).
const QR_ARRIBA = 35
const NOMBRE_Y = 318
const WEB_Y = 358
const ANCHO_TEXTO = 360
const NOMBRE_MIN_PX = 18
const FUENTE = "Arial, Helvetica, sans-serif"

/**
 * Texto que entra en `maxAncho`: baja la fuente de `pxInicial` hasta `pxMin` y, si aun así no
 * entra, lo corta con elipsis. `medir(texto, px)` devuelve el ancho en px (measureText).
 */
export function ajustarTexto(
  texto: string,
  maxAncho: number,
  pxInicial: number,
  pxMin: number,
  medir: (texto: string, px: number) => number,
): { texto: string; px: number } {
  const t = texto.trim()
  for (let px = pxInicial; px >= pxMin; px--) {
    if (medir(t, px) <= maxAncho) return { texto: t, px }
  }
  let corto = t
  while (corto.length > 0 && medir(corto + "…", pxMin) > maxAncho) corto = corto.slice(0, -1)
  return { texto: corto.trimEnd() + "…", px: pxMin }
}

/** Mayor tamaño de fuente (px, entre `pxMin` y `pxMax`) con el que `texto` entra en `maxAncho`. */
export function pxQueEntra(
  texto: string,
  maxAncho: number,
  pxMax: number,
  pxMin: number,
  medir: (texto: string, px: number) => number,
): number {
  for (let px = pxMax; px > pxMin; px--) if (medir(texto, px) <= maxAncho) return px
  return pxMin
}

/**
 * Medidas (en puntos de 203 dpi) de una etiqueta de precio dibujada en su propio sistema: nombre
 * arriba, precio grande con "con efectivo" y el otro precio, QR opcional a la derecha y franja del
 * código de barras abajo. La misma composición sirve para el 4 por hoja (75x50 girada) y para el
 * rollo de 55x45 (una por fila, sin girar).
 */
export interface MedidasPrecio {
  ancho: number
  alto: number
  util: number
  nombrePx: number
  nombreMinPx: number
  grandeMaxPx: number
  grandeMinPx: number
  rotuloPx: number
  listaPx: number
  sepNombre: number
  /** Separación nombre-precio cuando hay código de barras (más chica para que entre la franja). */
  sepNombreConCodigo: number
  sepPie: number
  qrLado: number
  qrSep: number
  codAlto: number
  codSep: number
  codTextoPx: number
  codTextoSep: number
}

// Etiqueta de precio 4 por hoja: cada celda de 400x600 de la hoja se dibuja GIRADA 90°, así la
// etiqueta se lee apaisada (75x50 mm = 600x400 en su propio sistema). QR de 20 mm.
export const MEDIDAS_PRECIO4: MedidasPrecio = {
  ancho: 600,
  alto: 400,
  util: 560,
  nombrePx: 40,
  nombreMinPx: 26,
  grandeMaxPx: 200,
  grandeMinPx: 40,
  rotuloPx: 30,
  listaPx: 46,
  sepNombre: 24,
  sepNombreConCodigo: 16,
  sepPie: 24,
  qrLado: 160,
  qrSep: 16,
  codAlto: 56,
  codSep: 14,
  codTextoPx: 20,
  codTextoSep: 4,
}
export const CELDA_PRECIO4 = { ancho: MEDIDAS_PRECIO4.ancho, alto: MEDIDAS_PRECIO4.alto, util: MEDIDAS_PRECIO4.util } as const

// Etiqueta de precio 55x45 (rollo precortado, una por fila): 440x360 sin girar. QR de 17 mm.
export const MEDIDAS_PRECIO55: MedidasPrecio = {
  ancho: PRECIO55.ancho,
  alto: PRECIO55.alto,
  util: 408,
  nombrePx: 34,
  nombreMinPx: 22,
  grandeMaxPx: 150,
  grandeMinPx: 34,
  rotuloPx: 26,
  listaPx: 38,
  sepNombre: 18,
  sepNombreConCodigo: 12,
  sepPie: 14,
  qrLado: 136,
  qrSep: 12,
  codAlto: 44,
  codSep: 10,
  codTextoPx: 18,
  codTextoSep: 4,
}

export interface TextoCelda {
  texto: string
  px: number
  peso: "bold" | "normal"
  /** x del borde izquierdo e y del centro vertical, en el sistema 600x400 de la etiqueta. */
  x: number
  y: number
}

/** Caja del QR en el sistema 600x400 de la etiqueta. */
export interface CajaQr {
  x: number
  y: number
  lado: number
}

/** Barras del código (x, ancho) en el sistema 600x400, más su caja. */
export interface CajaCodigo {
  x: number
  y: number
  alto: number
  modulo: number
  patron: string
}

/** Sólo los textos de `armarCeldaPrecio4` (sin QR ni código salvo que se pidan). */
export function textosCeldaPrecio4(
  celda: Pick<CeldaPrecio, "nombre" | "grande" | "rotulo" | "lista">,
  medir: (texto: string, px: number, peso: "bold" | "normal") => number,
  conQr = false,
  codigo: CodigoPrecio4 | null = null,
  m: MedidasPrecio = MEDIDAS_PRECIO4,
): TextoCelda[] {
  return armarCeldaPrecio4(celda, medir, conQr, codigo, m).textos
}

/** Ancho en puntos de un patrón Code128 con `modulo` puntos por módulo. */
function anchoPatron(patron: string, modulo: number): number {
  return [...patron].reduce((a, d) => a + Number(d), 0) * modulo
}

/**
 * Posiciones (puras) de una etiqueta de precio 4 por hoja en su sistema apaisado de 600x400:
 * nombre en un renglón a todo el ancho (achica y, si no entra, corta con …); debajo, el precio
 * grande lo más grande que entre, "con efectivo" chico y, en otro renglón, "$X con otros medios"
 * mediano. Con QR, el precio ocupa la columna izquierda y el QR (20 mm) va a la derecha, centrado
 * con el bloque del precio. El bloque entero va centrado vertical. `medir(texto, px, peso)`
 * devuelve el ancho (measureText).
 */
export function armarCeldaPrecio4(
  celda: Pick<CeldaPrecio, "nombre" | "grande" | "rotulo" | "lista">,
  medir: (texto: string, px: number, peso: "bold" | "normal") => number,
  conQr: boolean,
  codigo: CodigoPrecio4 | null = null,
  m: MedidasPrecio = MEDIDAS_PRECIO4,
): { textos: TextoCelda[]; qr: CajaQr | null; barras: CajaCodigo | null } {
  const { ancho, alto, util } = m
  const negrita = (t: string, px: number) => medir(t, px, "bold")
  // Columna del precio: todo el ancho útil o, con QR, lo que queda a su izquierda.
  const colAncho = conQr ? util - m.qrLado - m.qrSep : util
  const colX = (ancho - util) / 2
  const nombre = ajustarTexto(celda.nombre, util, m.nombrePx, m.nombreMinPx, negrita)
  const grandePx = pxQueEntra(celda.grande, colAncho, m.grandeMaxPx, m.grandeMinPx, negrita)
  const pie = celda.rotulo != null && celda.lista != null ? { rotulo: celda.rotulo, lista: celda.lista } : null
  const rotuloPx = pie ? pxQueEntra(pie.rotulo, colAncho, m.rotuloPx, 16, (t, px) => medir(t, px, "normal")) : 0
  const listaPx = pie ? pxQueEntra(pie.lista, colAncho, m.listaPx, 16, negrita) : 0
  // Alto de cada renglón (caja) para centrar el bloque.
  const altoNombre = Math.round(nombre.px * 1.2)
  const altoGrande = Math.round(grandePx * 0.9)
  const altoRotulo = Math.round(rotuloPx * 1.2)
  const altoLista = Math.round(listaPx * 1.2)
  const altoPrecio = altoGrande + (pie ? altoRotulo + m.sepPie + altoLista : 0)
  const altoAbajo = conQr ? Math.max(altoPrecio, m.qrLado) : altoPrecio
  // Con código, los separadores se achican para que entre la franja de abajo.
  const sepNombre = codigo ? m.sepNombreConCodigo : m.sepNombre
  const altoCodigo = codigo ? m.codSep + m.codAlto + m.codTextoSep + Math.round(m.codTextoPx * 1.2) : 0
  const total = altoNombre + sepNombre + altoAbajo + altoCodigo
  let y = Math.round((alto - total) / 2)
  const centrado = (texto: string, px: number, peso: "bold" | "normal", yCentro: number, x0: number, w: number): TextoCelda => ({
    texto,
    px,
    peso,
    x: Math.round(x0 + (w - medir(texto, px, peso)) / 2),
    y: yCentro,
  })
  const enCol = (texto: string, px: number, peso: "bold" | "normal", yCentro: number) => centrado(texto, px, peso, yCentro, colX, colAncho)
  const textos: TextoCelda[] = [centrado(nombre.texto, nombre.px, "bold", y + altoNombre / 2, 0, ancho)]
  y += altoNombre + sepNombre
  const yAbajo = y
  y += Math.round((altoAbajo - altoPrecio) / 2)
  textos.push(enCol(celda.grande, grandePx, "bold", y + altoGrande / 2))
  y += altoGrande
  if (pie) {
    // "con efectivo" pegado debajo del precio grande y el otro precio en su propio renglón:
    // en un mismo renglón se leía como si el medio destacado fuera más caro.
    textos.push(enCol(pie.rotulo, rotuloPx, "normal", y + altoRotulo / 2))
    y += altoRotulo + m.sepPie
    textos.push(enCol(pie.lista, listaPx, "bold", y + altoLista / 2))
  }
  const qr = conQr
    ? { x: colX + colAncho + m.qrSep, y: yAbajo + Math.round((altoAbajo - m.qrLado) / 2), lado: m.qrLado }
    : null
  let barras: CajaCodigo | null = null
  if (codigo) {
    const yCod = yAbajo + altoAbajo + m.codSep
    const w = anchoPatron(codigo.patron, codigo.modulo)
    barras = { x: Math.round((ancho - w) / 2), y: yCod, alto: m.codAlto, modulo: codigo.modulo, patron: codigo.patron }
    const yTexto = yCod + m.codAlto + m.codTextoSep + Math.round(m.codTextoPx * 1.2) / 2
    textos.push(centrado(codigo.texto, m.codTextoPx, "normal", yTexto, 0, ancho))
  }
  return { textos, qr, barras }
}

/** Módulo entero (px) para que el QR de `n` módulos ocupe a lo sumo `lado` px sin suavizado. */
export function moduloQr(n: number, lado: number): number {
  return Math.max(1, Math.floor(lado / n))
}

function lienzo(ancho: number, alto: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas")
  canvas.width = ancho
  canvas.height = alto
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("El navegador no permite dibujar la etiqueta.")
  ctx.fillStyle = "#fff"
  ctx.fillRect(0, 0, ancho, alto)
  ctx.imageSmoothingEnabled = false
  return { canvas, ctx }
}

function dibujarMatriz(ctx: CanvasRenderingContext2D, matriz: boolean[][], x: number, y: number, modulo: number) {
  ctx.fillStyle = "#000"
  matriz.forEach((fila, f) =>
    fila.forEach((negro, c) => {
      if (negro) ctx.fillRect(x + c * modulo, y + f * modulo, modulo, modulo)
    }),
  )
}

/** Hoja de 800x1200 con hasta 6 celdas de 400x400 (borde punteado, QR, nombre y web). */
export async function dibujarHojaQr6(hoja: HojaQr): Promise<ImageData> {
  const { ctx } = lienzo(QR6.anchoLienzo, QR6.altoLienzo)
  const matrices = await Promise.all(hoja.celdas.map((c) => (c ? matrizQr(c.url) : null)))
  hoja.celdas.forEach((celda, i) => {
    const matriz = matrices[i]
    if (!celda || !matriz) return
    const centro = celda.x + celda.ancho / 2

    ctx.save()
    ctx.strokeStyle = "#000"
    ctx.lineWidth = QR6.bordePx
    ctx.setLineDash([12, 8])
    ctx.strokeRect(celda.x + 1, celda.y + 1, celda.ancho - 2, celda.alto - 2)
    ctx.restore()

    const modulo = moduloQr(matriz.length, QR6.qr)
    const lado = modulo * matriz.length
    dibujarMatriz(ctx, matriz, Math.round(centro - lado / 2), celda.y + QR_ARRIBA + Math.floor((QR6.qr - lado) / 2), modulo)

    ctx.fillStyle = "#000"
    ctx.textAlign = "center"
    ctx.textBaseline = "alphabetic"
    const medir = (t: string, px: number) => {
      ctx.font = `bold ${px}px ${FUENTE}`
      return ctx.measureText(t).width
    }
    const nombre = ajustarTexto(celda.nombre, ANCHO_TEXTO, QR6.nombrePx, NOMBRE_MIN_PX, medir)
    ctx.font = `bold ${nombre.px}px ${FUENTE}`
    ctx.fillText(nombre.texto, centro, celda.y + NOMBRE_Y)

    ctx.font = `${QR6.webPx}px ${FUENTE}`
    ctx.fillText(celda.web, centro, celda.y + WEB_Y, ANCHO_TEXTO)
  })
  return ctx.getImageData(0, 0, QR6.anchoLienzo, QR6.altoLienzo)
}

/**
 * Hoja de 800x1200 con hasta 4 celdas de 400x600. Cada etiqueta se dibuja en su sistema apaisado
 * de 600x400 (`textosCeldaPrecio4`) y se gira 90° en sentido horario al pegarla en su celda; las
 * celdas vacías no se dibujan.
 */
export async function dibujarHojaPrecio4(hoja: HojaPrecio): Promise<ImageData> {
  const { ctx } = lienzo(PRECIO4.anchoLienzo, PRECIO4.altoLienzo)
  const matrices = await Promise.all(hoja.celdas.map((c) => (c?.url ? matrizQr(c.url) : null)))
  const medir = (t: string, px: number, peso: "bold" | "normal") => {
    ctx.font = `${peso} ${px}px ${FUENTE}`
    return ctx.measureText(t).width
  }
  hoja.celdas.forEach((celda, i) => {
    if (!celda) return
    const matriz = matrices[i]
    // Línea de corte fina, como el borde de la celda del QR 6 por hoja.
    ctx.save()
    ctx.strokeStyle = "#000"
    ctx.lineWidth = PRECIO4.bordePx
    ctx.setLineDash([12, 8])
    ctx.strokeRect(celda.x + 1, celda.y + 1, celda.ancho - 2, celda.alto - 2)
    ctx.restore()

    ctx.save()
    // Origen en la esquina superior derecha de la celda y giro horario: el (0,0) de la etiqueta
    // apaisada (600x400) queda arriba a la derecha y su ancho corre hacia abajo.
    ctx.translate(celda.x + celda.ancho, celda.y)
    ctx.rotate(Math.PI / 2)
    pintarEtiquetaPrecio(ctx, celda, matriz, medir, MEDIDAS_PRECIO4)
    ctx.restore()
  })
  return ctx.getImageData(0, 0, PRECIO4.anchoLienzo, PRECIO4.altoLienzo)
}

/** Dibuja una etiqueta de precio en el sistema actual del contexto (origen arriba a la izquierda). */
function pintarEtiquetaPrecio(
  ctx: CanvasRenderingContext2D,
  celda: Pick<CeldaPrecio, "nombre" | "grande" | "rotulo" | "lista" | "codigo">,
  matriz: boolean[][] | null,
  medir: (t: string, px: number, peso: "bold" | "normal") => number,
  m: MedidasPrecio,
) {
  const { textos, qr, barras } = armarCeldaPrecio4(celda, medir, matriz != null, celda.codigo, m)
  ctx.fillStyle = "#000"
  ctx.textAlign = "left"
  ctx.textBaseline = "middle"
  for (const t of textos) {
    ctx.font = `${t.peso} ${t.px}px ${FUENTE}`
    ctx.fillText(t.texto, t.x, t.y)
  }
  if (qr && matriz) {
    const modulo = moduloQr(matriz.length, qr.lado)
    const resto = Math.floor((qr.lado - modulo * matriz.length) / 2)
    dibujarMatriz(ctx, matriz, qr.x + resto, qr.y + resto, modulo)
  }
  if (barras) {
    ctx.fillStyle = "#000"
    let cx = barras.x
    ;[...barras.patron].forEach((d, k) => {
      const w = Number(d) * barras.modulo
      if (k % 2 === 0) ctx.fillRect(cx, barras.y, w, barras.alto)
      cx += w
    })
  }
}

/**
 * Etiqueta de precio 55x45 (440x360, una por fila del rollo precortado), sin girar y sin línea de
 * corte: el papel ya viene troquelado.
 */
export async function dibujarEtiquetaPrecio55(celda: CeldaPrecio55): Promise<ImageData> {
  const { ctx } = lienzo(PRECIO55.ancho, PRECIO55.alto)
  const matriz = celda.url ? await matrizQr(celda.url) : null
  const medir = (t: string, px: number, peso: "bold" | "normal") => {
    ctx.font = `${peso} ${px}px ${FUENTE}`
    return ctx.measureText(t).width
  }
  pintarEtiquetaPrecio(ctx, celda, matriz, medir, MEDIDAS_PRECIO55)
  return ctx.getImageData(0, 0, PRECIO55.ancho, PRECIO55.alto)
}

/** Ancho x alto (puntos) de las fuentes internas de la impresora, para la vista previa. */
const FUENTES_VISTA: Record<string, { ancho: number; alto: number }> = {
  "1": { ancho: 8, alto: 12 },
  "2": { ancho: 12, alto: 20 },
  "3": { ancho: 16, alto: 24 },
  "4": { ancho: 24, alto: 32 },
  "5": { ancho: 32, alto: 48 },
}

/**
 * Vista previa de una fila del rollo 29x20 (100x20 mm = 800x160 puntos) a partir de los BAR/TEXT
 * del trabajo real (código de barras o precio). Cada fuente interna tiene un ancho fijo por
 * carácter (la "2" es de 12x20 puntos): se dibuja carácter por carácter en monoespaciada, con su
 * tamaño y multiplicadores, para respetar las posiciones.
 */
export function dibujarFilaCodigos(fila: FilaTspl): ImageData {
  const ancho = 100 * PUNTOS_POR_MM
  const alto = 20 * PUNTOS_POR_MM
  const { ctx } = lienzo(ancho, alto)
  ctx.fillStyle = "#000"
  for (const b of fila.barras) ctx.fillRect(b.x, b.y, b.ancho, b.alto)
  ctx.textBaseline = "top"
  ctx.textAlign = "left"
  for (const t of fila.textos) {
    const f = FUENTES_VISTA[t.fuente] ?? FUENTES_VISTA["2"]
    const w = f.ancho * (t.mx || 1)
    ctx.save()
    // Alto de la fuente ~90 % de la celda; el multiplicador de alto se aplica escalando en y.
    ctx.translate(t.x, t.y + 1)
    ctx.scale(1, t.my || 1)
    ctx.font = `bold ${Math.round(f.alto * 0.9)}px "Courier New", monospace`
    ;[...t.texto].forEach((c, i) => ctx.fillText(c, i * w, 0, w))
    ctx.restore()
  }
  return ctx.getImageData(0, 0, ancho, alto)
}
