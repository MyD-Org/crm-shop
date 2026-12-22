/**
 * Lectura SIN caché de sucursales y zonas del tenant, desde las tablas del CRM
 * (contrato en src/db/crm.ts). Es la que usan las decisiones que escriben un
 * pedido (dentro de la transacción): lo cacheado sirve para mostrar, no para
 * decidir. `sucursales-datos.ts` la envuelve con caché para el selector de zona.
 */
import { and, eq, getTableColumns, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  crmEnvioGratisReglaDestinos,
  crmEnvioGratisReglas,
  crmMetodosEnvio,
  crmMetodosEnvioEntradas,
  crmMetodosEnvioLocalidades,
  crmMetodosEnvioZonas,
  crmReglasVenta,
  crmSucursales,
  crmSucursalesCuenta,
  crmTiendas,
  crmZonas,
} from "@/db/crm";
import { shopTenantId } from "./tenant";
import { shopCuentaPrecios } from "./cuenta-alegra";
import {
  CONFIG_DESPACHO_DEFAULT,
  claveProvincia,
  recortarATienda,
  type AlcanceTienda,
  type ConfigDespacho,
  type ReglasVenta,
  type SucursalDato,
  type ZonaDato,
} from "./sucursales";
import { leerTransportistas } from "./envios/repo";
import { CONFIG_ENVIO_DEFAULT, type ConfigEnvio } from "./envio";
import { reglaLegada, type DestinoGratis, type ReglaGratis } from "./envio-gratis";
import type { EntradaZona, LocalidadAtendida, ZonaEnvio } from "./envio-zona";
import { feriadosDeConfig, horarioEntregaDeConfig, type MetodoEnvioTienda } from "./envio-zona-tienda";
import type { Geometria } from "./geo-poligono";
import {
  normalizarExcepciones,
  normalizarSchedule,
  type ExcepcionHorario,
  type HorarioSemanal,
} from "./horario-agrupado";

/** Sucursal tal como se muestra: lo de `SucursalDato` más lo que ve el visitante. */
export interface SucursalVista extends SucursalDato {
  nombre: string;
  ciudad: string;
  provincia: string;
  direccion: string;
  /** Texto libre legado: sólo sirve de respaldo si no hay `schedule` (migración 0051). */
  horario: string;
  /** Horario semanal estructurado, ya normalizado (siete días; vacío = sin configurar). */
  schedule?: HorarioSemanal;
  /** Excepciones del horario, ya normalizadas. */
  excepciones?: ExcepcionHorario[];
  /** Para el popup "Ver local". */
  whatsapp?: string;
}

export interface DatosSucursales {
  sucursales: SucursalVista[];
  zonas: ZonaDato[];
}

/**
 * Slugs de las sucursales de una cuenta de Alegra (`cuenta` = slug de la cuenta, el de
 * `shopCuentaPrecios()`), por la vista `sucursales_cuenta_shop` (migración 0115 del CRM). Tira si la
 * vista no existe o falta el permiso: quien la cachea (`sucursalesPropiasCacheadas`) cae a "ninguna".
 */
export async function leerSucursalesDeCuenta(cuenta: string, db: Ejecutor = getDb()): Promise<string[]> {
  const filas = await db
    .select({ slug: crmSucursalesCuenta.slug })
    .from(crmSucursalesCuenta)
    .where(and(eq(crmSucursalesCuenta.tenantId, shopTenantId()), eq(crmSucursalesCuenta.cuenta, cuenta)));
  return filas.map((f) => f.slug).sort();
}

/** Lo mínimo que hace falta de una conexión o transacción de drizzle. */
type Ejecutor = Pick<ReturnType<typeof getDb>, "select">;

/**
 * ¿Es una transacción de drizzle? (`PgTransaction` tiene `rollback`; la conexión raíz, no). En una
 * transacción una consulta fallida la aborta entera: lo opcional se lee en un savepoint.
 */
function esTransaccion(
  db: Ejecutor,
): db is Ejecutor & { transaction<T>(fn: (sp: Ejecutor) => Promise<T>): Promise<T> } {
  const d = db as { rollback?: unknown; transaction?: unknown };
  return typeof d.rollback === "function" && typeof d.transaction === "function";
}

