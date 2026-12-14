"use client";

import Image from "next/image";
import { ProductCard, ProductCardSkeleton, cn } from "@myd-org/ui";
import { AddToCartButton } from "@/components/AddToCartButton";
import { AccionOpciones } from "./AccionOpciones";
import { BotonFavorito } from "@/components/BotonFavorito";
import { BotonCompartir } from "@/components/BotonCompartir";
import { CuotasCard } from "@/components/CuotasCard";
import { PrecioMedioCard } from "@/components/PrecioMedio";
import { EtiquetaPrecioCliente } from "@/components/EtiquetaPrecioCliente";
import { esPrecioDeCliente } from "@/lib/precio-cliente";
import { fmtPesosEnteros } from "@/lib/format";
import { rotuloMedio } from "@/lib/precio-medio-texto";
import type { Product } from "@/data/products";
import { agotadoSinModalidad } from "@/lib/venta-sin-stock";
import type { VistaCatalogo } from "@/lib/catalogo-url";
import { etiquetaStock, maxCantidad, mostrarStockEnCard, stockParaCard } from "@/lib/catalogo-vista";
import { nombreConMarca } from "@/lib/formato-nombre";
import { vistaCardVariantes } from "@/lib/variantes-ficha";
import { formatMarca } from "@/lib/formato-rubro";
import type { OpcionCuotas } from "@/lib/cuotas-sin-interes";
import { badgeProducto } from "@/components/badge-producto";
import { badgeCampania, badgePorCantidad, badgePromo, useInfoPromo, propsCardCampania } from "@/components/promociones/PromoProvider";
import { TarjetaConsulte, TarjetaPrecioPendiente, TarjetaSinStock } from "@/components/TarjetasPrecioCuenta";
import { LightbulbIcon } from "./iconos";
import { linkNext } from "./link-next";
import { GrillaSkeleton } from "./CatalogoSkeleton";
import { POR_TANDA } from "@/lib/catalogo-infinito";

/** Siluetas mínimas mientras carga (una página con pocos resultados no queda en una sola fila). */
const MIN_SILUETAS = 4;

/**
 * Grilla o lista de productos. Cada card es UN enlace a la ficha (patrón
 * stretched link del DS): el botón de agregar queda fuera del `<a>`.
 *
 * Mientras el server arma la página siguiente (`cargando`), la grilla se
 * reemplaza por su silueta (`GrillaSkeleton`) con la misma cantidad de cards
 * (hasta una página: con el scroll infinito la grilla puede traer varias):
 * se lee como carga y la página no cambia de alto.
 *
 * `siluetasAlFinal`: cards de silueta DENTRO de la grilla, después de los
 * productos, mientras llega la tanda siguiente del scroll infinito (eso no es
 * una navegación: la grilla no se reemplaza).
 */
