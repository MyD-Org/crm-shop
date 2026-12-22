/**
 * Reglas de entrega (change `envio-gratis-configurable`).
 *
 * Módulo PURO a propósito: no importa la DB ni Alegra, así el checkout (client
 * component) y la validación del servidor comparten exactamente las mismas
 * reglas. Duplicarlas en el cliente y en el servidor es cómo se termina
 * mostrando "envío gratis" y rechazando el pedido dos pantallas después.
 *
 * La configuración (envío a domicilio activo en `public.reglas_venta`, reglas de envío gratis por zona
 * en `public.envio_gratis_reglas*`, change `envio-gratis-por-zona`) vive en el CRM y llega INYECTADA
 * como `ConfigEnvio`: este módulo no sabe de dónde sale.
 */
import type { TransportistaTienda } from "./envios/repo";
import { PROVINCIAS_AR } from "./provincias";
import { claveProvincia } from "./sucursales";
import { fmtPesosEnteros } from "./format";
import { claveTexto } from "./texto-clave";
import {
  cotizarMetodo,
  estimarPorLocalidad,
  type ContextoCotizacion,
  type DestinoEnvio,
  type MetodoEnvio,
} from "./envio-zona";
import { conDatosDeTienda, type MetodoEnvioTienda, type ResultadoMetodoTienda } from "./envio-zona-tienda";
import {
  hayReglasPorLocalidad,
  nombreLocalidad,
  resolverReglaGratis,
  type DestinoParaGratis,
  type ReglaGratis,
  type ReglaGratisAplicada,
} from "./envio-gratis";

export type EntregaTipo = "retiro" | "envio";
export type PagoMetodo =
  | "transferencia"
  | "efectivo"
  | "cuenta_corriente"
  | "mercadopago"
  | "payway"
  | "nave"
  // Sin medio de pago: un asesor lo coordina después de confirmado el pedido.
  // Es el único método válido cuando ningún medio de `medios_pago_shop` aplica a la entrega.
  | "a_coordinar";

export const ENTREGA_LABEL: Record<EntregaTipo, string> = {
  retiro: "Retiro en local",
  envio: "Envío a domicilio",
};

/**
 * Etiqueta del envío que se coordina con un asesor (sin ciudad ni dirección).
 * SÓLO para pedidos viejos: desde `envio-gratis-configurable` el checkout ya no
 * ofrece "Envío a coordinar" aparte (se fusionó con el envío a domicilio, cuyo
 * costo se coordina cuando no es gratis), pero los pedidos creados antes lo
 * conservan y se siguen rotulando así.
 */
export const ENVIO_A_COORDINAR_LABEL = "Envío a coordinar";

/**
 * "Envío a coordinar" (pedido viejo) es un `envio` sin ciudad ni dirección: un
 * asesor acordó con el cliente el destino y el costo. Sólo para rotular pedidos
 * ya creados; los nuevos siempre llevan dirección.
 */
export function esEnvioACoordinar(
  tipo: string,
  ciudad: string | null | undefined,
  direccion: string | null | undefined,
): boolean {
  return tipo === "envio" && !ciudad?.trim() && !direccion?.trim();
}

/** Etiqueta de la entrega de un pedido ya creado, distinguiendo el envío a coordinar. */
export function etiquetaEntrega(
  tipo: string,
  ciudad?: string | null,
  direccion?: string | null,
): string {
  if (esEnvioACoordinar(tipo, ciudad, direccion)) return ENVIO_A_COORDINAR_LABEL;
  return ENTREGA_LABEL[tipo as EntregaTipo] ?? tipo;
}

export const PAGO_LABEL: Record<PagoMetodo, string> = {
  transferencia: "Transferencia bancaria",
  efectivo: "Efectivo en el local",
  cuenta_corriente: "Cuenta corriente",
  mercadopago: "Tarjeta o Mercado Pago",
  payway: "Tarjeta (Payway)",
  nave: "Tarjeta, QR o MODO (Nave)",
  a_coordinar: "A coordinar con un asesor",
};

/**
 * Configuración del envío tal como la guarda el CRM. `gratisReglas` vacío = envío gratis apagado o sin
 * configurar (nunca "vacío = todo").
 */
