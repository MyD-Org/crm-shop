"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { MARCA_POR_DEFECTO } from "@/lib/marca-base";
import { textosDe, type ElegirTexto, type Registro } from "@/lib/registro";

/** Lo mínimo de la marca que necesitan los componentes cliente (el layout lo lee de la base). */
export interface MarcaCliente {
  /** "central": con los recursos propios de Central (fotos del editor); "generica": sin ellos. */
  base: "central" | "generica";
  /** true sólo para la tienda de Central con su nombre: la única que usa sus logos y fotos. */
  recursosCentral: boolean;
  nombre: string;
  /** Línea bajo el nombre en el header. Vacío = sin línea. */
  lema: string;
  logoUrl?: string;
  /** Ícono cuadrado de la marca (avatar del chat en un sitio con marca propia). */
  faviconUrl?: string;
  /** Trato con el cliente (`lib/registro.ts`). */
  registro: Registro;
}

const MarcaContext = createContext<MarcaCliente>({
  base: "central",
  recursosCentral: true,
  nombre: MARCA_POR_DEFECTO.nombre,
  lema: MARCA_POR_DEFECTO.lema,
  registro: MARCA_POR_DEFECTO.registro,
});

export function MarcaProvider({ marca, children }: { marca: MarcaCliente; children: ReactNode }) {
  return <MarcaContext.Provider value={marca}>{children}</MarcaContext.Provider>;
}

/** Marca de la tienda en un componente cliente. Sin provider, la de Central. */
export function useMarca(): MarcaCliente {
  return useContext(MarcaContext);
}

/**
 * `r(usted, vos)`: el texto con el trato de la marca. Usted primero, vos después, en el mismo
 * llamado (lo exige la guarda `sin-voseo`). Lo que se puede decir sin trato va neutro, sin `r`.
 */
export function useRegistro(): ElegirTexto {
  const { registro } = useContext(MarcaContext);
  // La misma función mientras no cambie el trato: se puede usar como dependencia de efectos y memos.
  return useMemo(() => textosDe(registro), [registro]);
}
