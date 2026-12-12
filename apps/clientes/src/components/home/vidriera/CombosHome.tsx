import { connection } from "next/server";
import { VacioEnEdicion } from "./VacioEnEdicion";
import type { CombosContent } from "@/data/home-defaults";
import { productosVidriera } from "@/lib/vidriera/productos";
import { porSku, resolverCombo, skusUnicos } from "@/lib/vidriera/vidriera";
import { CombosVista, type ComboVista } from "./CombosVista";

/**
 * «Combos listos» (hueco por request). Un combo sólo se ofrece entero: si falta un producto (oculto,
 * borrado) o uno no se puede vender, ese combo no se dibuja (no se vende un kit a medias). Sin
 * combos completos, la sección no se dibuja.
 */
export async function CombosHome({ contenido }: { contenido: CombosContent }) {
  await connection();
  const visibles = contenido.items.filter((c) => c.visibilidad !== "nunca");
  if (visibles.length === 0) return <VacioEnEdicion motivo="Sin combos cargados." />;
  const productos = porSku(await productosVidriera(skusUnicos(visibles.flatMap((c) => c.lineas.map((l) => l.sku)))));
  const combos: ComboVista[] = visibles.flatMap((c) => {
    const lineas = resolverCombo(c.lineas, productos);
    if (!lineas || lineas.some((l) => !(l.producto.price > 0))) return [];
    return [{ ...c, lineas }];
  });
  if (combos.length === 0)
    return <VacioEnEdicion motivo="Ningún combo completo: a cada uno le falta un producto o alguno está sin stock." />;
  return <CombosVista contenido={contenido} combos={combos} />;
}