/**
 * Cuenta de la tienda de este despliegue para el recorte de sucursales (`shopCuentaPrecios()`), o null
 * si no se puede resolver (en Vercel sin `SHOP_CUENTA_ALEGRA`): sin cuenta no hay recorte, como antes.
 * Se llama SIEMPRE fuera de un `use cache` (la cuenta entra en la clave como argumento).
 */
export function cuentaDeLaTienda(): string | null {
  try {
    return shopCuentaPrecios();
  } catch (err) {
    console.error("[sucursales] no se pudo resolver la cuenta de la tienda; sin recorte:", err);
    return null;
  }
}

/**
 * Alcance de la tienda de `cuenta` (change `tiendas-separadas`, S1): el interruptor
 * `stock_solo_propio` (vista `tiendas_shop`, migración 0117 del CRM) y, sólo si está encendido, las
 * sucursales de esa cuenta (vista 0115). Sin fila = apagado. Tolerante: si la vista no existe o falta
 * el permiso devuelve null (sin recorte, como antes) y lo deja en el log; dentro de una transacción
 * la lectura va en un savepoint, así un error no aborta el pedido.
 */
export async function leerAlcanceTienda(cuenta: string, db: Ejecutor = getDb()): Promise<AlcanceTienda | null> {
  const leer = async (ej: Ejecutor): Promise<AlcanceTienda> => {
    const [fila] = await ej
      .select({ activo: crmTiendas.stockSoloPropio })
      .from(crmTiendas)
      .where(and(eq(crmTiendas.tenantId, shopTenantId()), eq(crmTiendas.cuenta, cuenta)))
      .limit(1);
    if (!fila?.activo) return { activo: false, propias: [] };
    return { activo: true, propias: await leerSucursalesDeCuenta(cuenta, ej) };
  };
  try {
    const alcance = esTransaccion(db) ? await db.transaction((sp) => leer(sp)) : await leer(db);
    if (alcance.activo && alcance.propias.length === 0) {
      // Configuración incompleta: el recorte no se aplica (no se deja la tienda sin stock).
      console.error("[sucursales] stock_solo_propio sin sucursales propias", cuenta);
    }
    return alcance;
  } catch (err) {
    console.error("[sucursales] alcance de tienda", cuenta, err);
    return null;
  }
}

/**
 * Sucursales y zonas del tenant, recortadas a la tienda (`recortarATienda`) si su interruptor
 * `stock_solo_propio` está encendido. `opts.cuenta`: la cuenta de la tienda (ausente = la de este
 * despliegue, `shopCuentaPrecios()`; null = sin recorte). Con el interruptor apagado, sin la vista o
 * sin cuenta devuelve exactamente lo de siempre.
 */
export async function leerSucursalesYZonas(
  db: Ejecutor = getDb(),
  opts: { cuenta?: string | null } = {},
): Promise<DatosSucursales> {
  const tenant = shopTenantId();
  const [sucursales, zonas] = await Promise.all([
    db
      .select({
        slug: crmSucursales.slug,
        nombre: crmSucursales.nombre,
        ciudad: crmSucursales.ciudad,
        provincia: crmSucursales.provincia,
        direccion: crmSucursales.direccion,
        horario: crmSucursales.horario,
        schedule: crmSucursales.schedule,
        scheduleExceptions: crmSucursales.scheduleExceptions,
        whatsapp: crmSucursales.whatsapp,
        aceptaRetiro: crmSucursales.aceptaRetiro,
        aceptaEnvio: crmSucursales.aceptaEnvio,
        envioCiudades: crmSucursales.envioCiudades,
        orden: crmSucursales.orden,
        activa: crmSucursales.activa,
        predeterminada: crmSucursales.predeterminada,
      })
      .from(crmSucursales)
      .where(eq(crmSucursales.tenantId, tenant)),
    db
      .select({
        id: crmZonas.id,
        provinciaClave: crmZonas.provinciaClave,
        sucursal: crmZonas.sucursal,
        facturaSucursal: crmZonas.facturaSucursal,
      })
      .from(crmZonas)
      .where(eq(crmZonas.tenantId, tenant)),
  ]);
  const datos: DatosSucursales = {
    sucursales: sucursales.map(({ schedule, scheduleExceptions, ...resto }) => ({
      ...resto,
      schedule: normalizarSchedule(schedule),
      excepciones: normalizarExcepciones(scheduleExceptions),
    })),
    zonas,
  };
  // Después de las dos lecturas (no en paralelo): en una transacción el alcance va en un savepoint y
  // no conviene que otra consulta quede encolada detrás de una que puede fallar.
  const cuenta = opts.cuenta === undefined ? cuentaDeLaTienda() : opts.cuenta;
  if (!cuenta) return datos;
  return recortarATienda(datos, await leerAlcanceTienda(cuenta, db));
}

