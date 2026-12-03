/**
 * Formateo de rubros para mostrar. El dato fuente (Alegra) viene en
 * MAYÚSCULAS sin acentos —"ELECTRICIDAD", "ILUMINACION"— y en el diseño se
 * leen como título normal: "Electricidad", "Iluminación".
 *
 * Sólo display: el valor crudo sigue siendo el que viaja en URLs, filtros
 * y matching (ver src/lib/catalogo-url.ts).
 */

import { conTildes } from "./tildes-rubro";

/** Acentos que el dato fuente pierde al venir en mayúsculas sin tildes. */
const ACENTOS: Record<string, string> = {
  iluminacion: "iluminación",
  lampara: "lámpara",
  lamparas: "lámparas",
  electricidad: "electricidad",
  automaticacion: "automatización",
  automatizacion: "automatización",
  fuente: "fuente",
  fuentes: "fuentes",
  colgante: "colgante",
  velador: "velador",
  exterior: "exterior",
  interior: "interior",
};

/** Siglas y códigos que se leen en mayúscula aunque el rubro se formatee. */
const ACRONIMOS = new Set([
  "led",
  "wifi",
  "wi-fi",
  "ip",
  "rgb",
  "usb",
  "e27",
  "gu10",
  "mr16",
  "12v",
  "24v",
  "220v",
  "t8",
  "t5",
]);

/** ¿Viene (casi) todo en mayúsculas? Si no, el label ya es presentable. */
function esMayusculaSostenida(rubro: string): boolean {
  const letras = rubro.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]/g, "");
  if (!letras) return false;
  const mayusculas = letras.replace(/[^A-ZÁÉÍÓÚÑÜ]/g, "");
  return mayusculas.length / letras.length >= 0.8;
}

/** Palabras de enlace que van en minúscula en medio de un rubro ("Ventiladores y Extractores"). */
const ENLACES = new Set(["y", "e", "o", "u", "de", "del", "la", "las", "el", "los", "para", "con", "en", "a", "al"]);

export function formatRubro(rubro: string): string {
  // Un nombre ya presentable (las subcategorías del CRM) sólo recupera las tildes del rubro.
  if (!esMayusculaSostenida(rubro)) return conTildes(rubro);
  return rubro
    .split(/\s+/)
    .filter(Boolean)
    .map((palabra, i) => {
      const baja = palabra.toLowerCase();
      if (ACRONIMOS.has(baja)) return baja.toUpperCase();
      if (i > 0 && ENLACES.has(baja)) return baja;
      const conAcento = Object.hasOwn(ACENTOS, baja) ? ACENTOS[baja] : conTildes(baja);
      return conAcento.charAt(0).toUpperCase() + conAcento.slice(1);
    })
    .join(" ");
}

/**
 * Formateo de marcas para mostrar en los filtros. Alegra las manda en
 * MAYÚSCULAS ("JADEVER", "GENROD") y en el panel se leen como nombre propio:
 * "Jadever", "Genrod".
 *
 * No usa la tabla de acentos de los rubros: una marca es un nombre propio y
 * no se le agregan tildes. Las palabras de hasta 3 letras se dejan como vienen
 * porque en las marcas casi siempre son siglas ("DCK", "LG", "3M"); pasarlas a
 * "Dck" las vuelve ilegibles.
 *
 * Sólo display: el valor crudo sigue siendo el que viaja en la URL y filtra.
 */
export function formatMarca(marca: string): string {
  if (!esMayusculaSostenida(marca)) return marca;
  return marca
    .split(/\s+/)
    .filter(Boolean)
    .map((palabra) => {
      if (palabra.replace(/[^a-zA-Z0-9]/g, "").length <= 3) return palabra;
      // Una marca con números es una sigla o un código ("WD-40", "3M"): queda como viene.
      if (/\d/.test(palabra)) return palabra;
      const baja = palabra.toLowerCase();
      return baja.charAt(0).toUpperCase() + baja.slice(1);
    })
    .join(" ");
}
