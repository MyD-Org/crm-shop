import { Suspense } from "react";
import { connection } from "next/server";
import { categoriasDelMenu } from "@/lib/categorias-menu";
import { MenuInferior } from "./MenuInferior";

/**
 * Menú inferior del celular en el layout raíz (shell estático, Cache
 * Components). Mismo esquema de dos pisos que el header (HeaderServer.tsx):
 *
 * - hueco por request: las categorías del nav para la hoja «Categorías»
 *   (`categoriasDelMenu`, compartida con el header en el mismo request);
 * - mientras tanto, el mismo menú sin categorías (la hoja muestra siluetas);
 * - y si `usePathname` suspende en el prerender (rutas con parámetros: ficha,
 *   pedido, ingreso), nada: el menú llega con el hueco. Así la ficha, que no
 *   lleva menú, nunca lo muestra un instante.
 */
export function MenuInferiorServidor() {
  return (
    <Suspense
      fallback={
        <Suspense fallback={null}>
          <MenuInferior categorias={null} />
        </Suspense>
      }
    >
      <MenuInferiorDinamico />
    </Suspense>
  );
}

async function MenuInferiorDinamico() {
  // Por request antes de leer flags o la zona del visitante (ver categoriasDelMenu).
  await connection();
  const categorias = await categoriasDelMenu();
  return <MenuInferior categorias={categorias} />;
}
