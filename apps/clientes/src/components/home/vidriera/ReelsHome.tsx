import { connection } from "next/server";
import { VacioEnEdicion } from "./VacioEnEdicion";
import type { ReelsContent } from "@/data/home-defaults";
import { productosVidriera } from "@/lib/vidriera/productos";
import { buscarPorSku, porSku, skusUnicos } from "@/lib/vidriera/vidriera";
import { ReelsVista, type ReelVista } from "./ReelsVista";

/**
 * «Lo viste en Instagram» (hueco por request): cada video con su producto ya resuelto (precio de la
 * zona, campaña). Un video cuyo producto no se puede vender se muestra igual, sin botón: el video
 * sigue sirviendo para conocer la tienda. Sin videos, la sección no se dibuja.
 */
export async function ReelsHome({ contenido }: { contenido: ReelsContent }) {
  await connection();
  const items = contenido.items.filter((i) => i.visibilidad !== "nunca" && i.video);
  if (items.length === 0) return <VacioEnEdicion motivo="Sin videos cargados: la sección no se muestra hasta subir el primero." />;
  const productos = porSku(await productosVidriera(skusUnicos(items.map((i) => i.sku))));
  const reels: ReelVista[] = items.map((i) => {
    const producto = buscarPorSku(productos, i.sku);
    const vendible = !!producto && producto.price > 0 && (producto.stock !== "out" || !!producto.ventaSinStock);
    return {
      video: i.video,
      ...(i.poster ? { poster: i.poster } : {}),
      ...(i.etiqueta ? { etiqueta: i.etiqueta } : {}),
      ...(i.visibilidad ? { visibilidad: i.visibilidad } : {}),
      producto: vendible ? producto : null,
    };
  });
  return <ReelsVista contenido={contenido} reels={reels} />;
}
