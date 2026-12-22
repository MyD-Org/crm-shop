/**
 * Adaptador de Correo Argentino (API MiCorreo). SOLO servidor.
 *
 * Lo que condiciona todo, según el documento oficial:
 * - El origen del despacho es el de la cuenta (`customerId`): por eso hay una cuenta por sucursal.
 * - `/rates` cotiza UN bulto; sin `deliveredType` devuelve domicilio (D) y sucursal (S) juntos.
 * - `/shipping/import` sólo devuelve la fecha: ni etiqueta ni número de seguimiento. Pagar e imprimir se hace en la
 *   web de MiCorreo.
 * - Los errores de negocio llegan como HTTP 402 con `{ code, message }`.
 * - `/shipping/tracking` es un GET CON cuerpo, que `fetch` no permite: va por `node:https`.
 *
 * Los logs llevan cuenta, operación y status; nunca cuerpos ni datos del comprador.
 */
import { request } from "node:https";
import { claveProvincia } from "../sucursales";
import { cp4 } from "./cp";
import { BASES_CORREO } from "./correo-hosts";
import { conTokenCorreo, type DepsCorreo } from "./correo-token";
import { correoConfigurado, type CredencialesCorreo } from "./credenciales";
import {
  ErrorTransportista,
  type EnvioACrear,
  type EventoEnvio,
  type Limites,
  type ProveedorEnvio,
  type SucursalTransportista,
  type Tarifa,
} from "./tipos";

export const LIMITES_CORREO: Limites = { pesoMaxG: 50_000, ladoMaxCm: 200, sumaLadosMaxCm: 300 };

const TIMEOUT_COTIZAR_MS = 4_000;
const TIMEOUT_CARGAR_MS = 15_000;
/** También corre dentro de la creación del pedido (casi siempre sale de la caché). */
const TIMEOUT_SUCURSALES_MS = 8_000;

/** Letra de provincia de Correo Argentino por `claveProvincia` (tabla del documento). */
const LETRA_PROVINCIA: Readonly<Record<string, string>> = Object.fromEntries(
  (
    [
      ["Salta", "A"],
      ["Buenos Aires", "B"],
      ["Ciudad Autónoma de Buenos Aires", "C"],
      ["San Luis", "D"],
      ["Entre Ríos", "E"],
      ["La Rioja", "F"],
      ["Santiago del Estero", "G"],
      ["Chaco", "H"],
      ["San Juan", "J"],
      ["Catamarca", "K"],
      ["La Pampa", "L"],
      ["Mendoza", "M"],
      ["Misiones", "N"],
      ["Formosa", "P"],
      ["Neuquén", "Q"],
      ["Río Negro", "R"],
      ["Santa Fe", "S"],
      ["Tucumán", "T"],
      ["Chubut", "U"],
      ["Tierra del Fuego", "V"],
      ["Corrientes", "W"],
      ["Córdoba", "X"],
      ["Jujuy", "Y"],
      ["Santa Cruz", "Z"],
    ] as const
  ).map(([nombre, letra]) => [claveProvincia(nombre), letra]),
);

export const letraProvincia = (clave: string): string | null => LETRA_PROVINCIA[clave] ?? null;

/** Nombre que ve el comprador, por servicio. Un servicio desconocido usa el que manda Correo. */
const NOMBRE_SERVICIO: Record<string, string> = { CP: "Correo Argentino Clásico" };

type Json = Record<string, unknown>;
const objeto = (v: unknown): Json | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : null);
const texto = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : typeof v === "number" ? String(v) : "");
const dias = (v: unknown): number | null => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isInteger(n) && n >= 0 && n < 100 ? n : null;
};

/** Respuesta de `/rates` → tarifas. Una fila que no se entiende se descarta (nunca un precio inventado). */
export function leerTarifas(cuerpo: unknown): Tarifa[] {
  const c = objeto(cuerpo);
  if (!Array.isArray(c?.rates)) return [];
  const validoHasta = typeof c.validTo === "string" && Number.isFinite(Date.parse(c.validTo)) ? c.validTo : null;
  return c.rates.flatMap((fila): Tarifa[] => {
    const r = objeto(fila);
    const precio = Number(r?.price);
    const servicio = texto(r?.productType);
    const entrega = r?.deliveredType === "D" ? "domicilio" : r?.deliveredType === "S" ? "sucursal" : null;
    if (!r || !servicio || !entrega || !Number.isFinite(precio) || precio <= 0) return [];
    return [
      {
        servicio,
        entrega,
        nombre: NOMBRE_SERVICIO[servicio] ?? (texto(r.productName) || "Correo Argentino"),
        precio,
        diasMin: dias(r.deliveryTimeMin),
        diasMax: dias(r.deliveryTimeMax),
        validoHasta,
      },
    ];
  });
}

