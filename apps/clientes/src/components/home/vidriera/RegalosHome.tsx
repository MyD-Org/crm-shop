import { connection } from "next/server";
import { VacioEnEdicion } from "./VacioEnEdicion";
import type { RegalosContent } from "@/data/home-defaults";
import { ahoraServidor, productosVidriera } from "@/lib/vidriera/productos";
import { buscarPorSku, porSku, repartirPorRangos, skusUnicos, textoConDias, vigente } from "@/lib/vidriera/vidriera";
import { RegalosVista } from "./RegalosVista";

/**
 * «Regalos por precio» (hueco por request): pasada la fecha de fin no se dibuja, y el «Faltan N días»
 * se calcula acá con la hora del request (la home vive cacheada un día). Los productos sin stock
 * no se ofrecen; los rangos que quedan vacíos tampoco.
 */
export async function RegalosHome({ contenido }: { contenido: RegalosContent }) {
  await connection();
  const ahora = ahoraServidor();
  if (!vigente(contenido.hasta, ahora)) return <VacioEnEdicion motivo="La fecha de fin ya pasó: la sección no se muestra." />;
  const skus = skusUnicos(contenido.skus);
  const mapa = porSku(await productosVidriera(skus));
  const productos = skus
    .map((s) => buscarPorSku(mapa, s))
    .filter((p): p is NonNullable<typeof p> => !!p && p.price > 0 && (p.stock !== "out" || !!p.ventaSinStock));
  // Un modelo agrupado puede venir por más de un código: una sola vez.
  const unicos = [...new Map(productos.map((p) => [p.id, p])).values()];
  const rangos = repartirPorRangos(unicos, contenido.cortes);
  if (rangos.length === 0) return <VacioEnEdicion motivo="Sin productos con stock para mostrar." />;
  return <RegalosVista contenido={{ ...contenido, eyebrow: textoConDias(contenido.eyebrow, contenido.fecha, ahora) }} rangos={rangos} />;
}
