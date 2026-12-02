import type { ResultadoEnvio } from "./api"

// Entrega de la bandeja de salida (`telegram_salida`). Puro respecto de la base: recibe los
// mensajes y las funciones para enviar y marcar. Así la usan igual el `after()` de los webhooks y
// el cron, y se prueba sin Postgres.

export interface MensajeSalida {
  id: string
  destinoId: string
  chatId: number
  token: string
  texto: string
  /** Intentos ya hechos en corridas anteriores. */
  intentos: number
}

export type EstadoFinal = "enviada" | "pendiente" | "fallida"

export interface DepsEntrega {
  enviar: (token: string, chatId: number, texto: string) => Promise<ResultadoEnvio>
  /** `intentos` = total acumulado después de esta corrida. */
  marcar: (id: string, r: ResultadoEnvio, estado: EstadoFinal, intentos: number) => Promise<void>
  desactivarDestino: (destinoId: string) => Promise<void>
  /** Suelta el lease de los mensajes que no se llegaron a intentar (deadline). */
  soltar?: (ids: string[]) => Promise<void>
  esperar?: (ms: number) => Promise<void>
}

const INTENTOS_POR_CORRIDA = 3
const ESPERA_MS = 1_000
/** Un retry_after más largo que esto no se espera en la corrida: queda para la próxima. */
const ESPERA_MAX_MS = 5_000

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export async function entregar(
  mensajes: MensajeSalida[],
  deps: DepsEntrega,
  opts: { deadline: number; maxIntentos: number },
): Promise<{ enviadas: number; fallidas: number; pendientes: number }> {
  const esperar = deps.esperar ?? dormir
  let enviadas = 0
  let fallidas = 0
  let pendientes = 0
  const sinIntentar: string[] = []

  for (const m of mensajes) {
    if (Date.now() >= opts.deadline) {
      pendientes++
      sinIntentar.push(m.id)
      continue
    }
    let ultimo: ResultadoEnvio = { ok: false, motivo: "otro" }
    let hechos = m.intentos
    for (let i = 0; i < INTENTOS_POR_CORRIDA && hechos < opts.maxIntentos; i++) {
      ultimo = await deps.enviar(m.token, m.chatId, m.texto)
      hechos++
      if (ultimo.ok || ultimo.motivo === "bloqueado") break
      const ms = ultimo.motivo === "rate_limit" ? (ultimo.reintentarEnS ?? 1) * 1000 : ESPERA_MS
      if (ms > ESPERA_MAX_MS || Date.now() + ms >= opts.deadline) break
      await esperar(ms)
    }

    if (ultimo.ok) {
      await deps.marcar(m.id, ultimo, "enviada", hechos)
      enviadas++
    } else if (ultimo.motivo === "bloqueado") {
      await deps.desactivarDestino(m.destinoId)
      await deps.marcar(m.id, ultimo, "fallida", hechos)
      fallidas++
    } else if (hechos >= opts.maxIntentos) {
      await deps.marcar(m.id, ultimo, "fallida", hechos)
      fallidas++
    } else {
      await deps.marcar(m.id, ultimo, "pendiente", hechos)
      pendientes++
    }
  }
  if (sinIntentar.length > 0 && deps.soltar) await deps.soltar(sinIntentar)
  return { enviadas, fallidas, pendientes }
}