export function CatalogoProductos({
  productos,
  vista,
  cargando,
  cuotasPorProducto,
  alElegir,
  siluetasAlFinal = 0,
}: {
  productos: Product[];
  vista: VistaCatalogo;
  cargando: boolean;
  cuotasPorProducto: Map<string, OpcionCuotas>;
  /** Se llama con el índice (en la grilla) del producto cuyo enlace se tocó (telemetría de la búsqueda). */
  alElegir?: (indice: number) => void;
  siluetasAlFinal?: number;
}) {
  // La línea de cuotas se reserva sólo si algún producto de la página tiene
  // cuotas: así el precio no baila entre cards de una fila, y sin cuotas en
  // ninguno las cards no cargan una línea vacía.
  const reservarCuotas = productos.some((p) => cuotasPorProducto.has(p.id));
  // Igual con "$X con <Medio>": se reserva sólo si algún producto de la página lo muestra.
  const reservarMedio = productos.some((p) => p.precioMedio);
  // Badge de la promo de la home (vigencia en el cliente, sin mismatch: ver PromoProvider).
  const promoDe = useInfoPromo();
  // Grilla: card `market` (la foto manda, el "+" va sobre la foto y el precio con medio, p. ej.
  // transferencia, va primero). La lista sigue con `soft`.
  const market = vista !== "lista";
  if (cargando) {
    return (
      <div aria-busy>
        <GrillaSkeleton cantidad={Math.min(Math.max(productos.length, MIN_SILUETAS), POR_TANDA)} vista={vista} />
        <p className="sr-only" role="status">
          Cargando productos…
        </p>
      </div>
    );
  }
  return (
    <div
      // 2/3/4 columnas: 24 productos por página entran justo en las tres
      // grillas, sin filas huérfanas. En mobile el gap es chico (8 px): con
      // dos columnas de ~170 px, cada px de gap se lo come el ancho de la card.
      className={cn(
        vista === "lista"
          ? "flex flex-col gap-2 sm:gap-3"
          : "grid grid-cols-2 gap-2 sm:gap-4 md:grid-cols-3 md:gap-5 xl:grid-cols-4"
      )}
      // Delegado: la card del DS no expone su clic; se lee el enlace a la ficha que se tocó.
      onClickCapture={
        alElegir
          ? (e) => {
              const enlace = (e.target as HTMLElement).closest("a[href^='/producto/']");
              const id = enlace?.getAttribute("href")?.slice("/producto/".length).split(/[?#]/)[0];
              const indice = id ? productos.findIndex((p) => p.id === decodeURIComponent(id)) : -1;
              if (indice >= 0) alElegir(indice);
            }
          : undefined
      }
    >
      {productos.map((p) => {
        // Sólo para mostrar: `p.name` (buscar, ordenar, carrito) no se toca.
        const marca = p.brand ? formatMarca(p.brand) : undefined;
        const { nombre: nombreParaMostrar, esCodigo } = nombreConMarca(p.name, marca);
        const layout = vista === "lista" ? "list" : "grid";
        // Precio de su cuenta: marcador mientras llega, o "Consulte" sin precio en su lista.
        if (p.precioCuenta === "pendiente") return <TarjetaPrecioPendiente key={p.id} layout={layout} />;
        if (p.precioCuenta === "consulte" || p.fueraDeCuenta) {
          // Fuera de la cuenta de precios (E5): la misma card, «Sin stock».
          const Tarjeta = p.fueraDeCuenta ? TarjetaSinStock : TarjetaConsulte;
          return (
            <Tarjeta
              key={p.id}
              layout={layout}
              href={`/producto/${p.id}`}
              nombre={nombreParaMostrar}
              marca={marca}
              imagen={
                p.images?.[0] ? (
                  <Image
                    src={p.images[0].url}
                    alt={p.images[0].alt ?? nombreParaMostrar}
                    fill
                    sizes="(min-width: 1280px) 25vw, (min-width: 768px) 33vw, 50vw"
                    className="object-contain p-4"
                  />
                ) : (
                  <LightbulbIcon className="absolute inset-0 m-auto h-12 w-12 text-muted/40" />
                )
              }
            />
          );
        }
        // Modelo con variantes (flag `variantes-selector`): "Desde $X" si los precios difieren y la
        // cantidad de opciones. El botón «Agregar» abre el panel para elegir la opción.
        const vv = vistaCardVariantes(p);
        const medio = vv.esDesde ? undefined : p.precioMedio;
        // En `market` el precio con el medio (transferencia) pasa adelante y el general queda abajo.
        const medioPrimero = market && medio != null;
        return (
        <ProductCard
          key={p.id}
          variant={market ? "market" : "soft"}
          priceSize={medio && !market ? "sm" : "md"}
          priceTone={medioPrimero ? "accent" : "default"}
          priceCaption={medioPrimero ? rotuloMedio(medio) : undefined}
          layout={vista === "lista" ? "list" : "grid"}
          className="h-full"
          // Gancho de las páginas de marca (globals.css, `[data-fotos-con-aire]`).
          data-card-producto=""
          href={`/producto/${p.id}`}
          renderLink={linkNext}
          brand={marca}
          name={nombreParaMostrar}
          // Si el nombre ya es el código, la línea "Cód." lo repetiría.
          code={esCodigo ? undefined : p.sku}
          stock={stockParaCard(p)}
          stockLabel={etiquetaStock(p)}
          showStock={mostrarStockEnCard(p)}
          // Final con IVA si se conoce; si no, el de siempre.
          // Sin centavos en la card market: "$ 273.761", no "$ 273.760,99".
          price={medioPrimero ? Math.round(medio.precioFinal ?? medio.price) : market ? Math.round(vv.precio) : vv.precio}
          // En market las cuotas van al final de la card (DS 0.67.0): lo que acompaña al precio
          // (ahorro de su lista y "$ X con otros medios") queda arriba, junto a él.
          priceNote={
            market ? (
              <>
                {vv.nota}
                <EtiquetaPrecioCliente producto={p} />
                {medioPrimero && <span className="block text-xs">{fmtPesosEnteros(vv.precio)} con otros medios</span>}
              </>
            ) : (
              vv.nota
            )
          }
          oldPrice={vv.esDesde || p.oldPrice == null ? undefined : market ? Math.round(p.oldPrice) : p.oldPrice}
          badge={p.campania ? badgeCampania(p.campania) : p.porCantidad ? badgePorCantidad(p.porCantidad) : (badgePromo(promoDe(p.sku), p) ?? badgeProducto(p))}
          {...propsCardCampania(p.campania)}
          // El slot queda fuera del enlace estirado de la card: no navega.
          // Favorito arriba y compartir debajo, apilados en la esquina de la foto.
          cornerAction={
            <div className="flex flex-col gap-1.5">
              <BotonFavorito productId={p.id} />
              <BotonCompartir
                href={`/producto/${p.id}`}
                className="text-muted hover:text-text"
              />
            </div>
          }
          // Fotos del overlay del CRM servibles (host en SHOP_MEDIA_HOSTS);
          // si no hay ninguna, el placeholder. Con más de una, la card arma la
          // galería y monta de la 2.ª en adelante recién al acercarse.
          images={
            p.images?.length
              ? p.images.map((f, i) => (
                  <Image
                    key={f.url}
                    src={f.url}
                    alt={i === 0 ? (f.alt ?? nombreParaMostrar) : (f.alt ?? "")}
                    fill
                    sizes="(min-width: 1280px) 25vw, (min-width: 768px) 33vw, 50vw"
                    className={market ? "object-contain p-2" : "object-contain p-4"}
                  />
                ))
              : [<LightbulbIcon key="sin-foto" className="h-12 w-12 text-muted/40" />]
          }
          installments={
            market ? (
              reservarCuotas ? (
                <span className="block min-h-4.5">
                  <CuotasCard opcion={vv.esDesde ? null : (cuotasPorProducto.get(p.id) ?? null)} />
                </span>
              ) : undefined
            ) : reservarCuotas || reservarMedio || esPrecioDeCliente(p) ? (
              <>
                {/* Sólo con su lista privada; sin ella no dibuja nada. */}
                <EtiquetaPrecioCliente producto={p} />
                {reservarMedio && (
                  <span className="block min-h-4">
                    <PrecioMedioCard medio={medio} />
                  </span>
                )}
                {reservarCuotas && (
                  <span className="block min-h-4.5">
                    <CuotasCard opcion={vv.esDesde ? null : (cuotasPorProducto.get(p.id) ?? null)} />
                  </span>
                )}
              </>
            ) : undefined
          }
          action={
            vv.multiple ? (
              <AccionOpciones producto={p} titulo={nombreParaMostrar} compacto={market} />
            ) : (
              <AddToCartButton
                compacto={market}
                disabled={agotadoSinModalidad(p)}
                max={maxCantidad(p)}
                product={{ id: p.id, name: p.name, brand: p.brand, price: p.price, image: p.images?.[0]?.url, ...(p.campania ? { precioHasta: p.campania.fin } : {}) }}
              />
            )
          }
        />
        );
      })}
      {Array.from({ length: siluetasAlFinal }, (_, i) => (
        <ProductCardSkeleton key={`silueta-${i}`} variant={market ? "market" : "soft"} layout={market ? "grid" : "list"} />
      ))}
    </div>
  );
}
