"use client";

import { useState } from "react";
import { Button, Dialog, Divider, Select } from "@myd-org/ui";
import type { Facetas } from "@/lib/catalog";
import {
  borradorAlElegirCategoria,
  borradorSinBusqueda,
  cambiarBorrador,
  hrefAlAplicar,
  limpiarBorrador,
} from "@/lib/catalogo-borrador";
import type { EstadoCatalogo } from "@/lib/catalogo-url";
import { esOrden, ordenesPara, contarFiltrosActivos, etiquetaBotonFiltros } from "@/lib/catalogo-vista";
import { CatalogoFiltros } from "./CatalogoFiltros";
import { CatalogoChips } from "./CatalogoChips";
import { FiltrosIcon } from "./iconos";
import { useAlOcultar } from "@/lib/use-al-ocultar";

/**
 * Filtros en mobile (debajo de `lg`): botón "Filtros (n)" que abre una hoja
 * (`Dialog placement="sheet"` del DS) con el orden y el MISMO panel que el
 * aside. El orden está adentro porque afuera, en un teléfono, no entra al lado
 * de la vista; en desktop sigue en los controles de la grilla.
 *
 * Adentro de la hoja los toques no navegan: van a un borrador local,
 * sembrado desde la URL cada vez que se abre, y "Aplicar" hace una sola
 * navegación (ver src/lib/catalogo-borrador.ts). Cerrar con la X, `Escape`
 * o el fondo descarta el borrador. Todo entra en el borrador: también la
 * categoría, el stock y quitar la búsqueda.
 *
 * Sin conteo previo: el botón dice "Aplicar" y los conteos del panel son los
 * de la URL. Si cambió la categoría, las características por tipo se ocultan
 * hasta aplicar (las de la categoría anterior ya no valen).
 *
 * El foco queda atrapado en la hoja y vuelve a este botón al cerrar (lo
 * resuelve el `Dialog` del DS). En el celular también se cierra arrastrándola
 * hacia abajo (lo trae la hoja del DS desde 0.27.0), igual que con la X.
 */
