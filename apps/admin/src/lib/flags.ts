import { flag } from "@vercel/flags/next"

// ── Feature flags ──────────────────────────────────────────────────────────
// Proveedor actual: Vercel Flags
// Para cambiar de proveedor: reemplazar solo este archivo manteniendo la misma
// interfaz exportada (cada flag es una función async que devuelve boolean).

export const shopEnabled = flag<boolean>({
  key: "shop-enabled",
  defaultValue: false,
  description: "Activa el link a la tienda online en el header del portal",
  origin: "https://vercel.com/docs/workflow-collaboration/feature-flags",
  decide: () => process.env.SHOP_ENABLED === "true",
})

export const aiChatEnabled = flag<boolean>({
  key: "ai-chat-enabled",
  defaultValue: false,
  description: "Muestra la burbuja de chat con el agente de soporte post-venta",
  origin: "https://vercel.com/docs/workflow-collaboration/feature-flags",
  // Hasta conectar el adapter de Vercel: se controla por env (true en dev local)
  decide: () => process.env.AI_CHAT_ENABLED === "true",
})

// Panel de gasto del bot ("Uso del bot") en el admin. Apagado por default: la feature
// va a migrar al proyecto ia-dashboard; queda gateada en el CRM hasta entonces. Activar
// con BOT_USAGE_PANEL_ENABLED=true.
export const botUsagePanelEnabled = flag<boolean>({
  key: "bot-usage-panel-enabled",
  defaultValue: false,
  description: "Muestra el panel de gasto/uso del bot en el admin (migrará a ia-dashboard)",
  origin: "https://vercel.com/docs/workflow-collaboration/feature-flags",
  decide: () => process.env.BOT_USAGE_PANEL_ENABLED === "true",
})

// Correo y Compras: fijos en el código (antes en Vercel Flags, que se consultaba en cada request
// del admin, incluido el contador de 30 s). Cambiar uno pide un deploy. Mantienen la forma de antes
// (función async); nadie los llama directo: ver lib/correo-flag.ts y lib/compras-flag.ts.

/** Correo compartido en el admin (webhook de recepción, menú, páginas y rutas). Sólo en producción. */
export const correoFlag = async (): Promise<boolean> => process.env.VERCEL_ENV === "production"

/** Compras en tránsito: menú, páginas y APIs del módulo Compras del admin. */
export const comprasEnTransitoFlag = async (): Promise<boolean> => true

/**
 * Mostrador (consulta de productos en el local). En producción arranca apagado. Además pide una
 * configuración activa del tenant: nadie lo llama directo, ver lib/mostrador-flag.ts.
 */
export const mostradorFlag = async (): Promise<boolean> => process.env.VERCEL_ENV !== "production"

/** Compras: Recibir, Cerrar con faltante y Editar. */
export const comprasRecepcionFlag = async (): Promise<boolean> => true