/** Reglas de venta del tenant tal como las guarda el CRM (`public.reglas_venta`). */
export interface ReglasVentaTenant extends ReglasVenta {
  respaldoEnvio: boolean;
  retiroSinStock: "bloquear" | "ofrecer";
  /** Días que dura la reserva de un pedido sin cobro online; 0 = nunca vence. */
  reservaDias: number;
  avisoSinContactarHoras: number;
  contactoHorasHabiles: number;
  /**
   * Envío a domicilio y envío gratis. NO sale de `leerReglasVenta` (ver `leerConfigEnvio`, que se
   * lee aparte): lo completa `reglasVentaCacheadas` para mostrar. Ausente = `CONFIG_ENVIO_DEFAULT`.
   */
  envio?: ConfigEnvio;
}

/**
 * Lo que rige si el tenant no tiene fila en `reglas_venta` (tenant nuevo): los mismos defaults que
 * la migración 0045 del CRM (sí, ofrecer, 7, 7, 24, 24).
 */
export const REGLAS_VENTA_DEFAULT: ReglasVentaTenant = {
  respaldoEnvio: true,
  retiroSinStock: "ofrecer",
  trasladoDias: 7,
  reservaDias: 7,
  avisoSinContactarHoras: 24,
  contactoHorasHabiles: 24,
  envio: CONFIG_ENVIO_DEFAULT,
  despacho: CONFIG_DESPACHO_DEFAULT,
};

/**
 * Lectura SIN caché de las reglas de venta del tenant. Las decisiones que escriben un pedido
 * (dentro de la transacción de `crearPedido`) usan ésta; `reglasVentaCacheadas` sirve para mostrar.
 */
export async function leerReglasVenta(db: Ejecutor = getDb()): Promise<ReglasVentaTenant> {
  const [fila] = await db
    .select({
      respaldoEnvio: crmReglasVenta.respaldoEnvio,
      retiroSinStock: crmReglasVenta.retiroSinStock,
      trasladoDias: crmReglasVenta.trasladoDias,
      reservaDias: crmReglasVenta.reservaDias,
      avisoSinContactarHoras: crmReglasVenta.avisoSinContactarHoras,
      contactoHorasHabiles: crmReglasVenta.contactoHorasHabiles,
    })
    .from(crmReglasVenta)
    .where(eq(crmReglasVenta.tenantId, shopTenantId()))
    .limit(1);
  // La config de envío NO va en este select (migración del CRM que puede faltar, y una consulta
  // fallida abortaría la transacción de `crearPedido`): se lee aparte con `leerConfigEnvio`.
  return fila ?? REGLAS_VENTA_DEFAULT;
}

/** Lo que se lee de `reglas_venta` para armar la config de envío (sin armar nada todavía). */
export interface FilaEnvio {
  envioDomicilioActivo: boolean;
  envioGratisActivo: boolean;
  envioGratisAlcance: "pais" | "provincias" | null;
  envioGratisProvincias: string[];
  envioGratisMinimoModo: "sin_minimo" | "desde" | null;
  /** numeric(12,2): llega como string. */
  envioGratisMinimo: string | null;
}

/**
 * Fila del CRM -> `ConfigEnvio` con las columnas VIEJAS (`envio_gratis_*`): la regla única "legacy"
 * (`reglaLegada`), fallback mientras las tablas de reglas por zona no estén o estén vacías (D7).
 * Defensivo: sin reglas si el envío gratis está apagado o si las columnas quedaron incompletas (sin
 * alcance, sin modo, o modo `desde` sin monto válido). Nunca interpreta un NULL como "todo el país" ni
 * "sin mínimo".
 */
