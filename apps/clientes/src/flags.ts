/**
 * Interruptores del Shop, fijos en el código.
 *
 * Antes vivían en Vercel Flags y cada request los consultaba: era el mayor gasto variable del
 * proyecto en Vercel (Flag Requests, dic 2026). Todos quedaron prendidos en producción en las dos
 * tiendas (Central Led y Luz Atlántica), así que se fijan acá y ya no se llama a Vercel Flags.
 * Cambiar uno pide un deploy.
 *
 * Se mantiene la forma de antes (cada flag es una función async; `mercadopagoFlag` además tiene
 * `run`) para que los módulos `src/lib/*-flag.ts` y el mock de los tests no cambien.
 *
 * Excepción: `tracking` (analítica y píxeles) sólo en producción, para que staging y los previews
 * no manden datos a PostHog, GA4 ni Meta (como estaba en Vercel Flags).
 */

const prendido = async (): Promise<boolean> => true;

export const cuotasCobroFlag = prendido;
export const envioPorZonaFlag = prendido;
export const catalogoSoloVisiblesFlag = prendido;
export const sucursalesFlag = prendido;
export const disponibilidadSucursalFlag = prendido;
export const chatIaFlag = prendido;
export const busquedaIaFlag = prendido;
export const variantesSelectorFlag = prendido;
export const busquedaMedidasFlag = prendido;
export const avisoReingresoFlag = prendido;
export const compraInvitadoFlag = prendido;

export const trackingFlag = async (): Promise<boolean> => process.env.VERCEL_ENV === "production";

/** Mercado Pago prendido para todos (lanzado). `run` se mantiene por la firma de antes. */
export const mercadopagoFlag = Object.assign(async (): Promise<boolean> => true, { run: prendido as (opciones?: unknown) => Promise<boolean> });
