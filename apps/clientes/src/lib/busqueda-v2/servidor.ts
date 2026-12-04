/**
 * La búsqueda v2 con las dependencias de verdad. SOLO servidor.
 *
 * - `planParaBuscar` (route handler `/buscar`): caché (memoria → base, sumando
 *   un uso) y, si no está, Entender con Jev (`JEV_API_KEY`, con el tope por IP
 *   y global de la fase 1). Guarda el plan salvo que Jev se necesitara y no
 *   respondiera (la próxima vez se reintenta).
 * - `planParaPagina` (`/catalogo?…&ia=1`): caché sin sumar uso y, si no está,
 *   Entender SIN Jev (determinista). Nunca llama a Jev ni escribe: una URL con
 *   `ia=1` inventado no puede gastar nada.
 *
 * Ninguna tira: sin árbol se entiende sin categorías; la caché y Jev degradan
 * solos; ante cualquier otro error, `null` (la búsqueda sigue clásica).
 */
import { getArbolCategorias } from "../catalog";
import { categoriasTotalesPublicas } from "../catalogo-publico";
import { atributosEstructuradosDisponibles } from "../catalogo-atributos-disponibles";
import { busquedaMedidasHabilitada } from "../busqueda-medidas-flag";
import { shopTenantId } from "../tenant";
import { createHash } from "node:crypto";
import { consultarJev } from "../busqueda-inteligente/jev";
import { dentroDelTope, jevConTope } from "../busqueda-inteligente/limite";
import { normalizarConsulta } from "../busqueda-inteligente/normalizar";
import type { NodoArbol } from "../busqueda-inteligente/tipos";
import { Lru, claveLru, guardarPlan, leerPlan, lru } from "./cache";
import { contador } from "./conteo";
import { entender, type ClienteJev } from "./entender/entender";
import { calcularMedidas, coberturaConContar } from "./entender/medidas-plan";
import { atenuarCategoriasChicas, planVigenteEnArbol, type PlanBusqueda } from "./plan";

/**
 * El plan es el MISMO para todos los visitantes: la decisión duro/blando cuenta sobre el catálogo
 * entero (con y sin stock, sin el contexto de sucursal), así no depende de quién busca y la caché
 * no necesita esas entradas en la clave. Lo único que cambia el conjunto contado es el flag global
 * `catalogo-solo-visibles`, que sí entra en la clave (`clavePlan`). Un filtro duro que con stock o
 * en una sucursal da 0 lo resuelve el "sin resultados" de la página (alternativas + asesor).
 */
export interface OpcionesPlan {
  soloVisibles: boolean;
  /**
   * Flag `variantes-selector`: el conteo que decide duro/blando cuenta un producto por modelo, como
   * la página. Entra en la clave del plan sólo si está prendido (apagado, la clave es la de siempre).
   */
  agrupar?: boolean;
  /**
   * Para correr la escritura de la caché DESPUÉS de responder (el route handler pasa `after` de
   * next/server): el 307 no espera un viaje más a la base. Sin él, se espera.
   */
  diferir?: (tarea: () => Promise<void>) => void;
}

export interface PlanObtenido {
  plan: PlanBusqueda;
  msJev: number | null;
}

