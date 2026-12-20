// Proyección de las reglas de envío gratis a las columnas viejas `reglas_venta.envio_gratis_*`
// (change `envio-gratis-por-zona`, R1, decisión D9). Temporal: el Shop anterior a R2 sólo lee esas
// columnas. Conservadora, nunca promete gratis de más:
//  - regla activa con «Todo el país» → alcance país con el mínimo de esa regla;
//  - si no, provincias de las reglas activas → unión, con el MAYOR mínimo (sin mínimo sólo si
//    todas lo son);
//  - las localidades no se proyectan (el Shop viejo no las conoce); sin país ni provincias → apagado.
// Pura: el repo la escribe en la MISMA transacción que el cambio de reglas.

import type { AlcanceEnvio, ModoMinimoEnvio } from "@/lib/envios-validacion"
import type { TipoDestinoGratis } from "@/lib/envio-gratis-validacion"

export interface ReglaParaProyectar {
  activo: boolean
  minimo: number | null
  destinos: { tipo: TipoDestinoGratis; provinciaClave: string | null }[]
}

export interface ProyeccionGratis {
  gratisActivo: boolean
  alcance: AlcanceEnvio | null
  provincias: string[]
  minimoModo: ModoMinimoEnvio | null
  minimo: number | null
}

const APAGADO: ProyeccionGratis = { gratisActivo: false, alcance: null, provincias: [], minimoModo: null, minimo: null }

export function proyectarReglasGratis(reglas: ReglaParaProyectar[]): ProyeccionGratis {
  const activas = reglas.filter((r) => r.activo)

  const nacional = activas.find((r) => r.destinos.some((d) => d.tipo === "pais"))
  if (nacional) {
    return {
      gratisActivo: true,
      alcance: "pais",
      provincias: [],
      minimoModo: nacional.minimo === null ? "sin_minimo" : "desde",
      minimo: nacional.minimo,
    }
  }

  const conProvincias = activas.filter((r) => r.destinos.some((d) => d.tipo === "provincia" && d.provinciaClave))
  if (conProvincias.length === 0) return { ...APAGADO, provincias: [] }

  const provincias: string[] = []
  for (const r of conProvincias) {
    for (const d of r.destinos) {
      if (d.tipo === "provincia" && d.provinciaClave && !provincias.includes(d.provinciaClave)) provincias.push(d.provinciaClave)
    }
  }
  const minimos = conProvincias.map((r) => r.minimo).filter((m): m is number => m !== null)
  const minimo = minimos.length === 0 ? null : Math.max(...minimos)
  return { gratisActivo: true, alcance: "provincias", provincias, minimoModo: minimo === null ? "sin_minimo" : "desde", minimo }
}