export interface ConfigEnvio {
  /** ¿Se ofrece el envío a domicilio? */
  domicilioActivo: boolean;
  /**
   * Reglas de envío gratis activas (change `envio-gratis-por-zona`): cada una con su mínimo y sus
   * destinos (país, provincias o localidades). Con las tablas nuevas ausentes o vacías, una regla única
   * "legacy" que equivale a las columnas viejas de `reglas_venta` (`reglaLegada`).
   */
  gratisReglas: ReglaGratis[];
  /**
   * Métodos de envío por zona del CRM (change `envio-por-zona-con-tarifa`). Ausente o vacío = no hay
   * (flag `envio-por-zona` apagado, tablas sin migrar o ninguno cargado): el envío a domicilio queda como
   * siempre, con costo a coordinar o gratis.
   */
  metodos?: MetodoEnvioTienda[];
  /**
   * Transportistas activos (change `envios-multiproveedor`), con el mismo flag. Sus tarifas se piden aparte
   * (`lib/envios/tarifas.ts`) y entran en `planEnvio`. Ausente o vacío = no hay.
   */
  transportistas?: TransportistaTienda[];
}

/**
 * Lo que rige sin fila en `reglas_venta` o si la lectura falla: envío a domicilio activo con
 * costo a coordinar y envío gratis apagado (igual que lo que deja la migración del CRM).
 */
export const CONFIG_ENVIO_DEFAULT: ConfigEnvio = { domicilioActivo: true, gratisReglas: [] };

/**
 * La config que puede viajar al navegador: sin los métodos por zona (traen los polígonos de las zonas), sin
 * los transportistas (traen la cuenta y el recargo del comercio) ni
 * el rectángulo de los destinos de las reglas de envío gratis. La geometría nunca sale del servidor: el
 * navegador matchea la localidad por georefId, nombre o abreviatura.
 */
export function configEnvioPublica(config: ConfigEnvio): ConfigEnvio {
  const { metodos: _metodos, transportistas: _transportistas, gratisReglas, ...resto } = config;
  void _metodos;
  void _transportistas;
  return {
    ...resto,
    gratisReglas: gratisReglas.map((r) => ({
      ...r,
      destinos: r.destinos.map((d) => {
        const { bbox: _bbox, ...sinGeometria } = d;
        void _bbox;
        return sinGeometria;
      }),
    })),
  };
}

export type MotivoEnvio =
  | "inactivo"
  | "gratis_apagado"
  | "sin_ubicacion"
  /** Hay provincia pero no localidad, y en esa provincia hay reglas por localidad: no se promete nada. */
  | "sin_localidad"
  | "fuera_de_alcance"
  | "bajo_minimo";

export interface EnvioEvaluado {
  /** ¿Se puede elegir envío a domicilio? */
  disponible: boolean;
  gratis: boolean;
  /** Disponible pero con costo a coordinar con el comercio. */
  aCoordinar: boolean;
  motivo: MotivoEnvio | null;
  /** Lo que falta para el envío gratis (sin impuestos); 0 si no aplica. */
  faltante: number;
  /**
   * Costo del envío que se SUMA al total (con IVA), sólo si un método por zona lo resolvió. Ausente =
   * no se cobra envío online (gratis o a coordinar fuera de línea): se lee como 0.
   */
  costo?: number;
  /** El método por zona que resolvió el envío (zona, tarifa, regla, horario, ítem de Alegra). */
  metodo?: ResultadoMetodoTienda;
  /**
   * El destino está en una localidad que atiende un método pero falta la ubicación exacta de la
   * dirección: el costo sale a coordinar y el pedido pide elegir una dirección de la lista (o elegir
   * explícitamente "envío a coordinar").
   */
  sinUbicar?: true;
  /**
   * La regla de envío gratis de la tienda que rige para el destino (cumplida o no). Ausente = ninguna
   * (apagado, sin ubicación, fuera de alcance). El pedido la congela si la regla dio el gratis.
   */
  regla?: ReglaGratisAplicada;
}

