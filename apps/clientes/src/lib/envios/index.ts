/**
 * Registro de transportistas. SOLO servidor. El id es el de `public.metodos_envio.proveedor` y el del catálogo del
 * CRM (`apps/admin/src/lib/transportistas.ts`): el mismo texto en los tres lugares.
 */
import { correoArgentino, LIMITES_CORREO } from "./correo-argentino";
import { credencialesCorreo } from "./credenciales";
import type { Limites, ProveedorEnvio } from "./tipos";

interface Registro {
  /** Nombre para mostrar (Mi cuenta, mails). */
  nombre: string;
  limites: Limites;
  /** Seguimiento público, para el comprador. */
  urlSeguimiento: string | null;
  crear(cuenta: string): ProveedorEnvio;
}

const PROVEEDORES: Readonly<Record<string, Registro>> = {
  "correo-argentino": {
    nombre: "Correo Argentino",
    limites: LIMITES_CORREO,
    urlSeguimiento: "https://www.correoargentino.com.ar/formularios/e-commerce",
    crear: (cuenta) => correoArgentino(credencialesCorreo(cuenta)),
  },
};

const registro = (id: string): Registro | null => (Object.hasOwn(PROVEEDORES, id) ? PROVEEDORES[id] : null);

export const idsProveedoresEnvio = (): string[] => Object.keys(PROVEEDORES);
export const nombreProveedorEnvio = (id: string): string => registro(id)?.nombre ?? id;
export const limitesProveedorEnvio = (id: string): Limites | null => registro(id)?.limites ?? null;
export const urlSeguimiento = (id: string): string | null => registro(id)?.urlSeguimiento ?? null;

/** El transportista ligado a la cuenta de una sucursal; null = este Shop no lo conoce. */
export const proveedorEnvio = (id: string, cuenta: string): ProveedorEnvio | null => registro(id)?.crear(cuenta) ?? null;
