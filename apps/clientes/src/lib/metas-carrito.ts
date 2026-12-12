/**
 * Metas del carrito que se muestran como barras (envío gratis, más cuotas sin interés y las metas de
 * compra que carga el comercio, `lib/metas-compra.ts`). Módulo puro:
 * arma las metas a partir de lo calculado y las ordena, la más cercana primero. Los textos llevan el
 * trato de la marca: quien llama pasa su `r` (`useRegistro()`), nunca se adivina acá.
 */
import { textosCuotas } from "./cuotas-textos";
import type { ElegirTexto } from "./registro";
import { fmtPrecio } from "./format";
import type { ProgresoCuotas } from "./cuotas-sin-interes";

export interface MetaCarrito {
  /** `compra-N`: una meta de compra del comercio (sorteo, regalo por compra). */
  id: "envio" | "cuotas" | `compra-${number}`;
  texto: string;
  /** Fragmento de `texto` que se resalta (el monto que falta); ausente = sin énfasis. */
  enfasis?: string;
  /**
   * Segunda línea, ARRIBA de `texto`, con lo ya alcanzado (ej. "Ya tiene 8 cuotas sin interés de
   * $20.000."): `texto` y la barra quedan para el próximo nivel. Ausente = una sola línea.
   */
  textoAlcanzado?: string;
  /** Fragmento de `textoAlcanzado` que se resalta. */
  enfasisAlcanzado?: string;
  /** 0..100 */
  pct: number;
  alcanzada: boolean;
  aria: string;
  /** Enlace a las bases o al detalle (sólo las metas de compra). */
  enlace?: { label: string; href: string };
  /** Sólo en computadora o sólo en celular (la visibilidad que eligió el comercio). Ausente = siempre. */
  soloEn?: SoloEnMeta;
}

export type SoloEnMeta = "desktop" | "mobile";

/** Clase que oculta una meta según `soloEn`, por CSS (sin JS ni salto de hidratación). */
export function claseSoloEn(soloEn: SoloEnMeta | undefined): string {
  if (soloEn === "desktop") return "max-md:hidden";
  if (soloEn === "mobile") return "md:hidden";
  return "";
}

/**
 * Clase del recuadro que apila las metas: si TODAS se ocultan en el mismo tamaño, el recuadro también
 * (si no, quedaría un recuadro vacío). Con una sola que se ve siempre, ninguna.
 */
export function claseBloqueMetas(metas: readonly MetaCarrito[]): string {
  const primera = metas[0]?.soloEn;
  return primera && metas.every((m) => m.soloEn === primera) ? claseSoloEn(primera) : "";
}

export function metaEnvio(
  p: { faltante: number; pct: number; alcanzado: boolean } | null,
  r: ElegirTexto,
): MetaCarrito | null {
  if (!p) return null;
  return {
    id: "envio",
    texto: p.alcanzado
      ? r("Su compra tiene envío a domicilio gratis", "Tu compra tiene envío a domicilio gratis")
      : r(
          `Le faltan ${fmtPrecio(p.faltante)} sin impuestos para el envío gratis`,
          `Te faltan ${fmtPrecio(p.faltante)} sin impuestos para el envío gratis`,
        ),
    pct: p.pct,
    alcanzada: p.alcanzado,
    aria: "Progreso hacia el envío gratis",
  };
}

/** Sin progreso (flag apagado, cuenta corriente, sin mínimos) o sin cuotas que informar: null. */
export function metaCuotas(p: ProgresoCuotas | null | undefined, r: ElegirTexto): MetaCarrito | null {
  if (!p) return null;
  const TEXTOS_CUOTAS = textosCuotas(r);
  if (p.proximo) {
    const alcanzado =
      p.cuotasActuales !== null && p.montoCuota != null
        ? {
            textoAlcanzado: TEXTOS_CUOTAS.yaTiene(p.cuotasActuales, p.montoCuota),
            enfasisAlcanzado: TEXTOS_CUOTAS.cuotasConMonto(p.cuotasActuales, p.montoCuota),
          }
        : {};
    return {
      id: "cuotas",
      texto: TEXTOS_CUOTAS.faltaParaCuotas(p.proximo.falta, p.proximo.cuotas),
      enfasis: TEXTOS_CUOTAS.montoFaltante(p.proximo.falta),
      ...alcanzado,
      pct: p.pct,
      alcanzada: false,
      aria: TEXTOS_CUOTAS.barraAria,
    };
  }
  if (p.cuotasActuales === null) return null;
  return {
    id: "cuotas",
    texto:
      p.montoCuota != null
        ? TEXTOS_CUOTAS.compraYaTiene(p.cuotasActuales, p.montoCuota)
        : TEXTOS_CUOTAS.cuotasCompletas(p.cuotasActuales),
    pct: 100,
    alcanzada: true,
    aria: TEXTOS_CUOTAS.barraAria,
  };
}

/**
 * Las metas presentes, la más cercana (mayor avance) primero; a igual avance, envío, después cuotas y
 * al final las metas de compra del comercio.
 */
export function ordenarMetas(metas: readonly (MetaCarrito | null)[]): MetaCarrito[] {
  const peso = (m: MetaCarrito) => (m.id === "envio" ? 0 : m.id === "cuotas" ? 1 : 2);
  return metas.filter((m): m is MetaCarrito => m !== null).sort((a, b) => b.pct - a.pct || peso(a) - peso(b));
}