/** Lo que `evaluarEnvio` necesita, además de la regla de la tienda, para resolver un método por zona. */
export interface ExtraEnvio {
  /** Destino con las coordenadas YA verificadas por el servidor. Sin destino no se resuelve ningún método. */
  destino?: DestinoEnvio | null;
  /** Sucursal que despacha y si hay líneas a traer; ausente = no se conoce (la condición de origen se ignora). */
  origen?: ContextoCotizacion["origen"];
  /** Hay un cupón de envío gratis aplicable. */
  gratisCupon?: boolean;
  /**
   * ¿El `georefId` del destino es confiable? Sí en el navegador (la localidad se eligió de la lista); NO en
   * el servidor, donde llega del body: ahí deciden la ciudad persistida o firmada y el punto verificado.
   */
  confiarGeorefId?: boolean;
}

const normalizarDestinoLocalidad = (d: DestinoEnvio) => (d.localidad ? claveTexto(d.localidad) : "");

/**
 * ¿Algún método activo podría aplicar a este destino sólo por su localidad (sin la ubicación exacta)?
 * Es la condición de `direccion_sin_ubicar`: la localidad está entre las que atiende el método y alguna
 * zona la toca. Una localidad que ningún método atiende no pide ubicación: queda a coordinar.
 */
function podriaAplicarPorLocalidad(metodos: MetodoEnvio[], d: DestinoEnvio, origen: ExtraEnvio["origen"]): boolean {
  const nombre = normalizarDestinoLocalidad(d);
  return metodos.some((m) => {
    if (!m.activo || !d.provinciaClave || d.provinciaClave !== m.provinciaClave) return false;
    if (m.sucursalOrigen && origen && (origen.sucursal !== m.sucursalOrigen || origen.conTraslado)) return false;
    const loc = m.localidades?.find((l) => (d.georefId && l.georefId === d.georefId) || (nombre && l.nombreNorm === nombre));
    return loc ? estimarPorLocalidad(m, loc) !== null : false;
  });
}

/**
 * Evalúa el envío a domicilio. Gratis = domicilio activo Y gratis activo Y provincia en el
 * alcance Y subtotal (sin impuestos) >= mínimo. Activo pero no gratis: disponible con costo a
 * coordinar. Provincia desconocida: nunca gratis. `provincia` admite cualquier grafía (se
 * normaliza con `claveProvincia`).
 */
export function evaluarEnvio(
  subtotalSinIva: number,
  provincia: string | null | undefined,
  config: ConfigEnvio,
  extra?: ExtraEnvio,
): EnvioEvaluado {
  const destino = extra?.destino;
  const base = evaluarEnvioTienda(
    subtotalSinIva,
    {
      provinciaClave: provincia ?? destino?.provinciaClave ?? null,
      localidad: destino?.localidad,
      georefId: destino?.georefId,
      punto: destino?.punto,
    },
    config,
    extra?.confiarGeorefId,
  );
  const metodos = config.metodos;
  if (!destino || !metodos?.length || !base.disponible) return base;
  const ordenados = [...metodos].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));
  for (const m of ordenados) {
    const r = cotizarMetodo(m, destino, {
      origen: extra?.origen ?? null,
      subtotalSinIva,
      gratisTienda: base.gratis,
      gratisCupon: extra?.gratisCupon === true,
    });
    if (!r) continue;
    // Una regla de envío gratis por LOCALIDAD cumplida hace gratis cualquier método (también el que tiene
    // `gratisAplica` apagado, p. ej. «Envío rápido»): decisión del comercio para su ciudad. Se conserva la
    // tarifa (`precio`) para el "antes $X" y el snapshot. Provincia y país respetan `gratisAplica`.
    const res = base.gratis && base.regla?.alcance === "localidad" && !r.gratis ? { ...r, gratis: true, costo: 0 } : r;
    return {
      disponible: true,
      gratis: res.gratis,
      aCoordinar: false,
      motivo: null,
      faltante: 0,
      costo: res.costo,
      metodo: conDatosDeTienda(res, m),
      ...(base.regla ? { regla: base.regla } : {}),
    };
  }
  if (!destino.punto && podriaAplicarPorLocalidad(ordenados, destino, extra?.origen)) return { ...base, sinUbicar: true };
  return base;
}