/** Respuesta de `/agencies` → sucursales activas donde se puede retirar, por ciudad y nombre. */
export function leerSucursales(cuerpo: unknown): SucursalTransportista[] {
  if (!Array.isArray(cuerpo)) return [];
  return cuerpo
    .flatMap((fila): SucursalTransportista[] => {
      const a = objeto(fila);
      const d = objeto(objeto(a?.location)?.address);
      const codigo = texto(a?.code);
      const nombre = texto(a?.name);
      if (!a || !d || !codigo || !nombre) return [];
      if (a.status !== undefined && a.status !== "ACTIVE") return [];
      if (objeto(a.services)?.pickupAvailability === false) return [];
      const ciudad = texto(d.locality) || texto(d.city);
      return [{ codigo, nombre, direccion: `${texto(d.streetName)} ${texto(d.streetNumber)}`.trim(), ciudad, cp: cp4(d.postalCode) }];
    })
    .sort((a, b) => a.ciudad.localeCompare(b.ciudad, "es") || a.nombre.localeCompare(b.nombre, "es"));
}

/** Cuerpo de `/shipping/import`. A sucursal no lleva dirección: manda el código. */
export function cuerpoImportar(customerId: string, e: EnvioACrear): Json {
  const aDomicilio = e.entrega === "domicilio";
  const provincia = letraProvincia(e.direccion.provincia);
  if (aDomicilio && !provincia) throw new ErrorTransportista("rechazo", "La provincia de entrega no es válida.");
  return {
    customerId,
    extOrderId: e.referencia,
    orderNumber: e.numeroPedido,
    // Todo null: Correo usa el remitente de la cuenta.
    sender: {
      name: null,
      phone: null,
      cellPhone: null,
      email: null,
      originAddress: { streetName: null, streetNumber: null, floor: null, apartment: null, city: null, provinceCode: null, postalCode: null },
    },
    recipient: { name: e.destinatario.nombre, phone: "", cellPhone: e.destinatario.telefono, email: e.destinatario.email },
    shipping: {
      deliveryType: aDomicilio ? "D" : "S",
      agency: aDomicilio ? null : e.sucursal,
      address: aDomicilio
        ? {
            streetName: e.direccion.calle,
            streetNumber: e.direccion.altura,
            floor: e.direccion.piso.slice(0, 3),
            apartment: e.direccion.depto.slice(0, 3),
            city: e.direccion.ciudad,
            provinceCode: provincia,
            postalCode: e.direccion.cp,
          }
        : { streetName: null, streetNumber: null, floor: null, apartment: null, city: null, provinceCode: null, postalCode: null },
      productType: e.servicio,
      weight: e.bulto.pesoG,
      declaredValue: e.valorDeclarado,
      height: e.bulto.altoCm,
      length: e.bulto.largoCm,
      width: e.bulto.anchoCm,
    },
  };
}

/** Respuesta de `/shipping/tracking` → eventos. Tira si Correo informa un error (número inexistente). */
export function leerEventos(cuerpo: unknown): EventoEnvio[] {
  const uno = Array.isArray(cuerpo) ? objeto(cuerpo[0]) : objeto(cuerpo);
  if (!uno) throw new ErrorTransportista("sin_respuesta", "Respuesta ilegible.");
  if (typeof uno.error === "string") throw new ErrorTransportista("rechazo", texto(uno.error).slice(0, 200));
  if (!Array.isArray(uno.events)) return [];
  return uno.events.flatMap((fila): EventoEnvio[] => {
    const e = objeto(fila);
    const evento = [texto(e?.event), texto(e?.status)].filter(Boolean).join(" · ");
    return evento ? [{ fecha: texto(e?.date), evento, lugar: texto(e?.branch) }] : [];
  });
}

export type GetConCuerpo = (
  url: string,
  a: { token: string; cuerpo: string; signal: AbortSignal },
) => Promise<{ status: number; texto: string }>;

