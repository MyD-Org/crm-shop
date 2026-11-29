"use client";

import { useState } from "react";
import { Button, Dialog, Divider, Select, Spinner } from "@myd-org/ui";
import type { Facetas } from "@/lib/catalog";
import {
  borradorAlElegirCategoria,
  borradorSinBusqueda,
  cambiarBorrador,
  hrefAlAplicar,
  limpiarBorrador,
  textoAplicar,
  urlVistaPrevia,
} from "@/lib/catalogo-borrador";
import type { EstadoCatalogo } from "@/lib/catalogo-url";
import { esOrden, ordenesPara, contarFiltrosActivos, etiquetaBotonFiltros } from "@/lib/catalogo-vista";
import { CatalogoFiltros } from "./CatalogoFiltros";
import { FiltrosIcon } from "./iconos";
import { useAlOcultar } from "@/lib/use-al-ocultar";
import { useVistaPrevia } from "./useVistaPrevia";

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
 * Mientras se tilda, la hoja pide en segundo plano la vista previa del
 * borrador (`useVistaPrevia`): el botón dice cuántos resultados va a ver
 * ("Ver 1.104 resultados", con un indicador mientras cuenta) y el panel
 * muestra los conteos y las características por tipo del borrador (las de la
 * categoría recién elegida, sin navegar). Sin vista previa (la tienda de una
 * marca, o si falla) el botón dice "Aplicar", los conteos son los de la URL y,
 * si cambió la categoría, las características se ocultan hasta aplicar (las
 * de la categoría anterior ya no valen).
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
  total,
  conVistaPrevia = false,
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
  /** Resultados de la URL vigente: lo que dice el botón mientras el borrador no cambió nada. */
  total?: number;
  /** Contar el borrador con `/api/shop/catalogo/vista-previa` (sólo el catálogo: cuenta con sus parámetros). */
  conVistaPrevia?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [borrador, setBorrador] = useState(estado);
  // Cada apertura de la hoja es una sesión de vista previa: lo contado en una anterior no se reusa.
  const [sesion, setSesion] = useState(0);
  // Al salir del catálogo la hoja se cierra (y el borrador se descarta, igual
  // que con la X): al volver, los filtros son los de la URL.
  useAlOcultar(() => setAbierto(false));
  const activos = contarFiltrosActivos(estado);

  const abrir = () => {
    setBorrador(estado);
    setSesion((n) => n + 1);
    setAbierto(true);
  };

  const aplicar = () => {
    setAbierto(false);
    const href = hrefAlAplicar(estado, borrador);
    if (href) navegar(href);
  };

  const cambiar = (cambios: Partial<EstadoCatalogo>) => setBorrador((b) => cambiarBorrador(b, cambios));
  const alElegirCategoria = (categorias: string[]) => setBorrador((b) => borradorAlElegirCategoria(b, categorias));
  const alQuitarBusqueda = () => setBorrador(borradorSinBusqueda);

  const previa = useVistaPrevia(abierto && conVistaPrevia ? urlVistaPrevia(estado, borrador) : null, sesion);
  const sinCambios = hrefAlAplicar(estado, borrador) === null;
  const totalBoton = sinCambios ? total : previa.total;
  const otraCategoria = [...borrador.categorias].sort().join("|") !== [...estado.categorias].sort().join("|");
  // Las características por tipo son de la categoría de la URL: con otra en el borrador, sólo valen
  // las de la vista previa.
  const facetasHoja: Facetas = previa.facetas ?? (otraCategoria ? { ...facetas, porClave: undefined } : facetas);

  return (
    <>
      {/* Relleno y con ícono: es la entrada a los filtros en el celular y tiene que verse al lado de
          los controles de la grilla. Los activos van en un círculo de contraste. */}
      <Button
        variant="primary"
        size="md"
        shape="round"
        onClick={abrir}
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

      <Dialog
        open={abierto}
        onOpenChange={setAbierto}
        placement="sheet"
        title="Filtros y orden"
        footer={
          <>
            <Button variant="ghost" onClick={() => setBorrador(limpiarBorrador(borrador))}>
              Limpiar filtros
            </Button>
            <Button variant="primary" onClick={aplicar} disabled={navegando || totalBoton === 0}>
              {/* Mientras cuenta no se bloquea: aplicar no necesita el número. */}
              {previa.cargando && <Spinner size="sm" label="Contando resultados" />}
              {textoAplicar(totalBoton)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-5">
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