/** Las reglas de envío gratis de la tienda solas (la que rige para el destino y su mínimo), sin métodos por zona. */
function evaluarEnvioTienda(
  subtotalSinIva: number,
  destino: DestinoParaGratis,
  config: ConfigEnvio,
  confiarGeorefId?: boolean,
): EnvioEvaluado {
  const aCoordinar = (motivo: MotivoEnvio, faltante = 0, regla?: ReglaGratisAplicada): EnvioEvaluado => ({
    disponible: true,
    gratis: false,
    aCoordinar: true,
    motivo,
    faltante,
    ...(regla ? { regla } : {}),
  });
  if (!config.domicilioActivo) {
    return { disponible: false, gratis: false, aCoordinar: false, motivo: "inactivo", faltante: 0 };
  }
  if (config.gratisReglas.length === 0) return aCoordinar("gratis_apagado");
  const r = resolverReglaGratis(config.gratisReglas, destino, { confiarGeorefId });
  if ("motivo" in r) return aCoordinar(r.motivo);
  const minimo = r.regla.minimo;
  if (minimo !== null && subtotalSinIva < minimo) {
    return aCoordinar("bajo_minimo", minimo - subtotalSinIva, r.aplicada);
  }
  return { disponible: true, gratis: true, aCoordinar: false, motivo: null, faltante: 0, regla: r.aplicada };
}

