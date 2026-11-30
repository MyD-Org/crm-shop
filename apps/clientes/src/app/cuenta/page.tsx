import { Suspense } from "react";
import type { Metadata } from "next";
import { Skeleton } from "@myd-org/ui";
import { CerrarSesionCuenta, IngresoCuenta } from "@/components/cuenta/AccionesCuenta";
import { GrupoCuenta } from "@/components/cuenta/GrupoCuenta";
import { accesoFacturacion } from "@/lib/acceso-facturacion";
import { identidadActual } from "@/lib/auth";
import { ayudaYContacto, misCosas } from "@/lib/cuenta-hub";
import { CONFIG_ENVIO_DEFAULT } from "@/lib/envio";
import { getDatosFooter, getDatosLegales } from "@/lib/home-datos";
import { getPaginasPublicadas } from "@/lib/institucional/datos";
import { CAPACIDADES_DESPLIEGUE, capacidadesDe } from "@/lib/mi-cuenta-nav";
import { reglasVentaCacheadas } from "@/lib/sucursales-datos";

export const metadata: Metadata = { title: "Mi cuenta", robots: { index: false, follow: false } };

/**
 * Hub de la cuenta: destino del ítem Cuenta del menú inferior del celular
 * (también sirve en desktop, aunque allá nada enlaza acá).
 *
 * Es una ruta aparte y no `/mi-cuenta` porque `/mi-cuenta` no tiene una vista
 * propia: abre en Pedidos (redirect) y cada sección exige sesión (redirige al
 * ingreso). Este hub, en cambio, se ve con y sin sesión:
 * - con identidad (Clerk o la cookie del CRM): el nombre y «Mis cosas», con la
 *   misma visibilidad que el menú de Mi cuenta; Cerrar sesión sólo con Clerk;
 * - sin identidad: la tarjeta para ingresar o crear la cuenta (modal de Clerk);
 * - siempre: «Ayuda y contacto» (lo del footer: en el catálogo con scroll
 *   infinito el footer no se alcanza) y el QR de Data Fiscal si está cargado.
 *
 * Lo del footer sale de `'use cache'` y va en el shell estático; lo que
 * depende de quién mira, en su propio Suspense.
 */
export default async function CuentaPage() {
  const [footer, legal, paginas] = await Promise.all([getDatosFooter(), getDatosLegales(), getPaginasPublicadas()]);
  const ayuda = ayudaYContacto({ footer, paginas });

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-6 lg:py-10">
      <h1 className="font-display text-3xl font-medium tracking-tight text-text">Mi cuenta</h1>

      <Suspense fallback={<Skeleton className="h-32 w-full rounded-lg" />}>
        <BloqueIdentidad />
      </Suspense>

      <GrupoCuenta id="cuenta-ayuda" titulo="Ayuda y contacto" enlaces={ayuda} />

      {legal.dataFiscalUrl ? (
        <a href={legal.dataFiscalUrl} target="_blank" rel="noopener noreferrer" className="self-start">
          {/* Imagen genérica de ARCA, local (public/images), como en el footer. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/data-fiscal.jpg" alt="Data Fiscal" width={40} height={54} />
        </a>
      ) : null}
    </main>
  );
}

/** Lo que depende de quién mira: tarjeta de ingreso o nombre y «Mis cosas». */
async function BloqueIdentidad() {
  const identidad = await identidadActual();
  if (!identidad.clerkUserId && !identidad.cliente) return <IngresoCuenta />;

  // Las mismas lecturas que el layout de Mi cuenta: Direcciones sólo con envío
  // a domicilio, Facturas sólo a cuenta corriente.
  const [reglas, esCuentaCorriente] = await Promise.all([reglasVentaCacheadas(), accesoFacturacion()]);
  const despliegue = {
    ...CAPACIDADES_DESPLIEGUE,
    direcciones: (reglas.envio ?? CONFIG_ENVIO_DEFAULT).domicilioActivo,
  };
  const enlaces = misCosas(capacidadesDe(identidad, esCuentaCorriente), despliegue);
  // Como el header: la razón social le gana al nombre de la cuenta.
  const nombre = identidad.cliente?.razonsocial ?? identidad.nombre ?? identidad.email ?? null;

  return (
    <>
      {nombre ? (
        <p className="-mt-3 text-base text-muted">
          <span className="sr-only">Cuenta de </span>
          {nombre}
        </p>
      ) : null}
      <GrupoCuenta
        id="cuenta-mis-cosas"
        titulo="Mis cosas"
        enlaces={enlaces}
        pie={identidad.clerkUserId ? <CerrarSesionCuenta /> : undefined}
      />
    </>
  );
}