export function configEnvioDeFila(fila: FilaEnvio): ConfigEnvio {
  const sinGratis: ConfigEnvio = { domicilioActivo: fila.envioDomicilioActivo, gratisReglas: [] };
  if (!fila.envioGratisActivo) return sinGratis;
  const alcance = fila.envioGratisAlcance;
  const modo = fila.envioGratisMinimoModo;
  if (alcance !== "pais" && alcance !== "provincias") return sinGratis;
  let minimo: number | null = null;
  if (modo === "desde") {
    const n = fila.envioGratisMinimo === null ? NaN : Number(fila.envioGratisMinimo);
    if (!Number.isFinite(n) || n <= 0) return sinGratis;
    minimo = n;
  } else if (modo !== "sin_minimo") {
    return sinGratis;
  }
  return {
    domicilioActivo: fila.envioDomicilioActivo,
    gratisReglas: reglaLegada({ alcance, provincias: alcance === "provincias" ? fila.envioGratisProvincias : [], minimo }),
  };
}

const numeroONull = (v: string | null): number | null => {
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

type FilaReglaGratis = Pick<typeof crmEnvioGratisReglas.$inferSelect, "id" | "nombre" | "activo" | "orden" | "minimo">;
type FilaDestinoGratis = Omit<typeof crmEnvioGratisReglaDestinos.$inferSelect, "id" | "tenantId">;

const GEOREF_ID = /^\d{1,12}$/;

/** Una fila de destino -> `DestinoGratis`, o null si no cumple su forma (el CHECK del CRM la impide). */
function destinoGratisDeFila(d: FilaDestinoGratis): DestinoGratis | null {
  const base = { georefId: null, etiqueta: null, nombreNorm: null, abreviaturas: [] as string[] };
  if (d.tipo === "pais") return { tipo: "pais", provinciaClave: null, ...base };
  const provinciaClave = claveProvincia(d.provinciaClave);
  if (!provinciaClave) return null;
  if (d.tipo === "provincia") return { tipo: "provincia", provinciaClave, ...base };
  if (d.tipo !== "localidad" || !d.georefId || !GEOREF_ID.test(d.georefId) || !d.etiqueta || !d.nombreNorm) return null;
  const sur = numeroONull(d.bboxSur);
  const oeste = numeroONull(d.bboxOeste);
  const norte = numeroONull(d.bboxNorte);
  const este = numeroONull(d.bboxEste);
  return {
    tipo: "localidad",
    provinciaClave,
    georefId: d.georefId,
    etiqueta: d.etiqueta,
    nombreNorm: d.nombreNorm,
    abreviaturas: (d.abreviaturas ?? []).filter((a) => typeof a === "string" && a.length > 0),
    bbox: sur !== null && oeste !== null && norte !== null && este !== null ? { sur, oeste, norte, este } : null,
  };
}

/**
 * Filas del CRM -> reglas de envío gratis activas. Defensivo: una regla inactiva, con mínimo inválido o
 * sin ningún destino válido se descarta (datos incompletos = sin envío gratis, nunca de más).
 */
export function armarReglasGratis(reglas: FilaReglaGratis[], destinos: FilaDestinoGratis[]): ReglaGratis[] {
  const out: ReglaGratis[] = [];
  for (const r of reglas) {
    if (!r.activo) continue;
    let minimo: number | null = null;
    if (r.minimo !== null) {
      const n = Number(r.minimo);
      if (!Number.isFinite(n) || n <= 0) continue;
      minimo = n;
    }
    const ds = destinos
      .filter((d) => d.reglaId === r.id)
      .map(destinoGratisDeFila)
      .filter((d): d is DestinoGratis => d !== null);
    if (ds.length === 0) continue;
    out.push({ id: r.id, nombre: r.nombre, minimo, orden: r.orden, destinos: ds });
  }
  return out.sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));
}

