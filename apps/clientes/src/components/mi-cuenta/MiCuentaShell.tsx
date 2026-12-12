"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import { prepararCierreDeSesion } from "@/context/CartContext";
import { cerrarSesion } from "@/lib/cerrar-sesion";
import { Card, SectionNav, type SectionNavGroup, type SectionNavItem } from "@myd-org/ui";
import { linkNext } from "@/components/catalogo/link-next";
import { useRegistro } from "@/components/MarcaProvider";
import { RUTA_PANEL_SEGURIDAD } from "@/lib/menu-usuario";
import {
  agruparSecciones,
  bajadaMiCuenta,
  seccionActiva,
  type CapacidadesDespliegue,
  type SeccionMiCuenta,
} from "@/lib/mi-cuenta-nav";
import { ICONOS_SECCION, IconoLampara } from "./iconos";
import { BotonEnlace } from "./BotonEnlace";

/**
 * Marco de todas las páginas de Mi cuenta: breadcrumb (slot `@migas`), el
 * único `<h1>` del módulo, la bajada y la navegación de secciones, agrupada
 * (Compras online · Facturación · Mi perfil) con Cerrar sesión suelto al
 * final. Las entradas ya vienen filtradas por identidad y despliegue desde el
 * layout: la UI no decide qué se ve, sólo cuál está activa.
 *
 * "Seguridad" y "Cerrar sesión" son acciones, no rutas: las mismas llamadas a
 * Clerk que el menú del header.
 */
export function MiCuentaShell({
  nombrePila,
  entradas,
  despliegue,
  esCuentaCorriente,
  migas,
  children,
}: {
  nombrePila: string | null;
  entradas: SeccionMiCuenta[];
  despliegue: CapacidadesDespliegue;
  /** Decide si la bajada promete facturas (Facturación es sólo cuenta corriente). */
  esCuentaCorriente: boolean;
  migas: ReactNode;
  children: ReactNode;
}) {
  const clerk = useClerk();
  const r = useRegistro();
  const activa = seccionActiva(usePathname() ?? "");

  const aItem = (e: SeccionMiCuenta): SectionNavItem => ({
    id: e.id,
    label: e.label,
    href: e.href,
    icon: ICONOS_SECCION[e.id],
    tone: e.tone,
    badge: e.badge,
    active: !!e.href && e.id === activa,
    onSelect:
      e.id === "seguridad"
        ? () => clerk.openUserProfile({ __experimental_startPath: RUTA_PANEL_SEGURIDAD })
        : e.id === "salir"
          ? () => void cerrarSesion({ vaciarCarrito: prepararCierreDeSesion, signOut: () => clerk.signOut({ redirectUrl: "/" }) })
          : undefined,
  });
  const { grupos, sueltas } = agruparSecciones(entradas);
  const groups: SectionNavGroup[] = grupos.map((g) => ({ id: g.id, label: g.label, items: g.items.map(aItem) }));

  return (
    <main className="mx-auto w-full max-w-contenido flex-1 px-4 py-8">
      {migas}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-medium tracking-tight text-text md:text-4xl">
          Hola, {nombrePila ?? "cliente"}
        </h1>
        {/* Salida a la tienda: el breadcrumb sólo lleva al inicio. */}
        <BotonEnlace variant="primary" size="md" href="/catalogo">
          <IconoLampara size={18} />
          Ir a la tienda
        </BotonEnlace>
      </div>
      <p className="mt-1 text-sm text-muted">{bajadaMiCuenta(r, despliegue, esCuentaCorriente)}</p>
      <div className="mt-8 flex flex-col gap-6 md:flex-row">
        {/* Desde md la navegación queda a la vista al scrollear, debajo de la
            barra compacta del header (mismo top que los filtros del catálogo). */}
        <Card className="w-full min-w-0 p-2 md:sticky md:top-20 md:w-64 md:shrink-0 md:self-start">
          <SectionNav
            ariaLabel="Secciones de la cuenta"
            groups={groups}
            items={sueltas.map(aItem)}
            renderLink={linkNext}
          />
        </Card>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </main>
  );
}
