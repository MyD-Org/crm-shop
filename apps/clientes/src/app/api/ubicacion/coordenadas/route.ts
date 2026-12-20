import { NextResponse } from "next/server";
import { GeorefError, coordenadasValidas, ubicacionPorCoordenadas } from "@/lib/georef";
import { permitirAsync } from "@/lib/rate-limit";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";
import { TEXTOS_UBICACION, textosUbicacion, armarEleccion, armarUbicacion } from "@/lib/ubicacion";
import { envioPorZonaHabilitado } from "@/lib/envio-zona-flag";
import { leerConfigEnvio } from "@/lib/sucursales-repo";
import { localidadConocidaEn, zonaDelPunto } from "@/lib/ubicacion-zona";
import { hayReglasPorLocalidad } from "@/lib/envio-gratis";
import { demasiadasConsultas, errorUbicacion, ipDe, respuestaConEleccion } from "@/lib/ubicacion-api";
import { calleDelPunto } from "@/lib/reverse-geocode";
import { firmarGeo, geoFirmaConfigurada } from "@/lib/geo-token";
import type { MetodoEnvio } from "@/lib/envio-zona";
import { nombreProvincia } from "@/lib/envio";

/**
 * Geolocalización con permiso del navegador: recibe {lat, lon}, consulta Georef (/ubicacion) desde
 * el servidor y guarda la cookie `shop_ubicacion`. Las coordenadas se usan en memoria y no se
 * guardan ni se loguean; la respuesta no las repite. Sin sesión (la usa cualquier visitante).
 *
 * Si el punto cae en una localidad con regla de envío gratis (o atendida por un método, con el flag), la
 * cookie lleva esa localidad en vez del municipio de Georef.
 *
 * Con el flag `envio-por-zona` (y `GEOCODE_FIRMA_SECRET`) además se hace reverse geocoding con Nominatim: si
 * el punto tiene calle, la cookie suma la calle mostrable, el CP, el nombre de la zona y un `geoToken` firmado
 * con la calle y las coordenadas (que viajan SÓLO dentro del token). Si Nominatim falla o no hay calle, queda
 * la localidad de siempre.
 */
const MAX_POR_MINUTO = 10;
/** Techo global de reverse por minuto (todos los visitantes): la política de Nominatim pide ≤ 1 por segundo. */
const REVERSE_POR_MINUTO_GLOBAL = 30;

/** Los mensajes de error con el trato de la marca. */
async function textos() {
  return textosUbicacion(textosDe((await getMarca()).registro));
}

export async function POST(req: Request) {
  if (!await permitirAsync(`ubicacion-coord:${ipDe(req)}`, MAX_POR_MINUTO, 60_000)) return demasiadasConsultas(await textos());

  const body: unknown = await req.json().catch(() => null);
  const { lat, lon } = (body && typeof body === "object" ? body : {}) as { lat?: unknown; lon?: unknown };
  if (!coordenadasValidas(lat, lon)) return errorUbicacion(TEXTOS_UBICACION.invalida, 400);

  try {
    let resuelta = await ubicacionPorCoordenadas(lat as number, lon as number);
    let metodos: MetodoEnvio[] = [];
    // Georef da el municipio, no la localidad; si el punto cae en una localidad atendida por un método (flag
    // `envio-por-zona`) o con regla de envío gratis por localidad (siempre, change `envio-gratis-por-zona`), se
    // usa ésa para que la ficha y el carrito encuentren la tarifa y la regla. Best-effort: si falla, queda la
    // de Georef.
    const porZona = Boolean(resuelta) && (await envioPorZonaHabilitado());
    if (resuelta) {
      try {
        const config = await leerConfigEnvio(undefined, { conMetodos: porZona });
        metodos = config.metodos ?? [];
        const reglasConLocalidad = hayReglasPorLocalidad(config.gratisReglas) ? config.gratisReglas : [];
        if (metodos.length > 0 || reglasConLocalidad.length > 0) {
          const conocida = localidadConocidaEn(metodos, reglasConLocalidad, resuelta.provincia, lat as number, lon as number);
          if (conocida) resuelta = { ...resuelta, ...conocida };
        }
      } catch (err) {
        console.error("[ubicacion] no se pudo leer la configuración de envío:", err instanceof Error ? err.message : "error");
      }
    }
    const ubicacion = resuelta && armarUbicacion(resuelta);
    if (!ubicacion) return errorUbicacion((await textos()).errorUbicacion, 404);

    // Calle exacta: sólo con el flag, con el secreto para firmar y dentro del techo global de Nominatim.
    let exacta: { calle: string; cp?: string; zona?: string; geoToken: string } | null = null;
    if (porZona && geoFirmaConfigurada() && (await permitirAsync("ubicacion-reverse:global", REVERSE_POR_MINUTO_GLOBAL, 60_000))) {
      const punto = await calleDelPunto(lat as number, lon as number);
      if (punto) {
        try {
          const geoToken = firmarGeo({
            lat: lat as number,
            lon: lon as number,
            calle: punto.calle,
            ciudad: ubicacion.localidad,
            provincia: punto.provincia || nombreProvincia(ubicacion.provincia),
            cp: punto.cp,
            precision: punto.precision,
          });
          const zona = zonaDelPunto(metodos, ubicacion.provincia, ubicacion.localidad, punto.cp, lat as number, lon as number, punto.precision);
          exacta = { calle: punto.calle, ...(punto.cp ? { cp: punto.cp } : {}), ...(zona ? { zona } : {}), geoToken };
        } catch {
          exacta = null;
        }
      }
    }

    const eleccion = armarEleccion({
      tipo: "envio",
      localidad: ubicacion.localidad,
      provincia: ubicacion.provincia,
      id: ubicacion.id,
      ...(exacta ?? {}),
    });
    if (!eleccion) return errorUbicacion((await textos()).errorUbicacion, 404);
    // El token va en la respuesta (como en las sugerencias de /api/geocode): al confirmar, el modal lo reenvía
    // y, con sesión, la calle detectada queda en «Mis direcciones». Las coordenadas siguen sólo dentro del token.
    return respuestaConEleccion(eleccion, exacta ? { geoToken: exacta.geoToken } : undefined);
  } catch (err) {
    // Georef caído o lento: sin ubicación, el visitante puede escribir su localidad. Sin coordenadas en el log.
    console.error("[ubicacion] Georef no respondió:", err instanceof GeorefError ? err.motivo : "error");
    return NextResponse.json({ error: (await textos()).errorUbicacion }, { status: 502 });
  }
}