/**
 * Reglas de envío gratis por zona del tenant (0120 del CRM), SIN caché. null = no se pudieron leer
 * (tabla o permiso ausentes, base caída): quien llama cae a las columnas viejas.
 */
async function leerReglasGratis(db?: Ejecutor): Promise<ReglaGratis[] | null> {
  try {
    const ejecutor = db ?? getDb();
    const reglas = await ejecutor
      .select({
        id: crmEnvioGratisReglas.id,
        nombre: crmEnvioGratisReglas.nombre,
        activo: crmEnvioGratisReglas.activo,
        orden: crmEnvioGratisReglas.orden,
        minimo: crmEnvioGratisReglas.minimo,
      })
      .from(crmEnvioGratisReglas)
      .where(and(eq(crmEnvioGratisReglas.tenantId, shopTenantId()), eq(crmEnvioGratisReglas.activo, true)));
    if (reglas.length === 0) return [];
    const destinos = await ejecutor
      .select({
        reglaId: crmEnvioGratisReglaDestinos.reglaId,
        tipo: crmEnvioGratisReglaDestinos.tipo,
        provinciaClave: crmEnvioGratisReglaDestinos.provinciaClave,
        georefId: crmEnvioGratisReglaDestinos.georefId,
        etiqueta: crmEnvioGratisReglaDestinos.etiqueta,
        nombreNorm: crmEnvioGratisReglaDestinos.nombreNorm,
        abreviaturas: crmEnvioGratisReglaDestinos.abreviaturas,
        bboxSur: crmEnvioGratisReglaDestinos.bboxSur,
        bboxOeste: crmEnvioGratisReglaDestinos.bboxOeste,
        bboxNorte: crmEnvioGratisReglaDestinos.bboxNorte,
        bboxEste: crmEnvioGratisReglaDestinos.bboxEste,
      })
      .from(crmEnvioGratisReglaDestinos)
      .where(
        inArray(
          crmEnvioGratisReglaDestinos.reglaId,
          reglas.map((r) => r.id),
        ),
      );
    return armarReglasGratis(reglas, destinos);
  } catch (err) {
    console.error("[sucursales-repo] no se pudieron leer las reglas de envío gratis:", err);
    return null;
  }
}

// Sin `proveedor` (0122 del CRM): nombrarla dejaría sin envío por zona a una base que todavía no la tiene.
const { proveedor: _proveedor, ...COLUMNAS_METODO } = getTableColumns(crmMetodosEnvio);
void _proveedor;
type FilaMetodo = Omit<typeof crmMetodosEnvio.$inferSelect, "proveedor">;
type FilaZona = typeof crmMetodosEnvioZonas.$inferSelect;
type FilaEntrada = typeof crmMetodosEnvioEntradas.$inferSelect;
type FilaLocalidad = typeof crmMetodosEnvioLocalidades.$inferSelect;

/** "09:00:00" (columna `time`) -> "09:00". */
const horaCorte = (t: string): string => t.slice(0, 5);

/**
 * Filas del CRM -> métodos de envío para el módulo puro. Defensivo: una zona con geometría que no es
 * una lista se toma sin dibujo (vive de sus entradas), nunca rompe el cálculo; los números que llegan
 * como string (`numeric`) se convierten. Los métodos de un tipo desconocido se descartan (el CHECK del
 * CRM hoy sólo admite `tarifa_zona`; un tipo futuro que este código no entiende no se inventa).
 */