/**
 * Versión de las reglas que deciden el plan (la categoría dura y los términos). Entra en la clave de
 * la caché: al cambiarlas se sube, y los planes viejos (que se guardan sin vencimiento en
 * `shop.busqueda_interpretaciones`) dejan de leerse en vez de seguir sirviendo una decisión que ya
 * no se toma. v2: la categoría dura no puede dejar afuera productos que se llaman como se pidió.
 * v3: sinónimos nuevos (tira, decorativa, ajustar, luz de mesa, celu).
 * v4: contexto de humedad (baño, ducha, lavadero), lugares exteriores nuevos y duro que deja 0 → blando.
 * v5: un lugar que es también un producto ("escalera chica") pesa como producto si no hay otra palabra de producto ni de luz.
 * v6: "luz" + lugar sin otra palabra de producto ("luz para el patio") propone la categoría de la luz (y la luminaria exterior).
 * v7: campana industrial (campana led/industrial/de galpón), luz de galpón, high bay y engrapadora; las frases
 *     se reconocen en plural y con otra preposición.
 * v8: una consulta de UNA palabra tampoco queda dura si hay productos que se llaman así (palabra entera) fuera
 *     de la categoría ("aspiradora" no queda en una subcategoría que tiene sólo algunas).
 * v9: "base de carga" busca también cargadores (y al revés), y "base" y "carga" sueltas dejan de buscar;
 *     "60x60", "600 x 600" y "595x595" solos se buscan como una medida.
 * v10: la clave deja de incluir el árbol de categorías (un plan guardado se valida contra el árbol de
 *     hoy, `planVigenteEnArbol`) y un femenino en "-dora" toma los sinónimos de su forma en "-dor".
 * v11: "doble rayo" ↔ "bidireccional" (y "doble" es contexto dentro de la frase) y "motosierra"/"sierra"
 *     → electrosierra. Sin subirla, los planes guardados antes seguían sin esos sinónimos. Desde acá, un
 *     test (`version-reglas.test.ts`) falla si el diccionario cambia y la versión no.
 * v12: "sierra", "motosierra" y "electrosierra" traen también la "sierra de poda" (electrosierra chica).
 */
export const VERSION_REGLAS_PLAN = 12;

/**
 * Clave del plan en la caché: el flag `catalogo-solo-visibles`, el flag `variantes-selector` (sólo
 * prendido) y la versión de las reglas (≤ 64 caracteres). El árbol de categorías NO entra: antes,
 * cualquier reorganización (crear, mover o renombrar una categoría) tiraba todos los planes y cada
 * búsqueda volvía a pasar por la IA. Ahora un plan guardado se usa sólo si cada categoría que nombra
 * sigue existiendo (`planVigenteEnArbol`); si no, se rehace.
 */
export function clavePlan(soloVisibles: boolean, agrupar = false): string {
  return createHash("sha256")
    .update(`plan:${soloVisibles ? 1 : 0}${agrupar ? ":g" : ""}:v${VERSION_REGLAS_PLAN}`)
    .digest("hex")
    .slice(0, 32);
}

/**
 * Lo que la IA eligió como categoría blanda y hoy casi no tiene productos deja de recuperar
 * (`atenuarCategoriasChicas`). El total por categoría es el de la caché compartida del panel (no
 * suma consultas). Si no se puede leer, el plan queda como estaba. La usa también el banco
 * (`__banco__/v2.ts`), así mide lo mismo que ve el cliente.
 */
export async function conCategoriasChicasAtenuadas(plan: PlanBusqueda, opciones: OpcionesPlan): Promise<PlanBusqueda> {
  if (!plan.blandos.categorias.length) return plan;
  try {
    const totales = await (opciones.agrupar
      ? categoriasTotalesPublicas(opciones.soloVisibles, undefined, true)
      : categoriasTotalesPublicas(opciones.soloVisibles));
    const porNombre = new Map(totales.map((t) => [t.label, t.count]));
    return atenuarCategoriasChicas(plan, (nombre) => porNombre.get(nombre));
  } catch (err) {
    console.error(`[busqueda-v2] no se pudieron leer los totales por categoría: ${err instanceof Error ? err.name : "desconocido"}`);
    return plan;
  }
}

async function arbolSeguro(): Promise<NodoArbol[]> {
  return getArbolCategorias().catch((err: unknown) => {
    console.error(`[busqueda-v2] no se pudo leer el árbol: ${err instanceof Error ? err.name : "desconocido"}`);
    return [];
  });
}

