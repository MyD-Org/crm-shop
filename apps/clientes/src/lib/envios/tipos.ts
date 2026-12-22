/**
 * Contrato de los transportistas (change `envios-multiproveedor`). Módulo puro: sólo tipos y el error común.
 *
 * El resto del Shop (cotizar, checkout, pedido, despacho, seguimiento) habla con esto y no nombra a ninguno.
 * Sumar uno = un adaptador que implemente `ProveedorEnvio` y su registro en `index.ts` (ver AGENTS.md).
 */

export type EntregaTransportista = "domicilio" | "sucursal";

/** El paquete único de un pedido: gramos y centímetros enteros. */
export interface Bulto {
  pesoG: number;
  altoCm: number;
  anchoCm: number;
  largoCm: number;
  /** Alguna línea usó los valores típicos de su categoría. */
  estimado: boolean;
}

/** Lo que acepta el transportista. */
export interface Limites {
  pesoMaxG: number;
  ladoMaxCm: number;
  sumaLadosMaxCm: number;
}

export interface Tarifa {
  /** Servicio del transportista ("CP" = Clásico en Correo Argentino). */
  servicio: string;
  entrega: EntregaTransportista;
  nombre: string;
  /** Precio final con IVA, sin el recargo del comercio. */
  precio: number;
  diasMin: number | null;
  diasMax: number | null;
  /** Hasta cuándo vale (ISO); null = no lo informa. */
  validoHasta: string | null;
}

/** Sucursal del transportista donde el comprador puede retirar. */
export interface SucursalTransportista {
  codigo: string;
  nombre: string;
  direccion: string;
  ciudad: string;
  /** 4 dígitos; null = no lo informa. */
  cp: string | null;
}

/** Un evento del seguimiento, tal como lo informa el transportista. */
export interface EventoEnvio {
  fecha: string;
  evento: string;
  lugar: string;
}

/** Datos con los que se carga un envío. Se guardan en `shop.envios.datos` para poder repetirlos idénticos. */
export interface DatosDespacho {
  servicio: string;
  entrega: EntregaTransportista;
  /** Código de la sucursal del transportista; null = a domicilio. */
  sucursal: string | null;
  destinatario: { nombre: string; telefono: string; email: string };
  direccion: {
    calle: string;
    altura: string;
    piso: string;
    depto: string;
    ciudad: string;
    /** `claveProvincia`. */
    provincia: string;
    cp: string;
  };
  bulto: { pesoG: number; altoCm: number; anchoCm: number; largoCm: number };
  valorDeclarado: number;
}

export interface EnvioACrear extends DatosDespacho {
  referencia: string;
  /** Número visible del pedido, para encontrarlo en la web del transportista. */
  numeroPedido: string;
}

/** Un transportista ligado a UNA cuenta (la de una sucursal del comercio). */
export interface ProveedorEnvio {
  configurado(): boolean;
  cotizar(p: { cpOrigen: string; cpDestino: string; bulto: Bulto }): Promise<Tarifa[]>;
  sucursales?(provinciaClave: string): Promise<SucursalTransportista[]>;
  crearEnvio?(e: EnvioACrear): Promise<{ tracking: string | null }>;
  seguimiento?(tracking: string): Promise<EventoEnvio[]>;
}

/**
 * Por qué falló una llamada. La diferencia importa al CARGAR un envío:
 * - `credenciales` y `rechazo`: el transportista contestó que no, no se creó nada y se puede corregir;
 * - `duplicado`: esa referencia ya había entrado (un reintento lo toma como cargado);
 * - `sin_respuesta`: no se sabe si entró (demora, red, 5xx o respuesta ilegible): nunca se repite solo.
 */
export type MotivoErrorEnvio = "credenciales" | "rechazo" | "duplicado" | "sin_respuesta";

export class ErrorTransportista extends Error {
  constructor(
    readonly motivo: MotivoErrorEnvio,
    /** Mensaje del transportista, recortado: lo ve el operador, nunca se loguea. */
    readonly detalle: string,
  ) {
    super(`${motivo}`);
    this.name = "ErrorTransportista";
  }
}
