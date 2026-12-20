/**
 * Reglas de envío gratis por zona (change `envio-gratis-por-zona`). Módulo PURO: lo comparten el
 * navegador (ficha, carrito, checkout) y el servidor (cotizar, pedido), como `envio.ts`.
 *
 * Cada regla tiene su mínimo (sin impuestos; null = sin mínimo) y sus destinos: todo el país, provincias
 * o localidades. Un destino pertenece a UNA sola regla del tenant (UNIQUE parciales en el CRM, 0120), así
 * que "el más específico gana" no es ambiguo: localidad > provincia > país, aunque la compra no llegue al
 * mínimo de la más específica (nunca se cae a la regla menos específica).
 *
 * Matching de una localidad (siempre con la misma provincia):
 *  1. punto verificado dentro del rectángulo del destino (si hay varios, el de menor área);
 *  2. `georefId` igual, SÓLO si es confiable (lado cliente: la cookie elegida de la lista). Un georefId
 *     confiable distinto descarta ese destino aunque el nombre coincida (homónimos en la provincia);
 *  3. `normalizarCiudad(localidad)` igual al `nombreNorm` o a una abreviatura.
 * En el servidor el `georefId` del body NO es confiable (`confiarGeorefId: false`): decide la ciudad
 * persistida o firmada y el punto verificado.
 */
import type { Bbox } from "./geo-poligono";
import { PROVINCIAS_AR } from "./provincias";
import { claveProvincia } from "./sucursales";
import { claveTexto } from "./texto-clave";

export type AlcanceGratis = "pais" | "provincia" | "localidad";

export interface DestinoGratis {
  tipo: AlcanceGratis;
  /** `claveProvincia`; null sólo en `pais`. */
  provinciaClave: string | null;
  /** Sólo `localidad`. */
  georefId: string | null;
  /** "Mar del Plata — Buenos Aires"; null en país y provincia. */
  etiqueta: string | null;
  /** `claveTexto` del nombre de la localidad. */
  nombreNorm: string | null;
  /** `claveTexto` de cada abreviatura ("mdp"). */
  abreviaturas: string[];
  /** Rectángulo de la localidad. SÓLO servidor: `configEnvioPublica` lo saca. */
  bbox?: Bbox | null;
}

export interface ReglaGratis {
  id: string;
  nombre: string;
  /** Sin impuestos; null = sin mínimo. */
  minimo: number | null;
  orden: number;
  /** Ausente = activa (la lectura del Shop ya trae sólo las activas). */
  activo?: boolean;
  destinos: DestinoGratis[];
}

/** La regla que rige para un destino, resumida para textos, la evaluación y el snapshot del pedido. */
export interface ReglaGratisAplicada {
  id: string;
  nombre: string;
  alcance: AlcanceGratis;
  /** "Mar del Plata", "Córdoba" o "todo el país". */
  destino: string;
  minimo: number | null;
}

/** Lo que se congela en `shop.orders.envio_gratis_regla` (migración 0053) cuando la regla dio el gratis. */
export interface ReglaGratisSnapshot extends ReglaGratisAplicada {
  v: 1;
}

export interface DestinoParaGratis {
  provinciaClave: string | null;
  localidad?: string | null;
  georefId?: string | null;
  punto?: { lat: number; lon: number } | null;
}

export type ResultadoReglaGratis =
  | { regla: ReglaGratis; aplicada: ReglaGratisAplicada }
  | { motivo: "sin_ubicacion" | "sin_localidad" | "fuera_de_alcance" };

/** Sufijos de provincia que la gente agrega a la ciudad ("Mar del Plata Bs As"). Ya en `claveTexto`. */
const SUFIJOS_PROVINCIA = new Set<string>([
  ...PROVINCIAS_AR.map((p) => claveTexto(p)),
  "provinciadebuenosaires",
  "provinciabuenosaires",
  "bsas",
  "bsa",
  "ba",
  "pba",
  "pcia",
  "pciabsas",
  "pciadebsas",
  "pciadebuenosaires",
  "caba",
]);

/**
 * Clave de una ciudad para comparar con `nombreNorm` / abreviaturas: corta en la primera `,`, `(` o
 * ` - ` y saca las últimas palabras si son una provincia ("Mar del Plata (Bs As)", "Mar del Plata Bs As"
 * → "mardelplata"; "MDP" → "mdp"). Nunca deja vacío el nombre: "Córdoba" sola sigue siendo "cordoba".
 */
