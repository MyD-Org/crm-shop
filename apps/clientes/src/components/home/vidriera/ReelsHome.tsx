import { connection } from "next/server";
import { VacioEnEdicion } from "./VacioEnEdicion";
import type { ReelsContent } from "@/data/home-defaults";
import { productosVidriera } from "@/lib/vidriera/productos";
import { porSku, skusDeReel, skusUnicos, videosConProducto } from "@/lib/vidriera/vidriera";
import { ReelsVista, type ReelVista } from "./ReelsVista";

/**
 * Videos con producto (hueco por request): cada video con su producto ya resuelto (precio de la
 * zona, campaña). Un video sin producto a propósito se muestra solo, sin botón. Un video CON producto
 * que hoy no se puede vender (sin stock, oculto, borrado) no se muestra: la sección promete un «+»
 * que lo suma al carrito, y vuelve solo cuando el producto se puede vender. Sin videos, la sección
 * no se dibuja.
 */
export async function ReelsHome({ contenido }: { contenido: ReelsContent }) {
  await connection();
  const items = contenido.items.filter((i) => i.visibilidad !== "nunca" && i.video);
  if (items.length === 0) return <VacioEnEdicion motivo="Sin videos cargados: la sección no se muestra hasta subir el primero." />;
  const productos = porSku(await productosVidriera(skusUnicos(items.flatMap(skusDeReel))));
  const reels: ReelVista[] = videosConProducto(items, productos).map((i) => ({
    video: i.video,
    ...(i.poster ? { poster: i.poster } : {}),
    ...(i.etiqueta ? { etiqueta: i.etiqueta } : {}),
    ...(i.enlace ? { enlace: i.enlace } : {}),
    ...(i.visibilidad ? { visibilidad: i.visibilidad } : {}),
    productos: i.productos,
  }));
  if (reels.length === 0)
    return <VacioEnEdicion motivo="Ningún video tiene su producto a la venta (sin stock, oculto o borrado): la sección no se muestra." />;
  return <ReelsVista contenido={contenido} reels={reels} />;
}
