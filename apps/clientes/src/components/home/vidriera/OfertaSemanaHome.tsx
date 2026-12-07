import { connection } from "next/server";
import type { OfertaSemanaContent } from "@/data/home-defaults";
import { ahoraServidor, productosVidriera } from "@/lib/vidriera/productos";
import { buscarPorSku, porSku, skusUnicos, vigente } from "@/lib/vidriera/vidriera";
import { OfertaSemanaVista, type VarianteVista } from "./OfertaSemanaVista";

/**
 * «Oferta de la semana» (hueco por request): la vigencia se mira acá, fuera de la caché de la
 * home, y los productos salen de la caché del catálogo. Sin variantes que se puedan vender (oculto,
 * borrado, sin stock) o con la oferta vencida, no se dibuja nada: el botón de editar de la sección
 * queda igual para el admin.
 */
export async function OfertaSemanaHome({ contenido }: { contenido: OfertaSemanaContent }) {
  await connection();
  if (!vigente(contenido.hasta, ahoraServidor())) return null;
  const productos = porSku(await productosVidriera(skusUnicos(contenido.variantes.map((v) => v.sku))));
  const variantes: VarianteVista[] = contenido.variantes.flatMap((v) => {
    const producto = buscarPorSku(productos, v.sku);
    if (!producto || (producto.stock === "out" && !producto.ventaSinStock) || !(producto.price > 0)) return [];
    return [{ etiqueta: v.etiqueta, producto }];
  });
  if (variantes.length === 0) return null;
  return <OfertaSemanaVista contenido={contenido} variantes={variantes} />;
}
