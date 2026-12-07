/**
 * Regla de registro de los textos (CLAUDE.md raíz, «Registro por marca») compartida por las
 * guardas estáticas `sin-voseo.test.ts`. Solo mira el texto: los comentarios se blanquean antes
 * de buscar.
 *
 * El trato depende de la marca (`lib/registro.ts`): un texto con trato lleva sus dos versiones
 * juntas, `r("Ingrese su email", "Ingresá tu email")`. Por eso el voseo es válido SÓLO dentro de
 * un llamado de trato (`r(…)`, `elegirRegistro(…)`, `rv(…)`) o como valor de una clave `vos:`; en
 * cualquier otro lugar es una infracción (un texto suelto de vos se le mostraría igual a una
 * tienda que trata de usted).
 */

export const REGISTRO =
  /\b(?:tu|tus|te|vos|sos|probá|revisá|ingresá|vinculá|elegí|escribinos|podés|tenés|dale|ojo|che)\b/i;

export function limpiar(texto: string): string {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

/** Fin (exclusivo) del literal de texto que abre en `i` (comilla simple, doble o invertida). */
function finDeLiteral(texto: string, i: number): number {
  const comilla = texto[i];
  let j = i + 1;
  while (j < texto.length) {
    const c = texto[j];
    if (c === "\\") {
      j += 2;
      continue;
    }
    if (c === comilla) return j + 1;
    j++;
  }
  return texto.length;
}

/** Fin (exclusivo) del paréntesis que abre en `i`, saltando literales de texto. */
function finDeParentesis(texto: string, i: number): number {
  let nivel = 0;
  let j = i;
  while (j < texto.length) {
    const c = texto[j];
    if (c === '"' || c === "'" || c === "`") {
      j = finDeLiteral(texto, j);
      continue;
    }
    if (c === "(") nivel++;
    else if (c === ")") {
      nivel--;
      if (nivel === 0) return j + 1;
    }
    j++;
  }
  return texto.length;
}

/**
 * Tramos del texto donde el voseo es legítimo: los argumentos de un llamado de trato y el valor
 * literal de una clave `vos:`.
 */
export function tramosConTrato(texto: string): Array<[number, number]> {
  const tramos: Array<[number, number]> = [];
  for (const m of texto.matchAll(/\b(?:r|rv|elegirRegistro)\(/g)) {
    const abre = (m.index ?? 0) + m[0].length - 1;
    tramos.push([abre, finDeParentesis(texto, abre)]);
  }
  for (const m of texto.matchAll(/\bvos\s*:\s*/g)) {
    const inicio = (m.index ?? 0) + m[0].length;
    const c = texto[inicio];
    // Desde la clave misma («vos» también es una palabra de voseo) hasta el fin del literal.
    if (c === '"' || c === "'" || c === "`") tramos.push([m.index ?? 0, finDeLiteral(texto, inicio)]);
  }
  return tramos;
}

/** Líneas (`número: texto`) donde aparece el patrón, fuera de comentarios y de los tramos con trato. */
export function infracciones(texto: string, patron: RegExp): string[] {
  const limpio = limpiar(texto);
  const lineas = limpio.split("\n");
  const tramos = tramosConTrato(limpio);
  const numeros = new Set<number>();
  for (const m of limpio.matchAll(new RegExp(patron.source, patron.flags.replace("g", "") + "g"))) {
    const i = m.index ?? 0;
    if (tramos.some(([a, b]) => i >= a && i < b)) continue;
    numeros.add(limpio.slice(0, i).split("\n").length);
  }
  return [...numeros].sort((a, b) => a - b).map((n) => `${n}: ${lineas[n - 1].trim()}`);
}