/** Cómo se obtiene el plan (ver `planParaBuscar` y `planParaPagina`). */
interface ModoObtener {
  jev: ClienteJev | null;
  sumarUso: boolean;
  guardar: boolean;
  /** Cupo para escribir en la base (la memoria no se topea). */
  puedeEscribir?: () => Promise<boolean>;
}

/**
 * Las medidas de la consulta (flag `busqueda-medidas`) se suman al plan YA resuelto, en un solo lugar
 * (`obtener`): lo que se guarda en la caché (memoria y base) sigue siendo el plan sin medidas.
 * Se leen del flag en cada request; un flag que no se puede evaluar cuenta como apagado.
 */
const MEDIDAS_LRU_MAXIMO = 500;
const MEDIDAS_LRU_TTL_MS = 60 * 60_000;

/** Lo que decidió `aplicarMedidas` (no el plan): los atributos duros y blandos con las medidas ya mergeadas. */
interface DecisionMedidas {
  duros: string[];
  blandos: { id: string; peso: number }[];
}

const gm = globalThis as unknown as { busquedaV2MedidasLru?: Lru<DecisionMedidas> };
/** En `globalThis`: el hot-reload de dev no la vacía en cada guardado (como la de planes). */
let medidasLru: Lru<DecisionMedidas> = (gm.busquedaV2MedidasLru ??= new Lru<DecisionMedidas>(MEDIDAS_LRU_MAXIMO, MEDIDAS_LRU_TTL_MS));

/** Solo tests. */
export function reiniciarMemoMedidas() {
  medidasLru = gm.busquedaV2MedidasLru = new Lru<DecisionMedidas>(MEDIDAS_LRU_MAXIMO, MEDIDAS_LRU_TTL_MS);
}

/** Huella corta de lo que el plan base decidió (intención, duros y blandos): dos planes distintos no comparten memo. */
const huellaPlan = (plan: PlanBusqueda) =>
  createHash("sha1").update(JSON.stringify([plan.intencion, plan.duros, plan.blandos])).digest("hex").slice(0, 16);

async function conMedidas(
  plan: PlanBusqueda,
  consultaCruda: string,
  c: { tenant: string; hash: string; soloVisibles: boolean; estructurados: boolean; agrupar?: boolean },
): Promise<PlanBusqueda> {
  const clave = [c.tenant, c.hash, consultaCruda.trim().toLowerCase(), c.estructurados ? 1 : 0, huellaPlan(plan)].join("\u0000");
  const decidido = medidasLru.get(clave);
  if (decidido) return { ...plan, duros: { ...plan.duros, atributos: decidido.duros }, blandos: { ...plan.blandos, atributos: decidido.blandos } };
  try {
    // El plan es el mismo para todos: la decisión cuenta sobre el catálogo entero (con y sin stock).
    const base = {
      soloVisibles: c.soloVisibles,
      ...(c.agrupar ? { agrupar: true } : {}),
      soloStock: false,
      estructurados: c.estructurados,
    };
    const contar = contador(base);
    const { plan: conMedidas } = await calcularMedidas(plan, consultaCruda, {
      activo: true,
      estructurados: c.estructurados,
      contar,
      contarPositivo: contador({ ...base, positivos: true }),
      cobertura: coberturaConContar(contar),
    });
    medidasLru.set(clave, { duros: conMedidas.duros.atributos, blandos: conMedidas.blandos.atributos });
    return conMedidas;
  } catch (err) {
    // Una falla de medidas nunca rompe la búsqueda: sale el plan sin ellas (y no se memoiza, se reintenta).
    console.error(`[busqueda-medidas] no se pudieron aplicar las medidas: ${err instanceof Error ? err.name : "desconocido"}`);
    return plan;
  }
}