export function armarMetodosEnvio(
  metodos: FilaMetodo[],
  zonas: FilaZona[],
  entradas: FilaEntrada[],
  localidades: FilaLocalidad[],
): MetodoEnvioTienda[] {
  return metodos
    .flatMap((m) => (m.tipo === "tarifa_zona" && m.provinciaClave ? [{ ...m, provinciaClave: m.provinciaClave }] : []))
    .map((m): MetodoEnvioTienda => {
      const zonasDelMetodo = zonas
        .filter((z) => z.metodoId === m.id)
        .map((z): ZonaEnvio => ({
          id: z.id,
          nombre: z.nombre,
          precio: Number(z.precio),
          orden: z.orden,
          activa: z.activa,
          geometria: (Array.isArray(z.geometria) ? z.geometria : []) as Geometria,
          entradas: entradas
            .filter((e) => e.zonaId === z.id)
            .map((e): EntradaZona => ({
              tipo: e.tipo === "cp" ? "cp" : "georef",
              valor: e.valor,
              etiqueta: e.etiqueta,
              nombreNorm: e.nombreNorm,
            })),
        }));
      const locs = localidades
        .filter((l) => l.metodoId === m.id)
        .map((l): LocalidadAtendida => {
          const sur = numeroONull(l.bboxSur);
          const oeste = numeroONull(l.bboxOeste);
          const norte = numeroONull(l.bboxNorte);
          const este = numeroONull(l.bboxEste);
          const lat = numeroONull(l.centroLat);
          const lon = numeroONull(l.centroLon);
          return {
            georefId: l.georefId,
            etiqueta: l.etiqueta,
            nombreNorm: l.nombreNorm,
            abreviaturas: l.abreviaturas,
            centro: lat !== null && lon !== null ? { lat, lon } : null,
            bbox: sur !== null && oeste !== null && norte !== null && este !== null ? { sur, oeste, norte, este } : null,
          };
        });
      return {
        id: m.id,
        slug: m.slug,
        nombre: m.nombre,
        tipo: "tarifa_zona",
        activo: m.activo,
        orden: m.orden,
        provinciaClave: m.provinciaClave,
        sucursalOrigen: m.sucursalOrigen,
        diasOperativos: m.diasOperativos,
        horaCorte: horaCorte(m.horaCorte),
        margenMin: m.margenMin,
        promesa: m.promesa,
        avisoFeriados: m.avisoFeriados,
        gratisAplica: m.gratisAplica,
        itemAlegraId: m.itemAlegraId,
        itemAlegraIva: Number(m.itemAlegraIva),
        zonas: zonasDelMetodo,
        localidades: locs,
        // `config.horarioEntrega` del CRM (change `envio-rapido`); sin horario no se agrega la clave.
        ...(horarioEntregaDeConfig(m.config) ? { horarioEntrega: horarioEntregaDeConfig(m.config) } : {}),
        // `config.feriados`: días sin entrega (el cálculo de la fecha los salta); sin feriados no se agrega la clave.
        ...(feriadosDeConfig(m.config).length > 0 ? { feriados: feriadosDeConfig(m.config) } : {}),
      };
    });
}

/**
 * Métodos de envío por zona del tenant (`public.metodos_envio*`, migración 0101 del CRM), SIN caché.
 * Cuatro SELECT (los métodos y, sólo si hay, sus zonas, entradas y localidades). Solo se llama con el
 * flag `envio-por-zona` prendido. Si la lectura falla (migración sin aplicar, base caída) devuelve `[]`:
 * el envío queda a coordinar, nunca un precio inventado.
 */
export async function leerMetodosEnvio(db?: Ejecutor): Promise<MetodoEnvioTienda[]> {
  try {
    const ejecutor = db ?? getDb();
    const metodos = await ejecutor.select(COLUMNAS_METODO).from(crmMetodosEnvio).where(eq(crmMetodosEnvio.tenantId, shopTenantId()));
    if (metodos.length === 0) return [];
    const ids = metodos.map((m) => m.id);
    const [zonas, entradas, localidades] = await Promise.all([
      ejecutor.select().from(crmMetodosEnvioZonas).where(inArray(crmMetodosEnvioZonas.metodoId, ids)),
      ejecutor.select().from(crmMetodosEnvioEntradas).where(inArray(crmMetodosEnvioEntradas.metodoId, ids)),
      ejecutor.select().from(crmMetodosEnvioLocalidades).where(inArray(crmMetodosEnvioLocalidades.metodoId, ids)),
    ]);
    return armarMetodosEnvio(metodos, zonas, entradas, localidades);
  } catch (err) {
    console.error("[sucursales-repo] no se pudieron leer los métodos de envío:", err);
    return [];
  }
}

