/**
 * Copy de la iniciativa del asesor (spec catálogo asistido fase 2, §3):
 * puntos de entrada estáticos (ficha, inicio, carrito) y la invitación
 * proactiva (teaser del launcher). Módulo puro: lo importan componentes cliente.
 *
 * Dos registros, a propósito:
 * - Lo que ve el visitante en el Shop: el teaser del launcher va **neutro**, sin
 *   trato (CLAUDE.md, «Registro por marca»: la UI del asistente es neutra), así
 *   `senales.ts` no necesita el registro. La bajada de "¿Dudas sobre este
 *   producto?" y la etiqueta de "Cuéntenos qué necesita" tienen trato: van con sus
 *   dos versiones en `textosDudasProducto(r)` / `textosCuentenos(r)` (la ficha y la
 *   home pasan el trato de la marca). Lo verifica textos.test.ts.
 * - Lo que se manda como mensaje DEL USUARIO al chat (`MENSAJES_AL_CHAT`) es
 *   la voz del visitante hablándole al asesor, que conversa de vos (excepción
 *   del asistente vendedor, ADR 0014): puede ir en vos. Por eso vive acá y no
 *   en los componentes que tienen guarda de voseo (carrito, home).
 */

import { textosDe, type ElegirTexto } from "@/lib/registro";

export const textosDudasProducto = (r: ElegirTexto) =>
  ({
    titulo: "¿Dudas sobre este producto?",
    bajada: r(
      "Consulte al asesor. Toque una pregunta para empezar.",
      "Consultá al asesor. Tocá una pregunta para empezar.",
    ),
    region: "Preguntas sugeridas sobre este producto",
    preguntar: (pregunta: string) => `Preguntar al asesor: ${pregunta}`,
  }) as const;

/** La versión de usted, la de siempre. */
export const TEXTOS_DUDAS_PRODUCTO = textosDudasProducto(textosDe("usted"));

/** Lo fijo de "Cuéntenos qué necesita"; los textos y ejemplos se editan desde
 *  la home (sección `busquedaAsistida` de `home-defaults.ts`). */
export const textosCuentenos = (r: ElegirTexto) =>
  ({
    etiqueta: r("Qué necesita", "Qué necesitás"),
    buscar: "Buscar",
    buscarEjemplo: (ejemplo: string) => `Buscar ${ejemplo}`,
  }) as const;

/** La versión de usted, la de siempre. */
export const TEXTOS_CUENTENOS = textosCuentenos(textosDe("usted"));

/** Frases del teaser (neutras; antes en usted, tabla de la spec) y sus dos acciones. */
export const TEXTOS_TEASER = {
  sinResultados: "¿Sin resultados? Puedo ayudar a elegir.",
  busquedas: "¿Una ayuda para encontrarlo más rápido?",
  ficha: "¿Dudas sobre este producto?",
  aceptar: "Sí, quiero ayuda",
  cerrar: "Cerrar",
} as const;

/**
 * Primeros mensajes que se envían al chat en nombre del visitante (su voz, en
 * vos: ver el comentario del módulo). El contexto de pantalla ya lleva la
 * ficha o el catálogo: el mensaje no repite datos.
 */
export const MENSAJES_AL_CHAT = {
  sinResultados: (consulta: string) => `Busqué «${consulta}» y no encontré resultados. ¿Me ayudás a elegir?`,
  busquedas: (consultas: readonly string[]) =>
    `Estoy buscando y no lo encuentro. Probé con: ${consultas.map((c) => `«${c}»`).join(", ")}. ¿Me ayudás?`,
  ficha: "Tengo dudas sobre este producto. ¿Me ayudás?",
} as const;