export function normalizarCiudad(texto: string | null | undefined): string {
  if (!texto) return "";
  const corte = texto.split(/,|\(| - | – | — /)[0] ?? "";
  const palabras = corte.trim().split(/\s+/).filter(Boolean);
  for (let k = 1; k < palabras.length; k++) {
    if (SUFIJOS_PROVINCIA.has(claveTexto(palabras.slice(k).join(" ")))) return claveTexto(palabras.slice(0, k).join(" "));
  }
  return claveTexto(corte);
}

/** Nombre de la localidad desde la etiqueta "Mar del Plata — Buenos Aires". */
export function nombreLocalidad(d: Pick<DestinoGratis, "etiqueta" | "nombreNorm">): string {
  const nombre = (d.etiqueta ?? "").split(" — ")[0]?.trim();
  return nombre || d.nombreNorm || "";
}

function nombreDeProvincia(clave: string): string {
  return PROVINCIAS_AR.find((p) => claveProvincia(p) === clave) ?? clave;
}

const activa = (r: ReglaGratis) => r.activo !== false;
const porOrden = (a: ReglaGratis, b: ReglaGratis) => a.orden - b.orden || a.nombre.localeCompare(b.nombre);

function aplicada(regla: ReglaGratis, alcance: AlcanceGratis, destino: string): ResultadoReglaGratis {
  return { regla, aplicada: { id: regla.id, nombre: regla.nombre, alcance, destino, minimo: regla.minimo } };
}

const dentro = (b: Bbox, p: { lat: number; lon: number }) =>
  p.lat >= b.sur && p.lat <= b.norte && p.lon >= b.oeste && p.lon <= b.este;
const area = (b: Bbox) => (b.norte - b.sur) * (b.este - b.oeste);

/** ¿Hay alguna localidad con regla activa en esa provincia? (para pedir la localidad en vez de prometer). */
export function hayLocalidadesEn(reglas: ReglaGratis[], provinciaClave: string | null | undefined): boolean {
  const clave = claveProvincia(provinciaClave);
  if (!clave) return false;
  return reglas.some((r) => activa(r) && r.destinos.some((d) => d.tipo === "localidad" && d.provinciaClave === clave));
}

/** ¿Alguna regla activa tiene destinos de localidad? (el destino completo importa). */
export function hayReglasPorLocalidad(reglas: ReglaGratis[]): boolean {
  return reglas.some((r) => activa(r) && r.destinos.some((d) => d.tipo === "localidad"));
}

/**
 * La regla de envío gratis que rige para el destino. Sin provincia sólo puede regir una regla de todo el
 * país, y únicamente si no hay reglas por provincia ni por localidad (no se promete lo que una regla más
 * específica podría negar).
 */
export function resolverReglaGratis(
  reglas: ReglaGratis[],
  destino: DestinoParaGratis,
  opts: { confiarGeorefId?: boolean } = {},
): ResultadoReglaGratis {
  const vigentes = reglas.filter(activa).sort(porOrden);
  const pais = vigentes.find((r) => r.destinos.some((d) => d.tipo === "pais"));
  const provincia = claveProvincia(destino.provinciaClave);
  if (!provincia) {
    const especificas = vigentes.some((r) => r.destinos.some((d) => d.tipo !== "pais"));
    return pais && !especificas ? aplicada(pais, "pais", "todo el país") : { motivo: "sin_ubicacion" };
  }

  // 1-3: localidad.
  const candidatas = vigentes.flatMap((regla) =>
    regla.destinos.filter((d) => d.tipo === "localidad" && d.provinciaClave === provincia).map((d) => ({ regla, d })),
  );
  const confiar = opts.confiarGeorefId !== false;
  const georef = confiar ? destino.georefId?.trim() || null : null;
  const punto = destino.punto ?? null;
  const nombre = normalizarCiudad(destino.localidad);

  let elegida: { regla: ReglaGratis; d: DestinoGratis } | undefined;
  if (punto) {
    let menor = Infinity;
    for (const c of candidatas) {
      if (!c.d.bbox || !dentro(c.d.bbox, punto)) continue;
      const a = area(c.d.bbox);
      if (a < menor) {
        menor = a;
        elegida = c;
      }
    }
  }
  if (!elegida && georef) elegida = candidatas.find((c) => c.d.georefId === georef);
  if (!elegida && nombre) {
    elegida = candidatas.find(
      (c) =>
        // Un georefId confiable distinto es otra localidad con el mismo nombre.
        !(georef && c.d.georefId && c.d.georefId !== georef) &&
        (c.d.nombreNorm === nombre || c.d.abreviaturas.includes(nombre)),
    );
  }
  if (elegida) return aplicada(elegida.regla, "localidad", nombreLocalidad(elegida.d));

  // 4: provincia.
  const deProvincia = vigentes.find((r) => r.destinos.some((d) => d.tipo === "provincia" && d.provinciaClave === provincia));
  if (deProvincia) return aplicada(deProvincia, "provincia", nombreDeProvincia(provincia));

  // 5: país.
  if (pais) return aplicada(pais, "pais", "todo el país");

  const sinLocalidad = !nombre && !georef;
  if (sinLocalidad && candidatas.length > 0) return { motivo: "sin_localidad" };
  return { motivo: "fuera_de_alcance" };
}

/** Lo que se congela en el pedido cuando la regla de la tienda dio el envío gratis. */
export function snapshotRegla(a: ReglaGratisAplicada): ReglaGratisSnapshot {
  return { v: 1, id: a.id, nombre: a.nombre, alcance: a.alcance, destino: a.destino, minimo: a.minimo };
}

/**
 * La regla única que equivale a las columnas viejas de `reglas_venta` (`envio_gratis_*`): fallback del
 * Shop mientras las tablas nuevas no existan o estén vacías (D7). Id "legacy".
 */
export function reglaLegada(g: { alcance: "pais" | "provincias"; provincias: string[]; minimo: number | null }): ReglaGratis[] {
  const destinos: DestinoGratis[] =
    g.alcance === "pais"
      ? [{ tipo: "pais", provinciaClave: null, georefId: null, etiqueta: null, nombreNorm: null, abreviaturas: [] }]
      : g.provincias.map((p) => ({
          tipo: "provincia" as const,
          provinciaClave: p,
          georefId: null,
          etiqueta: null,
          nombreNorm: null,
          abreviaturas: [],
        }));
  if (destinos.length === 0) return [];
  return [{ id: "legacy", nombre: "Envío gratis", minimo: g.minimo, orden: 0, destinos }];
}
