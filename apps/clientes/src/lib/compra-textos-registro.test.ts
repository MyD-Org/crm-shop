import { describe, expect, it } from "vitest";
import { textosDe } from "./registro";
import { REGISTRO } from "@/test/registro-usted";
import { MENSAJE_RECHAZO, mensajesRechazo } from "./pagos/tipos";
import { MENSAJE_TOKEN, mensajesToken } from "./pagos/payway-token";
import { validacionesTarjeta, validarPan, validarTitular } from "./pagos/payway-tarjeta";
import { MENSAJES_INVITADO, mensajesInvitado } from "./invitado-mensajes";
import { ERRORES_INVITADO, TEXTOS_INVITADO, erroresInvitado, textosInvitado } from "./invitado-textos";
import { TEXTOS_CUOTAS, textosCuotas } from "./cuotas-textos";
import { TEXTOS_ENVIO_ZONA, textosEnvioZona } from "./envio-zona-textos";
import { TEXTOS_UBICACION, textosUbicacion } from "./ubicacion";
import { TEXTOS_CREAR_CUENTA, TEXTOS_PAGAR, textosCrearCuenta, textosPagar } from "./pagar-textos";

/**
 * Textos de la compra con el trato de la marca (`lib/registro.ts`): la versión de usted de cada módulo
 * es exactamente la constante de siempre (las tiendas de usted no notan nada) y la de vos no tiene
 * marcas de usted.
 */
const usted = textosDe("usted");
const vos = textosDe("vos");

/** Marcas de usted que no deberían quedar en un texto de vos («tiene», «puede» y «necesita» faltan: también van en 3.ª persona). */
const USTED =
  /\b(?:su|sus|le|usted|ingrese|seleccione|elija|revise|revíselo|inténtelo|consulte|vuelva|espere|cargue|escriba|pruebe|llame|use|pague|comuníquese|escríbanos|envíenos|desea|hizo)\b/i;

/** Todos los textos de un objeto (las funciones se llaman con argumentos de ejemplo). */
function todos(o: Record<string, unknown>): string[] {
  return Object.values(o).map((v) => {
    if (typeof v !== "function") return String(v);
    const f = v as (...a: unknown[]) => unknown;
    // Las de listas (cuotas y marcas) reciben arreglos.
    return String(f.length === 2 && /\.map\(/.test(f.toString()) ? f([6, 12], ["Visa"]) : f(3, 1000, "Visa"));
  });
}

const MODULOS: Array<[string, (r: typeof usted) => Record<string, unknown>, Record<string, unknown>]> = [
  ["mensajesRechazo", mensajesRechazo, MENSAJE_RECHAZO],
  ["mensajesToken", mensajesToken, MENSAJE_TOKEN],
  ["mensajesInvitado", mensajesInvitado, MENSAJES_INVITADO],
  ["textosInvitado", textosInvitado, TEXTOS_INVITADO],
  ["erroresInvitado", erroresInvitado, ERRORES_INVITADO],
  ["textosCuotas", textosCuotas, TEXTOS_CUOTAS],
  ["textosEnvioZona", textosEnvioZona, TEXTOS_ENVIO_ZONA],
  ["textosUbicacion", textosUbicacion, TEXTOS_UBICACION],
  ["textosPagar", textosPagar, TEXTOS_PAGAR],
  ["textosCrearCuenta", textosCrearCuenta, TEXTOS_CREAR_CUENTA],
];

describe("textos de la compra por marca", () => {
  it.each(MODULOS)("%s: usted es la constante de siempre", (_n, f, constante) => {
    expect(todos(f(usted))).toEqual(todos(constante));
  });

  it.each(MODULOS)("%s: vos sin marcas de usted", (_n, f) => {
    // «Pagar su pedido» es el rótulo literal del botón del mail: se cita igual en las dos versiones.
    const malos = todos(f(vos)).filter((t) => USTED.test(t.replace("«Pagar su pedido»", "")));
    expect(malos).toEqual([]);
  });

  it.each(MODULOS)("%s: usted sin voseo", (_n, f) => {
    expect(todos(f(usted)).filter((t) => REGISTRO.test(t))).toEqual([]);
  });

  it("validaciones de la tarjeta: usted como las funciones sueltas, vos de vos", () => {
    const v = validacionesTarjeta(vos);
    expect(validacionesTarjeta(usted).validarPan("", null)).toEqual(validarPan("", null));
    expect(validacionesTarjeta(usted).validarTitular("")).toEqual(validarTitular(""));
    expect(v.validarPan("", null)).toEqual({ ok: false, mensaje: "Ingresá el número de la tarjeta." });
    expect(v.validarVencimiento("01", "20", new Date(2026, 0, 1))).toEqual({ ok: false, mensaje: "La tarjeta está vencida. Usá otra." });
  });
});
