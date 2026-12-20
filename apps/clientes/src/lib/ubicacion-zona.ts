import { cotizarMetodo, type MetodoEnvio } from "./envio-zona";
import type { ReglaGratis } from "./envio-gratis";
import type { Bbox } from "./geo-poligono";

/**
 * «Usar mi ubicación»: Georef (`/ubicacion`) no devuelve localidades, sólo el municipio («General Pueyrredón»
 * en vez de «Mar del Plata»), y con eso no se encuentra la tarifa ni la regla de envío gratis de la localidad.
 * Si el punto cae en el rectángulo de una localidad que atiende un método activo de esa provincia, o de una
 * localidad con regla de envío gratis activa (change `envio-gratis-por-zona`, sin flag), se usa esa localidad
 * (la más chica si hay varias). Puro; las coordenadas no se guardan.
 */
export function localidadConocidaEn(
  metodos: MetodoEnvio[] | undefined,
  reglasGratis: ReglaGratis[] | undefined,
  provinciaClave: string,
  lat: number,
  lon: number,
): { localidad: string; id: string } | null {
  let mejor: { localidad: string; id: string; area: number } | null = null;
  const considerar = (georefId: string, etiqueta: string | null | undefined, b: Bbox | null | undefined) => {
    if (!b || lat < b.sur || lat > b.norte || lon < b.oeste || lon > b.este) return;
    const nombre = (etiqueta ?? "").split(" — ")[0]?.trim();
    if (!nombre) return;
    const area = (b.norte - b.sur) * (b.este - b.oeste);
    if (!mejor || area < mejor.area) mejor = { localidad: nombre, id: georefId, area };
  };
  for (const m of metodos ?? []) {
    if (!m.activo || m.provinciaClave !== provinciaClave) continue;
    for (const l of m.localidades ?? []) considerar(l.georefId, l.etiqueta, l.bbox);
  }
  for (const r of reglasGratis ?? []) {
    if (r.activo === false) continue;
    for (const d of r.destinos) {
      if (d.tipo !== "localidad" || d.provinciaClave !== provinciaClave || !d.georefId) continue;
      considerar(d.georefId, d.etiqueta, d.bbox);
    }
  }
  const m = mejor as { localidad: string; id: string; area: number } | null;
  return m && { localidad: m.localidad, id: m.id };
}

/** Nombre de la zona que resuelve el punto con las mismas reglas que el pedido; null = ninguna. Puro. */
export function zonaDelPunto(
  metodos: MetodoEnvio[],
  provinciaClave: string,
  localidad: string,
  cp: string,
  lat: number,
  lon: number,
  precision: "altura" | "calle",
): string | null {
  const ordenados = [...metodos].filter((m) => m.activo).sort((a, b) => a.orden - b.orden);
  for (const m of ordenados) {
    const r = cotizarMetodo(
      m,
      { provinciaClave, localidad, cp: cp || null, punto: { lat, lon, precision } },
      { origen: null, subtotalSinIva: 0, gratisTienda: false, gratisCupon: false },
    );
    if (r) return r.zona;
  }
  return null;
}