/** GET con cuerpo JSON por `node:https` (no sigue redirecciones). Respuesta acotada a 1 MB. */
const getConCuerpo: GetConCuerpo = (url, { token, cuerpo, signal }) =>
  new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "GET",
        signal,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(cuerpo),
        },
      },
      (res) => {
        const partes: Buffer[] = [];
        let largo = 0;
        res.on("data", (p: Buffer) => {
          largo += p.length;
          if (largo > 1_000_000) req.destroy(new Error("respuesta demasiado grande"));
          else partes.push(p);
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, texto: Buffer.concat(partes).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end(cuerpo);
  });

export function correoArgentino(cred: CredencialesCorreo, deps: DepsCorreo & { getConCuerpo?: GetConCuerpo } = {}): ProveedorEnvio {
  const base = () => {
    if (!correoConfigurado(cred)) throw new ErrorTransportista("credenciales", "Faltan credenciales.");
    return BASES_CORREO[cred.entorno!];
  };

  /** Una llamada a la API con su tiempo máximo TOTAL (token incluido). Devuelve el JSON de un 2xx. */
  async function pedir(operacion: string, timeoutMs: number, hacer: (token: string, signal: AbortSignal) => Promise<Response>): Promise<unknown> {
    const signal = AbortSignal.timeout(timeoutMs);
    let res: Response;
    let cuerpo: unknown;
    try {
      res = await conTokenCorreo(cred, (t) => hacer(t, signal), deps, signal);
      cuerpo = await res.json().catch((err: unknown) => {
        if (signal.aborted) throw err;
        return null;
      });
    } catch (err) {
      if (err instanceof ErrorTransportista) throw err;
      console.error(`[envios] correo-argentino cuenta=${cred.cuentaId} ${operacion} sin respuesta:`, (err as Error)?.name ?? "error");
      throw new ErrorTransportista("sin_respuesta", "Correo Argentino no respondió.");
    }
    if (res.ok) return cuerpo;
    console.error(`[envios] correo-argentino cuenta=${cred.cuentaId} ${operacion} respondió ${res.status}`);
    if (res.status >= 500) throw new ErrorTransportista("sin_respuesta", "Correo Argentino no respondió.");
    const mensaje = texto(objeto(cuerpo)?.message).slice(0, 200) || `Correo Argentino respondió ${res.status}.`;
    throw new ErrorTransportista(/ya fue importada/i.test(mensaje) ? "duplicado" : "rechazo", mensaje);
  }

  const postear = (ruta: string, cuerpo: Json) => (token: string, signal: AbortSignal) =>
    (deps.fetch ?? fetch)(`${base()}${ruta}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(cuerpo),
      redirect: "error",
      signal,
    });

  return {
    configurado: () => correoConfigurado(cred),

    async cotizar({ cpOrigen, cpDestino, bulto }) {
      base();
      return leerTarifas(
        await pedir(
          "cotizar",
          TIMEOUT_COTIZAR_MS,
          postear("/rates", {
            customerId: cred.customerId,
            postalCodeOrigin: cpOrigen,
            postalCodeDestination: cpDestino,
            dimensions: { weight: bulto.pesoG, height: bulto.altoCm, width: bulto.anchoCm, length: bulto.largoCm },
          }),
        ),
      );
    },

    async sucursales(provinciaClave) {
      const letra = letraProvincia(provinciaClave);
      if (!letra) return [];
      const url = `${base()}/agencies?${new URLSearchParams({ customerId: cred.customerId!, provinceCode: letra, services: "pickup_availability" })}`;
      return leerSucursales(
        await pedir("sucursales", TIMEOUT_SUCURSALES_MS, (token, signal) =>
          (deps.fetch ?? fetch)(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, redirect: "error", signal }),
        ),
      );
    },

    async crearEnvio(e) {
      base();
      const cuerpo = objeto(await pedir("cargar", TIMEOUT_CARGAR_MS, postear("/shipping/import", cuerpoImportar(cred.customerId!, e))));
      if (cuerpo?.createdAt) return { tracking: null };
      // Un 200 sin la fecha: si trae un mensaje es un rechazo; si no, no se sabe si entró.
      const mensaje = texto(cuerpo?.message ?? cuerpo?.error).slice(0, 200);
      if (!mensaje) throw new ErrorTransportista("sin_respuesta", "Correo Argentino respondió sin confirmar la carga.");
      throw new ErrorTransportista(/ya fue importada/i.test(mensaje) ? "duplicado" : "rechazo", mensaje);
    },

    async seguimiento(tracking) {
      const url = `${base()}/shipping/tracking`;
      const signal = AbortSignal.timeout(TIMEOUT_CARGAR_MS);
      let res: { status: number; texto: string };
      try {
        res = await conTokenCorreo(
          cred,
          (token) => (deps.getConCuerpo ?? getConCuerpo)(url, { token, cuerpo: JSON.stringify({ shippingId: tracking }), signal }),
          deps,
          signal,
        );
      } catch (err) {
        if (err instanceof ErrorTransportista) throw err;
        throw new ErrorTransportista("sin_respuesta", "Correo Argentino no respondió.");
      }
      if (res.status !== 200) throw new ErrorTransportista(res.status >= 500 ? "sin_respuesta" : "rechazo", `Correo Argentino respondió ${res.status}.`);
      let cuerpo: unknown = null;
      try {
        cuerpo = JSON.parse(res.texto);
      } catch {
        // Cuerpo ilegible: `leerEventos(null)` lo informa como sin respuesta.
      }
      return leerEventos(cuerpo);
    },
  };
}
