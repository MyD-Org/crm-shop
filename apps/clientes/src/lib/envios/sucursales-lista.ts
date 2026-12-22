/** Qué sucursales del transportista se muestran en el checkout. Puro. */
import { claveTexto } from "../texto-clave";
import type { SucursalTransportista } from "./tipos";

const MAX_VISIBLES = 6;

/**
 * Las más cercanas al código postal de entrega (por diferencia numérica: los códigos vecinos son zonas vecinas),
 * acotadas por el texto buscado. La elegida va siempre, aunque el filtro la deje afuera.
 */
export function sucursalesParaMostrar(
  lista: readonly SucursalTransportista[],
  a: { cp: string; filtro: string; elegida: string },
): SucursalTransportista[] {
  const cp = Number(a.cp.match(/\d{4}/)?.[0] ?? Number.NaN);
  const distancia = (s: SucursalTransportista) => (s.cp && Number.isFinite(cp) ? Math.abs(Number(s.cp) - cp) : 10_000);
  const palabras = a.filtro.split(/\s+/).map(claveTexto).filter(Boolean);
  const coincide = (s: SucursalTransportista) => {
    const texto = claveTexto(`${s.nombre} ${s.ciudad} ${s.direccion}`);
    return palabras.every((p) => texto.includes(p));
  };
  const visibles = lista
    .filter(coincide)
    .sort((x, y) => distancia(x) - distancia(y) || x.nombre.localeCompare(y.nombre, "es"))
    .slice(0, MAX_VISIBLES);
  const elegida = lista.find((s) => s.codigo === a.elegida);
  return elegida && !visibles.includes(elegida) ? [elegida, ...visibles] : visibles;
}