export function CatalogoFiltrosSheet({
  facetas,
  estado,
  navegar,
  navegando = false,
  sinMarcas = false,
  conOrden = true,
  abierto: abiertoControlado,
  onAbiertoChange,
}: {
  facetas: Facetas;
  /** Estado vigente (la URL). */
  estado: EstadoCatalogo;
  /** Navega a una URL del catálogo (el padre la envuelve en una transición). */
  navegar: (href: string) => void;
  /** Hay una navegación del catálogo en curso: "Aplicar" espera a que termine. */
  navegando?: boolean;
  /** Sin el grupo "Marcas" (ver `CatalogoFiltros`). */
  sinMarcas?: boolean;
  /**
   * Con el selector de orden adentro. El catálogo lo saca: el orden ya está en la pastilla
   * «Ordenar» al lado de Filtros (y en la barra al subir). La tienda de una marca lo conserva.
   */
  conOrden?: boolean;
  /**
   * Abierta o no, si la maneja el padre: el catálogo también la abre desde la barra que vuelve al
   * subir (`BotonFiltros` en la fila del header), y tiene que ser ESTA hoja, con este borrador.
   * Sin estas props la hoja guarda su propio estado.
   */
  abierto?: boolean;
  onAbiertoChange?: (abierto: boolean) => void;
}) {
  const [abiertoPropio, setAbiertoPropio] = useState(false);
  const abierto = abiertoControlado ?? abiertoPropio;
  const setAbierto = (a: boolean) => {
    setAbiertoPropio(a);
    onAbiertoChange?.(a);
  };
  const [borrador, setBorrador] = useState(estado);
  // El borrador se siembra desde la URL cada vez que la hoja se abre, la abra quien la abra (este
  // botón o el de la barra). En el render y no en un efecto: así la hoja nunca pinta un cuadro con
  // el borrador de la vez anterior.
  const [abiertoAntes, setAbiertoAntes] = useState(abierto);
  if (abierto !== abiertoAntes) {
    setAbiertoAntes(abierto);
    if (abierto) setBorrador(estado);
  }
  // Al salir del catálogo la hoja se cierra (y el borrador se descarta, igual
  // que con la X): al volver, los filtros son los de la URL.
  useAlOcultar(() => setAbierto(false));
  const activos = contarFiltrosActivos(estado);

  const abrir = () => setAbierto(true);

  const aplicar = () => {
    setAbierto(false);
    const href = hrefAlAplicar(estado, borrador);
    if (href) navegar(href);
  };

  const cambiar = (cambios: Partial<EstadoCatalogo>) => setBorrador((b) => cambiarBorrador(b, cambios));
  const alElegirCategoria = (categorias: string[]) => setBorrador((b) => borradorAlElegirCategoria(b, categorias));
  const alQuitarBusqueda = () => setBorrador(borradorSinBusqueda);

  const otraCategoria = [...borrador.categorias].sort().join("|") !== [...estado.categorias].sort().join("|");
  // Las características por tipo son de la categoría de la URL: con otra en el borrador no valen.
  const facetasHoja: Facetas = otraCategoria ? { ...facetas, porClave: undefined } : facetas;

  return (
    <>
      <BotonFiltros activos={activos} onClick={abrir} />

      <Dialog
        open={abierto}
        onOpenChange={setAbierto}
        placement="sheet"
        title={conOrden ? "Filtros y orden" : "Filtros"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setBorrador(limpiarBorrador(borrador))}>
              Limpiar filtros
            </Button>
            <Button variant="primary" onClick={aplicar} disabled={navegando}>
              Aplicar
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
          {/* Lo aplicado (en el borrador) de un vistazo, arriba de todo: antes había que abrir grupo
              por grupo para saber qué estaba tildado. Cada chip se quita con su ×, también en el
              borrador (se aplica con «Aplicar», como el resto). */}
          {contarFiltrosActivos(borrador) > 0 ? (
            <>
              <section className="flex flex-col gap-2" aria-labelledby="filtros-aplicados">
                <h3 id="filtros-aplicados" className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Aplicados
                </h3>
                <CatalogoChips enHoja estado={borrador} rango={facetas.precio} locales={facetas.locales} ir={cambiar} />
              </section>
              <Divider />
            </>
          ) : null}
          {conOrden ? (
            <>
          {/* El orden vive acá y no afuera: en un teléfono no hay lugar para
              tenerlo al lado de la vista, y cambia los resultados igual que un
              filtro, así que entra en la misma tanda de "Aplicar". No suma al
              contador del botón ni lo toca "Limpiar filtros": no es un filtro. */}
          <section className="flex flex-col gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
              Ordenar por
            </h3>
            <Select
              options={ordenesPara(borrador)}
              value={borrador.orden}
              onValueChange={(v) => {
                if (esOrden(v)) cambiar({ orden: v });
              }}
              aria-label="Ordenar productos"
            />
          </section>
          <Divider />
            </>
          ) : null}
          <CatalogoFiltros
            dentroDeSheet
            facetas={facetasHoja}
            estado={borrador}
            ir={cambiar}
            alElegirCategoria={alElegirCategoria}
            alQuitarBusqueda={alQuitarBusqueda}
            sinMarcas={sinMarcas}
          />
        </div>
      </Dialog>
    </>
  );
}

/**
 * Botón "Filtros (n)" que abre la hoja. Relleno y con ícono: es la entrada a los filtros en el
 * celular y tiene que verse al lado de los controles de la grilla. Los activos van en un círculo de
 * contraste. Lo usan la hoja y la fila del catálogo en la barra que vuelve al subir.
 */
export function BotonFiltros({
  activos,
  onClick,
  size = "md",
}: {
  activos: number;
  onClick: () => void;
  size?: "sm" | "md";
}) {
  return (
    <Button
      variant="primary"
      size={size}
      shape="round"
      onClick={onClick}
      className="gap-1.5 px-3.5"
      aria-label={etiquetaBotonFiltros(activos)}
      aria-haspopup="dialog"
    >
      <FiltrosIcon />
      Filtros
      {activos > 0 && (
        <span className="min-w-5 rounded-full bg-on-primary px-1.5 text-center text-xs font-semibold tabular-nums text-primary">
          {activos}
        </span>
      )}
    </Button>
  );
}