async function obtener(q: string, opciones: OpcionesPlan, modo: ModoObtener): Promise<PlanObtenido | null> {
  const [arbol, estructurados, medidas] = await Promise.all([
    arbolSeguro(),
    atributosEstructuradosDisponibles(),
    busquedaMedidasHabilitada().catch(() => false),
  ]);
  const obtenido = await obtenerBase(q, opciones, modo, arbol, estructurados);
  if (!obtenido) return obtenido;
  const conMedida = medidas
    ? await conMedidas(obtenido.plan, q, { tenant: shopTenantId(), hash: clavePlan(opciones.soloVisibles, opciones.agrupar), soloVisibles: opciones.soloVisibles, agrupar: opciones.agrupar, estructurados })
    : obtenido.plan;
  const plan = await conCategoriasChicasAtenuadas(conMedida, opciones);
  return plan === obtenido.plan ? obtenido : { ...obtenido, plan };
}

async function obtenerBase(
  q: string,
  opciones: OpcionesPlan,
  modo: ModoObtener,
  arbol: NodoArbol[],
  estructurados: boolean,
): Promise<PlanObtenido | null> {
  const tenant = shopTenantId();
  const norm = normalizarConsulta(q);
  const hash = clavePlan(opciones.soloVisibles, opciones.agrupar);
  const clave = norm ? claveLru(tenant, hash, norm) : null;
  // Un plan guardado sirve si cada categoría que nombra sigue existiendo en el árbol de hoy.
  const nombres = new Set(arbol.map((n) => n.nombre));
  if (norm && clave) {
    const enMemoria = lru.get(clave);
    if (enMemoria && planVigenteEnArbol(enMemoria.plan, nombres)) return { plan: { ...enMemoria.plan, consulta: q.trim(), fuente: "cache" }, msJev: null };
    const enBase = await leerPlan(tenant, norm, hash, modo.sumarUso);
    if (enBase && planVigenteEnArbol(enBase, nombres)) {
      lru.set(clave, { plan: enBase });
      return { plan: { ...enBase, consulta: q.trim() }, msJev: null };
    }
  }
  const contar = contador({
    soloVisibles: opciones.soloVisibles,
    ...(opciones.agrupar ? { agrupar: true } : {}),
    soloStock: false,
    estructurados,
  });
  const entendido = await entender(q, { arbol, jev: modo.jev, contar });
  if (!entendido) return null;
  if (modo.guardar && norm && clave && !entendido.jevFallo && entendido.plan.intencion !== "codigo") {
    lru.set(clave, { plan: entendido.plan, msJev: entendido.msJev });
    // Sin Jev (sin key) nada topea el armado del plan: las escrituras en la base tienen su cupo.
    if (modo.puedeEscribir && !(await modo.puedeEscribir())) return { plan: entendido.plan, msJev: entendido.msJev };
    const guardar = () => guardarPlan(tenant, norm, hash, entendido.plan);
    if (opciones.diferir) opciones.diferir(guardar);
    else await guardar();
  }
  return { plan: entendido.plan, msJev: entendido.msJev };
}

export async function planParaBuscar(q: string, opciones: OpcionesPlan & { ip: string }): Promise<PlanObtenido | null> {
  try {
    const conJev = !!process.env.JEV_API_KEY?.trim();
    const jev: ClienteJev | null = conJev
      ? jevConTope((consulta, preguntas, timeoutMs) => consultarJev(consulta, preguntas, { timeoutMs }), opciones.ip)
      : null;
    return await obtener(q, opciones, {
      jev,
      sumarUso: true,
      guardar: true,
      puedeEscribir: () => dentroDelTope("busqueda-v2-plan", opciones.ip),
    });
  } catch (err) {
    console.error(`[busqueda-v2] no se pudo entender la búsqueda: ${err instanceof Error ? err.name : "desconocido"}`);
    return null;
  }
}

export async function planParaPagina(q: string, opciones: OpcionesPlan): Promise<PlanBusqueda | null> {
  try {
    return (await obtener(q, opciones, { jev: null, sumarUso: false, guardar: false }))?.plan ?? null;
  } catch (err) {
    console.error(`[busqueda-v2] no se pudo leer el plan: ${err instanceof Error ? err.name : "desconocido"}`);
    return null;
  }
}
