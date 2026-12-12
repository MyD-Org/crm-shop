"use client";

import type { Product } from "@/data/products";
import { useRegistro } from "@/components/MarcaProvider";
import { ChipProducto } from "@/components/home/vidriera/ChipProducto";
import { sugerenciaEnvioGratis } from "@/lib/vidriera/vidriera";

/**
 * Debajo de la barra «Te faltan $X para el envío gratis»: el producto de la tienda que cubre lo que
 * falta (el más barato que alcanza, con stock y que no esté en el carrito). Un toque y el envío
 * queda gratis. Si ninguno alcanza sin pasarse de largo, no se sugiere nada.
 */
export function SugerenciaEnvioGratis({
  faltanteSinIva,
  candidatos,
  enCarrito,
}: {
  faltanteSinIva: number;
  candidatos: readonly Product[];
  enCarrito: ReadonlySet<string>;
}) {
  const r = useRegistro();
  const producto = sugerenciaEnvioGratis(faltanteSinIva, candidatos, enCarrito);
  if (!producto) return null;
  return (
    <section aria-label={r("Súmelo y el envío es gratis", "Sumalo y el envío es gratis")} className="rounded-2xl border-[1.5px] border-dashed border-encendido/60 bg-encendido/10 p-1.5">
      <p className="px-2.5 pt-2 text-[11px] font-extrabold uppercase tracking-[0.1em] text-text">
        {r("Súmelo y el envío es gratis", "Sumalo y el envío es gratis")}
      </p>
      <ChipProducto producto={producto} />
    </section>
  );
}
