"use client";

import { useEffect, useState } from "react";
import type { Product } from "@/data/products";
import { ProductosCarrusel } from "@/components/ProductosCarrusel";
import { TarjetaProductoCarrusel } from "@/components/TarjetaProductoCarrusel";

/**
 * «Productos relacionados» al pie del carrito: similares de los últimos productos agregados
 * (`/api/carrito/relacionados`). Se pide recién con el carrito cargado; si tarda, falla o no hay
 * nada, la sección no aparece.
 */
export function RelacionadosCarrito({ ids }: { ids: string[] }) {
  // La clave cambia sólo si cambia qué hay en el carrito (no la cantidad): no se vuelve a pedir por un «+».
  const clave = ids.join(",");
  const [productos, setProductos] = useState<Product[]>([]);

  useEffect(() => {
    if (!clave) return;
    const ctrl = new AbortController();
    fetch(`/api/carrito/relacionados?ids=${encodeURIComponent(clave)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { productos?: Product[] } | null) => {
        // Al quitar un producto, lo que ya se mostraba queda hasta que llega la lista nueva.
        if (d?.productos) setProductos(d.productos);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [clave]);

  const enCarrito = new Set(ids);
  const visibles = productos.filter((p) => !enCarrito.has(p.id));
  if (visibles.length === 0) return null;

  return (
    <section aria-labelledby="relacionados-carrito-titulo" className="mt-12">
      <h2 id="relacionados-carrito-titulo" className="mb-5 font-display text-xl font-semibold text-text">
        Productos relacionados
      </h2>
      <ProductosCarrusel label="Productos relacionados">
        {visibles.map((p) => (
          <TarjetaProductoCarrusel key={p.id} producto={p} />
        ))}
      </ProductosCarrusel>
    </section>
  );
}