/**
 * Lectura SIN caché de la configuración de envío del tenant (`reglas_venta.envio_*`). Es la que
 * usan cotizar y crear el pedido: la UI cacheada sólo muestra, el servidor decide.
 *
 * Va en su propia consulta, aparte de `leerReglasVenta` (mismo motivo que `mensaje_confirmacion`):
 * son columnas de una migración del CRM que puede no estar aplicada todavía en ese entorno, y
 * sumarlas al select rompería las reglas enteras. Si la lectura falla (columnas ausentes, base
 * caída) devuelve el default (domicilio activo, costo a coordinar, sin gratis): nunca promete
 * un envío gratis que no se pudo confirmar.
 */
export async function leerConfigEnvio(db?: Ejecutor, opts: { conMetodos?: boolean } = {}): Promise<ConfigEnvio> {
  const config = await leerConfigEnvioTienda(db);
  // `metodos` sólo viaja con el flag `envio-por-zona` prendido (lo decide quien llama: acá no se
  // evalúa el flag, porque esta función también corre dentro de scopes cacheados). Apagado = igual que
  // siempre, sin tocar las tablas nuevas.
  if (!opts.conMetodos) return config;
  const metodos = await leerMetodosEnvio(db);
  const transportistas = await leerTransportistas(db);
  return { ...config, metodos, ...(transportistas.length > 0 ? { transportistas } : {}) };
}

async function leerConfigEnvioTienda(db?: Ejecutor): Promise<ConfigEnvio> {
  try {
    const [fila] = await (db ?? getDb())
      .select({
        envioDomicilioActivo: crmReglasVenta.envioDomicilioActivo,
        envioGratisActivo: crmReglasVenta.envioGratisActivo,
        envioGratisAlcance: crmReglasVenta.envioGratisAlcance,
        envioGratisProvincias: crmReglasVenta.envioGratisProvincias,
        envioGratisMinimoModo: crmReglasVenta.envioGratisMinimoModo,
        envioGratisMinimo: crmReglasVenta.envioGratisMinimo,
      })
      .from(crmReglasVenta)
      .where(eq(crmReglasVenta.tenantId, shopTenantId()))
      .limit(1);
    const vieja = fila ? configEnvioDeFila(fila) : CONFIG_ENVIO_DEFAULT;
    // Reglas por zona (0120 del CRM) en su propio try: si faltan la tabla o el permiso, o no hay ninguna
    // regla activa con el envío gratis viejo encendido, rige la regla vieja (despliegue en cualquier orden).
    const nuevas = await leerReglasGratis(db);
    if (nuevas === null) return vieja;
    if (nuevas.length === 0 && fila?.envioGratisActivo) return vieja;
    return { domicilioActivo: vieja.domicilioActivo, gratisReglas: nuevas };
  } catch (err) {
    console.error("[sucursales-repo] no se pudo leer la configuración de envío:", err);
    return CONFIG_ENVIO_DEFAULT;
  }
}

/**
 * Plazo de despacho del tenant (`reglas_venta.despacho_*`, migración 0093 del CRM). Sólo para
 * MOSTRAR (ficha, carrito, checkout): ningún pedido depende de él.
 *
 * Consulta propia, como `leerConfigEnvio`: si la migración del CRM todavía no está aplicada (o la
 * base falla) devuelve el default, que es lo que el Shop mostraba antes. Un valor fuera de rango
 * (el CHECK del CRM lo impide) también cae al default.
 */
export async function leerConfigDespacho(db?: Ejecutor): Promise<ConfigDespacho> {
  try {
    const [fila] = await (db ?? getDb())
      .select({
        visible: crmReglasVenta.despachoVisible,
        diasHabiles: crmReglasVenta.despachoDiasHabiles,
      })
      .from(crmReglasVenta)
      .where(eq(crmReglasVenta.tenantId, shopTenantId()))
      .limit(1);
    if (!fila) return CONFIG_DESPACHO_DEFAULT;
    const dias = Number.isInteger(fila.diasHabiles) && fila.diasHabiles >= 1 ? fila.diasHabiles : CONFIG_DESPACHO_DEFAULT.diasHabiles;
    return { visible: fila.visible, diasHabiles: dias };
  } catch (err) {
    console.error("[sucursales-repo] no se pudo leer el plazo de despacho:", err);
    return CONFIG_DESPACHO_DEFAULT;
  }
}
