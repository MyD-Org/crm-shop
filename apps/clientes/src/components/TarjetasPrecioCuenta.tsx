"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Card, ProductCardSkeleton, cn } from "@myd-org/ui";
import { useRegistro } from "@/components/MarcaProvider";

/**
 * Cards de un producto cuyo precio de la cuenta todavía no llegó o no existe (listas privadas, change
 * `listas-cuenta-corriente`). La `ProductCard` del DS exige un precio numérico y siempre lo dibuja:
 * para estos dos estados no se usa, así nunca aparece el precio público de otro ni un "$0".
 *
 * - Pendiente: el esqueleto del DS, de la misma silueta que la card (sin parpadeo de precio).
 * - Consulte: card compuesta con la `Card` del DS; sin precio y sin botón de agregar.
 * - Sin stock: la misma card para un producto fuera de la cuenta de precios de esta tienda (E5).
 */

type Layout = "grid" | "list";

export function TarjetaPrecioPendiente({ layout = "grid" }: { layout?: Layout }) {
  return <ProductCardSkeleton variant="soft" layout={layout} className="h-full" />;
}

interface PropsTarjetaSinPrecio {
  href: string;
  nombre: string;
  marca?: string;
  /** Imagen ya armada (p. ej. `next/image` con `fill`), dentro de un contenedor relativo. */
  imagen: ReactNode;
  layout?: Layout;
}

/** Card compuesta sin precio ni botón de agregar: la base de "Consulte" y de "Sin stock". */
function TarjetaSinPrecio({
  href,
  nombre,
  marca,
  imagen,
  layout = "grid",
  titulo,
  detalle,
}: PropsTarjetaSinPrecio & { titulo: string; detalle?: string }) {
  const lista = layout === "list";
  return (
    <Card className={cn("relative h-full overflow-hidden p-3", lista ? "flex items-center gap-4" : "flex flex-col gap-3")}>
      <div className={cn("relative shrink-0 overflow-hidden rounded-xl bg-elevated", lista ? "h-24 w-24" : "aspect-square w-full")}>
        {imagen}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {marca ? <span className="text-xs text-muted">{marca}</span> : null}
        <Link
          href={href}
          className="line-clamp-2 text-sm font-semibold text-text after:absolute after:inset-0 after:content-['']"
        >
          {nombre}
        </Link>
        <span className="font-display text-lg font-semibold text-text">{titulo}</span>
        {detalle ? <span className="text-xs text-muted">{detalle}</span> : null}
      </div>
    </Card>
  );
}

export function TarjetaConsulte(props: PropsTarjetaSinPrecio) {
  // Le habla al cliente: con el trato de la marca (CLAUDE.md, «Registro por marca»).
  const r = useRegistro();
  return (
    <TarjetaSinPrecio
      {...props}
      titulo={r("Consulte", "Consultá")}
      detalle={r("Este producto no tiene precio para su cuenta.", "Este producto no tiene precio para tu cuenta.")}
    />
  );
}

/**
 * Producto fuera de la cuenta de precios de esta tienda (`fueraDeCuenta`, change
 * `precios-desde-listas-alegra` E5): agotado y sin precio. Registro neutro.
 */
export function TarjetaSinStock(props: PropsTarjetaSinPrecio) {
  return <TarjetaSinPrecio {...props} titulo="Sin stock" detalle={TEXTO_FUERA_DE_CUENTA} />;
}

/** Leyenda de un producto fuera de cuenta (card y ficha), en registro neutro. */
export const TEXTO_FUERA_DE_CUENTA = "No disponible para la compra en línea por el momento.";
