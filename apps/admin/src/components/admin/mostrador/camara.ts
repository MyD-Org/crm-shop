// Cámara y lector de códigos del Mostrador. Lee sólo lo que se ve dentro del visor.

import { recorteDelVisor } from "@/lib/mostrador/escaneo"

const CADA_MS = 120

type LeerCanvas = (canvas: HTMLCanvasElement) => Promise<string | null>

interface DetectorNativo {
  new (opciones: { formats: string[] }): { detect: (c: HTMLCanvasElement) => Promise<{ rawValue: string }[]> }
  getSupportedFormats: () => Promise<string[]>
}
const FORMATOS = ["qr_code", "code_128", "code_39", "ean_13", "ean_8", "upc_a"]

/** El lector del navegador (Chrome en Android) o, si no trae (iPhone), zxing, que se baja recién acá. */
async function crearLector(): Promise<LeerCanvas> {
  const Nativo = (globalThis as { BarcodeDetector?: DetectorNativo }).BarcodeDetector
  const admitidos: string[] = Nativo ? await Nativo.getSupportedFormats().catch(() => []) : []
  if (Nativo && FORMATOS.every((f) => admitidos.includes(f))) {
    const detector = new Nativo({ formats: FORMATOS })
    return async (canvas) => (await detector.detect(canvas))[0]?.rawValue || null
  }

  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import("@zxing/browser"),
    import("@zxing/library"),
  ])
  const lector = new BrowserMultiFormatReader(
    new Map<number, unknown>([
      [
        DecodeHintType.POSSIBLE_FORMATS,
        [BarcodeFormat.QR_CODE, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A],
      ],
      [DecodeHintType.TRY_HARDER, true],
    ]),
  )
  return async (canvas) => {
    try {
      return lector.decodeFromCanvas(canvas).getText() || null
    } catch {
      return null // En este cuadro no hay ningún código: es lo normal.
    }
  }
}

export interface Camara {
  /** El celular la cortó (se bloqueó la pantalla o se cambió de aplicación): hay que abrirla de nuevo. */
  cortada: () => boolean
  cerrar: () => void
}

/**
 * Abre la cámara trasera en `video` y avisa cada código que se apunta con `visor`. Avisa recién con
 * dos lecturas iguales seguidas: una mala lectura abriría otro producto. Lanza la DOMException del
 * navegador si no hay cámara o permiso.
 */
export async function abrirCamara(video: HTMLVideoElement, visor: HTMLElement, onLeido: (texto: string) => void, corte: AbortSignal): Promise<Camara> {
  const lectorListo = crearLector()
  lectorListo.catch(() => {}) // Se espera más abajo: si falla antes, no es un error suelto.
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  })
  let activa = true
  const cerrar = () => {
    activa = false
    stream.getTracks().forEach((t) => t.stop())
    video.srcObject = null
  }
  corte.addEventListener("abort", cerrar, { once: true })
  try {
    if (corte.aborted) throw new DOMException("Cerrada", "AbortError")
    video.srcObject = stream
    await video.play()
    const leer = await lectorListo
    const canvas = document.createElement("canvas")
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) throw new Error("Sin canvas")

    let anterior: string | null = null
    const ciclo = async () => {
      if (!activa) return
      const zona = recorteDelVisor(
        { width: video.videoWidth, height: video.videoHeight },
        video.getBoundingClientRect(),
        visor.getBoundingClientRect(),
      )
      if (zona) {
        canvas.width = zona.width
        canvas.height = zona.height
        ctx.drawImage(video, zona.x, zona.y, zona.width, zona.height, 0, 0, zona.width, zona.height)
        const texto = await leer(canvas).catch(() => null)
        if (texto && texto === anterior && activa) onLeido(texto)
        anterior = texto
      }
      if (activa) setTimeout(ciclo, CADA_MS)
    }
    void ciclo()
  } catch (e) {
    cerrar()
    throw e
  }
  return { cerrar, cortada: () => video.paused || stream.getVideoTracks().every((t) => t.readyState === "ended" || t.muted) }
}

const REVISE_PERMISO = "No se pudo usar la cámara. Habilite el permiso de cámara para este sitio en el navegador y toque «Reintentar»."

/** Qué decir según el nombre de la DOMException. */
export function motivoSinCamara(error: unknown): string {
  if (!navigator.mediaDevices?.getUserMedia) return "Este navegador no permite usar la cámara."
  switch (error instanceof DOMException ? error.name : "") {
    case "NotAllowedError":
    case "SecurityError":
      return REVISE_PERMISO
    case "NotFoundError":
    case "OverconstrainedError":
      return "No se encontró una cámara en este dispositivo."
    case "NotReadableError":
      return "Otra aplicación está usando la cámara. Ciérrela y toque «Reintentar»."
    default:
      return "No se pudo abrir la cámara. Inténtelo nuevamente."
  }
}