function listar(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

/** El nombre de una provincia a partir de su clave (o la clave si no se reconoce). */
export function nombreProvincia(clave: string): string {
  return PROVINCIAS_AR.find((p) => claveProvincia(p) === clave) ?? clave;
}

/** Lugares de una regla: sus localidades, sus provincias o "todo el país". */
function dondeDeRegla(r: ReglaGratis, hayOtras: boolean): { alcance: number; donde: string } {
  const locs = r.destinos.filter((d) => d.tipo === "localidad").map((d) => nombreLocalidad(d)).filter(Boolean);
  if (locs.length > 0) return { alcance: 0, donde: listar(locs) };
  const provs = r.destinos.filter((d) => d.tipo === "provincia" && d.provinciaClave).map((d) => nombreProvincia(d.provinciaClave!));
  if (provs.length > 0) return { alcance: 1, donde: listar(provs) };
  return { alcance: 2, donde: hayOtras ? "el resto del país" : "todo el país" };
}

/**
 * Texto de la regla de envío, generado desde la configuración (nada de listas fijas): lo usan
 * Envíos y pagos, Mi cuenta y la ficha. Localidades primero, luego provincias, luego el país.
 */
export function textoRegla(config: ConfigEnvio): string {
  if (!config.domicilioActivo) return "El envío a domicilio no está disponible por el momento.";
  const reglas = config.gratisReglas.filter((r) => r.activo !== false && r.destinos.length > 0);
  if (reglas.length === 0) return "El envío a domicilio tiene costo a coordinar.";
  const tramos = reglas
    .map((r) => ({ r, ...dondeDeRegla(r, reglas.length > 1) }))
    .sort((a, b) => a.alcance - b.alcance || a.r.orden - b.r.orden || a.r.nombre.localeCompare(b.r.nombre))
    .map(({ r, donde }, i) => {
      if (r.minimo === null) return `en ${donde}`;
      const desde = `desde ${fmtPesosEnteros(r.minimo)} sin impuestos`;
      return i === 0 ? `en ${donde}, en compras ${desde}` : `en ${donde}, ${desde}`;
    });
  return `El envío a domicilio es gratis ${tramos.join("; ")}; en los demás casos, el costo de envío es a coordinar con el comercio.`;
}

/** Destino del visitante para las funciones de la UI: provincia (clave o nombre) y, si se conoce, localidad. */
export interface DestinoVisitante {
  provinciaClave: string | null;
  localidad?: string | null;
  georefId?: string | null;
}

const comoDestino = (d: DestinoVisitante | string | null | undefined): DestinoVisitante =>
  typeof d === "string" || d === null || d === undefined ? { provinciaClave: d ?? null } : d;

/**
 * Barra "Le faltan $X para el envío gratis" del carrito, con el mínimo de la regla que rige para el
 * destino. null = no se muestra: envío inactivo, gratis apagado, sin mínimo, o el destino (desconocido,
 * fuera de alcance o sin localidad) no permite prometer nada. `alcanzado` = ya califica.
 */
export function progresoEnvioGratis(
  subtotalSinIva: number | null,
  destino: DestinoVisitante | string | null | undefined,
  config: ConfigEnvio,
): { faltante: number; pct: number; alcanzado: boolean } | null {
  if (subtotalSinIva === null) return null;
  const d = comoDestino(destino);
  const e = evaluarEnvio(subtotalSinIva, d.provinciaClave, config, {
    destino: { provinciaClave: d.provinciaClave, localidad: d.localidad ?? null, georefId: d.georefId ?? null },
  });
  const minimo = e.regla?.minimo ?? null;
  if (minimo === null) return null;
  if (!e.gratis && e.motivo !== "bajo_minimo") return null;
  return {
    faltante: e.faltante,
    pct: Math.min(100, Math.floor((subtotalSinIva / minimo) * 100)),
    alcanzado: e.gratis,
  };
}

/** Texto para pedir la localidad cuando en la provincia hay reglas por localidad. */
export const TEXTO_SIN_LOCALIDAD = "Indique su localidad para saber si el envío es gratis";
/** Ficha sin ubicación con varias reglas o con reglas por localidad. */
export const TEXTO_GRATIS_ALGUNAS_LOCALIDADES = "Envío gratis en algunas localidades · Indique su localidad";

/**
 * Texto de la fila "Envío a domicilio" de la ficha del producto. null = sin fila (envío inactivo).
 * `provincia` es la del visitante si se conoce (clave o nombre); `localidad` (y su `georefId`, elegido de
 * la lista) eligen la regla por localidad. Sin provincia, con una sola regla de país o provincias, se
 * muestra la regla general; con varias o con reglas por localidad, se invita a indicar la localidad.
 */
export function textoEnvioFicha(
  config: ConfigEnvio,
  provincia?: string | null,
  localidad?: string | null,
  georefId?: string | null,
): string | null {
  if (!config.domicilioActivo) return null;
  const reglas = config.gratisReglas.filter((r) => r.activo !== false && r.destinos.length > 0);
  const sinGratis = "Costo de envío a coordinar";
  if (reglas.length === 0) return sinGratis;
  const clave = claveProvincia(provincia);
  if (!clave) {
    const unica = reglas.length === 1 ? reglas[0] : null;
    if (!unica || hayReglasPorLocalidad(reglas)) return TEXTO_GRATIS_ALGUNAS_LOCALIDADES;
    const minimo = unica.minimo === null ? null : `${fmtPesosEnteros(unica.minimo)} sin impuestos`;
    const provs = unica.destinos.filter((d) => d.tipo === "provincia" && d.provinciaClave);
    if (provs.length > 0) {
      const donde = listar(provs.map((d) => nombreProvincia(d.provinciaClave!)));
      return `Gratis en ${donde}${minimo ? ` desde ${minimo}` : ""} · si no, costo de envío a coordinar`;
    }
    if (minimo) return `Gratis desde ${minimo} · si no, costo a coordinar`;
    return localidad ? `Gratis a ${localidad}` : "Envío gratis";
  }
  const r = resolverReglaGratis(reglas, { provinciaClave: clave, localidad, georefId });
  if ("motivo" in r) return r.motivo === "sin_localidad" ? TEXTO_SIN_LOCALIDAD : sinGratis;
  const minimo = r.regla.minimo === null ? null : `${fmtPesosEnteros(r.regla.minimo)} sin impuestos`;
  if (r.aplicada.alcance === "localidad") {
    return minimo ? `Gratis a ${r.aplicada.destino} desde ${minimo} · si no, costo a coordinar` : `Gratis a ${r.aplicada.destino}`;
  }
  if (minimo) return `Gratis desde ${minimo} · si no, costo a coordinar`;
  return localidad ? `Gratis a ${localidad}` : "Envío gratis";
}

/**
 * Mínimo (sin impuestos) de la regla de envío gratis POR LOCALIDAD que rige para el destino; null = la regla
 * que rige no es de localidad, no tiene mínimo, o no rige ninguna. Para el cartel «Gratis desde $ Y» del envío
 * por zona (ficha), que sólo se muestra con reglas por localidad.
 */
export function minimoGratisDeLocalidad(config: ConfigEnvio, destino: DestinoVisitante | null | undefined): number | null {
  if (!config.domicilioActivo || !destino) return null;
  const r = resolverReglaGratis(config.gratisReglas, {
    provinciaClave: destino.provinciaClave,
    localidad: destino.localidad,
    georefId: destino.georefId,
  });
  return "regla" in r && r.aplicada.alcance === "localidad" ? r.regla.minimo : null;
}
