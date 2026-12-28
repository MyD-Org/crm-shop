"use client";

import { BarraFija } from "@/components/checkout/BarraFija";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Field, Input, Select, Stepper } from "@myd-org/ui";
import { DireccionAutocomplete } from "./DireccionAutocomplete";
import {
  CONDICION_IVA_LABEL,
  PAIS_DEFAULT,
  PAIS_LABEL,
  TIPO_DOC_LABEL,
  TIPOS_DOC_POR_PAIS,
  domicilioEnLinea,
  domicilioFiscalOpcional,
  formatearDoc,
  formatearDocAlEscribir,
  telefonoValido,
  validarFacturacion,
  type CondicionIva,
  type DatosFacturacion,
  type Pais,
  type TipoDoc,
} from "@/lib/facturacion";
import { PROVINCIAS_AR, provinciaCanonica } from "@/lib/provincias";
import { telefonosParaMostrar, type TelefonosContacto } from "@/lib/contacto-alegra";
import { useRegistro } from "@/components/MarcaProvider";

const OPCIONES_PROVINCIA = PROVINCIAS_AR.map((p) => ({ label: p, value: p }));

/**
 * Datos de facturación del comprador.
 *
 * Editables a propósito, y no hay contradicción con la vinculación: acá el CUIT
 * es un dato del comprobante ("emitíme la factura a este número"), no un
 * reclamo de identidad. No otorga precios ni cuenta corriente.
 *
 * Cuando el usuario vinculó su cuenta, Alegra pasa a ser la fuente de verdad y
 * esto se muestra en solo lectura (`bloqueado`).
 */

export interface PerfilFacturacionUI {
  pais?: string | null;
  /** Null en una fila "sólo teléfono" (vinculado sin perfil, migración 0009). */
  tipoDoc: string | null;
  nroDoc: string | null;
  razonSocial: string | null;
  condicionIva: string | null;
  domicilioCalle?: string | null;
  domicilioCiudad?: string | null;
  domicilioProvincia?: string | null;
  domicilioCp?: string | null;
  telefono?: string | null;
  coincideConAlegra?: string | null;
}

const CONDICION_IVA_OPTIONS = (Object.keys(CONDICION_IVA_LABEL) as CondicionIva[]).map((c) => ({
  label: CONDICION_IVA_LABEL[c],
  value: c,
}));

const PAIS_OPTIONS = (Object.keys(PAIS_LABEL) as Pais[]).map((p) => ({
  label: PAIS_LABEL[p],
  value: p,
}));

/** Ejemplo de cada documento, con la puntuación con la que la gente lo escribe. */
const PLACEHOLDER_DOC: Record<TipoDoc, string> = {
  CUIT: "30-71234567-8",
  CUIL: "20-12345678-6",
  DNI: "27123456",
  CPF: "123.456.789-09",
  CNPJ: "12.345.678/0001-95",
  CI: "4123456",
  RUC: "80012345-6",
};

const SELECT_CLASS =
  "border-[1.5px] border-border-strong focus-visible:border-primary focus-visible:ring-0";

/**
 * Modo por pasos (checkout, primera vez): los mismos campos repartidos en dos
 * tandas para que no parezca tanto de una. Cada paso valida sólo sus campos con
 * `validarFacturacion`; el guardado final revalida todo.
 */
const PASOS = [
  {
    // Con el trato de la marca: se resuelve al dibujar (`etiquetaPaso`).
    label: "datos",
    campos: ["pais", "condicionIva", "razonSocial", "telefono", "tipoDoc", "nroDoc"],
  },
  {
    label: "Domicilio",
    campos: ["domicilioCalle", "domicilioCiudad", "domicilioProvincia", "domicilioCp"],
  },
] as const;

/** Primer paso con algún error, o -1. */
function pasoConError(errores: Record<string, string>): number {
  return PASOS.findIndex((p) => p.campos.some((c) => errores[c]));
}

const VACIO: DatosFacturacion = {
  pais: PAIS_DEFAULT,
  // DNI para acompañar el default de abajo: un consumidor final factura con
  // DNI. Dejarlo en CUIT obligaría a cambiar dos campos en vez de ninguno.
  tipoDoc: "DNI",
  nroDoc: "",
  razonSocial: "",
  // Consumidor final por defecto: es el caso más frecuente y el que menos
  // datos exige. Un responsable inscripto sabe que tiene que cambiarlo; un
  // particular no tendría por qué saber qué significa la opción de al lado.
  condicionIva: "consumidor_final",
  domicilioCalle: "",
  domicilioCiudad: "",
  domicilioProvincia: "",
  domicilioCp: "",
  telefono: "",
};

/** Sin perfil guardado arranca vacío, salvo el nombre: el de la cuenta (el
 *  de Google, si entró con Google) como sugerencia editable. */
function desdePerfil(p: PerfilFacturacionUI | null, nombreSugerido?: string): DatosFacturacion {
  if (!p) return { ...VACIO, razonSocial: nombreSugerido?.trim() ?? "" };
  return {
    // Los perfiles anteriores al campo son todos argentinos.
    pais: (p.pais as Pais) ?? PAIS_DEFAULT,
    tipoDoc: (p.tipoDoc as TipoDoc) ?? "CUIT",
    // Se guarda sin guiones; se muestra como se escribe.
    nroDoc: formatearDocAlEscribir((p.tipoDoc as TipoDoc) ?? "CUIT", p.nroDoc ?? "", {
      alSalir: true,
    }),
    razonSocial: p.razonSocial ?? "",
    condicionIva: (p.condicionIva as CondicionIva) ?? "consumidor_final",
    domicilioCalle: p.domicilioCalle ?? "",
    domicilioCiudad: p.domicilioCiudad ?? "",
    domicilioProvincia: p.domicilioProvincia ?? "",
    domicilioCp: p.domicilioCp ?? "",
    telefono: p.telefono ?? "",
  };
}

export function FacturacionForm({
  perfil,
  nombreSugerido,
  bloqueado,
  telefonosCuenta,
  onGuardado,
  pasos = false,
  pasoInicial = 0,
  onPaso,
  onCambio,
  extraDomicilio,
  antesDeGuardar,
  textoGuardar,
  ocupado = false,
  barraFija = false,
  totalBarraFija,
  entrega,
}: {
  perfil: PerfilFacturacionUI | null;
  /** Precarga "Nombre y apellido" cuando todavía no hay perfil guardado. */
  nombreSugerido?: string;
  /** Vinculado a Alegra: los datos los manda el sistema, no el cliente. */
  bloqueado?: boolean;
  /**
   * Vinculado: los teléfonos de su contacto en Alegra (espejo). Con alguno
   * cargado se muestran en lectura, como el resto; sin ninguno, se ofrece el
   * editor del teléfono de contacto de siempre.
   */
  telefonosCuenta?: TelefonosContacto | null;
  /** Recibe lo guardado: el checkout precarga con eso su nombre y teléfono. */
  onGuardado?: (datos: DatosFacturacion) => void;
  /**
   * Checkout: de a un paso por vez, y el teléfono en el primer paso y
   * obligatorio (el pedido lo exige). Mientras se ve, el checkout no muestra
   * su propia sección Datos de contacto.
   */
  pasos?: boolean;
  /** Con qué paso arranca (el checkout vuelve desde Pago directo al domicilio). */
  pasoInicial?: number;
  /** Con él, el paso lo muestra quien lo usa (el Stepper del checkout) y no el formulario. */
  onPaso?: (paso: number) => void;
  /** Cada cambio del formulario (el checkout usa el domicilio fiscal para el envío). */
  onCambio?: (datos: DatosFacturacion) => void;
  /** Se muestra debajo del domicilio, en el último paso (la entrega del checkout). */
  extraDomicilio?: ReactNode;
  /** Validación de `extraDomicilio`: false frena el guardado. */
  antesDeGuardar?: () => boolean;
  /** Texto del botón final por pasos (el checkout de un pedido a confirmar guarda y confirma). */
  textoGuardar?: string;
  /** Quien lo usa está ocupado con lo que sigue al guardado (el pedido se está enviando). */
  ocupado?: boolean;
  /** Por pasos (checkout): en el celular el botón que sigue va en una barra fija abajo, con el total. */
  barraFija?: boolean;
  totalBarraFija?: number;
  /**
   * La entrega elegida en el checkout. Sin ella (Mis datos) el perfil no tiene entrega. Decide si
   * el domicilio fiscal es opcional (`domicilioFiscalOpcional`): consumidor final que retira.
   */
  entrega?: "retiro" | "envio";
}) {
  const r = useRegistro();
  const [form, setForm] = useState<DatosFacturacion>(desdePerfil(perfil, nombreSugerido));
  /**
   * ¿Hay una dirección ya resuelta? Controla si se muestran ciudad, provincia
   * y CP, que arrancan ocultos: primero una sola línea, y el resto aparece
   * cargado cuando el usuario elige una sugerencia.
   *
   * Arranca en `true` si el perfil ya traía ciudad — quien vuelve a la página
   * tiene que ver sus datos, no un formulario que parece vacío.
   */
  const [direccionResuelta, setDireccionResuelta] = useState(
    Boolean(perfil?.domicilioCiudad),
  );
  /**
   * El usuario eligió cargar la dirección a mano.
   *
   * Va aparte de `direccionResuelta` porque cambia una regla: en modo
   * automático, seguir escribiendo la calle invalida lo resuelto y esconde los
   * campos derivados. En modo manual eso sería absurdo — pidió escribirlos él,
   * y verlos desaparecer mientras tipea la calle es desconcertante.
   */
  const [modoManual, setModoManual] = useState(false);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(false);
  const [exito, setExito] = useState(false);
  const [errorGeneral, setErrorGeneral] = useState("");
  const [paso, setPasoInterno] = useState(pasoInicial);
  // Quien lo usa puede mover el paso desde afuera (el "← Volver" de arriba del checkout).
  const [pasoInicialPrevio, setPasoInicialPrevio] = useState(pasoInicial);
  if (pasoInicial !== pasoInicialPrevio) {
    setPasoInicialPrevio(pasoInicial);
    setPasoInterno(pasoInicial);
    setErrores({});
  }
  useEffect(() => {
    onCambio?.(form);
  }, [form, onCambio]);
  function setPaso(i: number) {
    setPasoInterno(i);
    onPaso?.(i);
  }

  function set<K extends keyof DatosFacturacion>(k: K, v: DatosFacturacion[K]) {
    setForm((f) => ({ ...f, [k]: v }));
    setErrores((e) => ({ ...e, [k]: "" }));
  }

  const esArgentina = form.pais === "AR";
  // En Argentina, consumidor final es el único que puede facturar con DNI:
  // monotributo y responsable inscripto solo ven CUIT. Afuera no hay condición
  // frente al IVA y se ofrecen los dos documentos del país.
  const tiposDoc =
    esArgentina && form.condicionIva !== "consumidor_final"
      ? TIPOS_DOC_POR_PAIS.AR.slice(0, 1)
      : TIPOS_DOC_POR_PAIS[form.pais];
  const esPersona = esArgentina && form.condicionIva === "consumidor_final";

  /** Cambia el tipo y reacomoda lo ya escrito a la forma del documento nuevo. */
  function cambiarTipoDoc(tipoDoc: TipoDoc) {
    setForm((f) => ({
      ...f,
      tipoDoc,
      nroDoc: formatearDocAlEscribir(tipoDoc, f.nroDoc, { alSalir: true }),
    }));
    setErrores((e) => ({ ...e, tipoDoc: "", nroDoc: "" }));
  }

  function cambiarPais(pais: Pais) {
    const argentina = pais === "AR";
    setForm((f) => ({
      ...f,
      pais,
      // El documento de un país no sirve en otro: se arranca de cero con el de
      // persona, que es el caso más frecuente, en vez de dejar un número que
      // seguro no valida.
      tipoDoc: argentina ? "DNI" : TIPOS_DOC_POR_PAIS[pais][1],
      nroDoc: "",
      condicionIva: "consumidor_final",
    }));
    setErrores((e) => ({ ...e, pais: "", tipoDoc: "", nroDoc: "", condicionIva: "" }));
  }

  const domicilioOpcional = domicilioFiscalOpcional(form.condicionIva, entrega);

  function siguiente() {
    const errs = validarFacturacion(form, r, { domicilioOpcional });
    if (paso === 0 && !form.telefono?.trim()) {
      errs.telefono = r("Ingrese un teléfono, con código de área.", "Ingresá un teléfono, con código de área.");
    }
    const delPaso = Object.fromEntries(
      Object.entries(errs).filter(([k]) => (PASOS[paso].campos as readonly string[]).includes(k)),
    );
    setErrores(delPaso);
    if (Object.keys(delPaso).length === 0) setPaso(paso + 1);
  }

  async function guardar() {
    const errs = validarFacturacion(form, r, { domicilioOpcional });
    if (pasos && !form.telefono?.trim()) {
      errs.telefono = r("Ingrese un teléfono, con código de área.", "Ingresá un teléfono, con código de área.");
    }
    const extraOk = antesDeGuardar?.() ?? true;
    setErrores(errs);
    if (Object.keys(errs).length > 0 || !extraOk) {
      const i = pasoConError(errs);
      if (pasos && i >= 0) setPaso(i);
      return;
    }

    setGuardando(true);
    setErrorGeneral("");
    try {
      const res = await fetch("/api/mi-cuenta/facturacion", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrores(json?.errores ?? {});
        setErrorGeneral(json?.error ?? r("No pudimos guardar sus datos.", "No pudimos guardar tus datos."));
        if (pasos && json?.errores) {
          const i = pasoConError(json.errores);
          if (i >= 0) setPaso(i);
        }
        return;
      }
      setExito(true);
      setTimeout(() => setExito(false), 3000);
      onGuardado?.(form);
    } catch {
      setErrorGeneral(r("No pudimos conectarnos. Revise su conexión.", "No pudimos conectarnos. Revisá tu conexión."));
    } finally {
      setGuardando(false);
    }
  }

  if (bloqueado) {
    const telefonosDeCuenta = telefonosParaMostrar(telefonosCuenta);
    return (
      <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Dato label="Razón social" value={form.razonSocial || "—"} />
        <Dato
          label={TIPO_DOC_LABEL[form.tipoDoc] ?? form.tipoDoc}
          // El número tal como está en la cuenta (sin la máscara del formulario,
          // que recortaría un documento de largo inesperado).
          value={formatearDoc(form.tipoDoc, perfil?.nroDoc ?? form.nroDoc) || "—"}
        />
        <Dato label="País" value={PAIS_LABEL[form.pais] ?? "—"} />
        {esArgentina && (
          <Dato
            label="Condición IVA"
            value={CONDICION_IVA_LABEL[form.condicionIva] ?? (perfil?.condicionIva || "—")}
          />
        )}
        <Dato label="Domicilio fiscal" value={domicilioEnLinea(form) || "—"} />
        {telefonosDeCuenta.map((t) => (
          <Dato key={t.label} label={t.label} value={t.valor} />
        ))}
      </dl>
      {/*
        Con teléfonos en Alegra, también vienen de su cuenta (se precargan en
        el checkout, donde puede cambiarlos para una compra). Sin ninguno, el
        teléfono de contacto es editable: la razón social y el CUIT los manda
        Alegra, pero a quién llamar por un pedido lo decide el cliente.
      */}
      {perfil && telefonosDeCuenta.length === 0 && (
        <TelefonoContactoForm
          inicial={form.telefono ?? ""}
          onGuardado={() => onGuardado?.(form)}
        />
      )}
      </div>
    );
  }

  /** Sin modo por pasos se ve todo; con él, sólo el paso actual. */
  const ver = (i: number) => !pasos || paso === i;
  const ultimo = PASOS.length - 1;

  return (
    <div className="flex flex-col gap-4">
      {pasos && !onPaso && (
        <Stepper
          ariaLabel="Pasos de los datos de facturación"
          size="sm"
          steps={PASOS.map((p, i) => ({
            label: p.label === "datos" ? r("Sus datos", "Tus datos") : p.label,
            state: i < paso ? "done" : i === paso ? "current" : "pending",
          }))}
          stateLabels={{ done: "completo", current: "paso actual", pending: "pendiente" }}
          className="mb-2"
        />
      )}
      {exito && (
        <div className="rounded-lg bg-success/10 px-4 py-3 text-sm font-medium text-success">
          Datos de facturación guardados.
        </div>
      )}
      {errorGeneral && (
        <div className="rounded-lg bg-danger/5 px-4 py-3 text-sm font-medium text-danger">
          {errorGeneral}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {ver(0) && (
        <>
        <Field label="País" error={errores.pais}>
          <Select
            options={PAIS_OPTIONS}
            value={form.pais}
            onValueChange={(v) => cambiarPais(v as Pais)}
            className={SELECT_CLASS}
          />
        </Field>

        {/* La condición frente al IVA es un concepto argentino: afuera no se pregunta. */}
        {esArgentina && (
          <Field label="Condición frente al IVA" error={errores.condicionIva}>
            <Select
              options={CONDICION_IVA_OPTIONS}
              value={form.condicionIva}
              onValueChange={(v) => {
                const c = v as CondicionIva;
                set("condicionIva", c);
                // Monotributo y RI no pueden facturar con DNI: se fuerza CUIT
                // acá y no al validar, para que el formulario no muestre una
                // opción que después va a rechazar.
                if (c !== "consumidor_final") cambiarTipoDoc("CUIT");
              }}
              className={SELECT_CLASS}
            />
          </Field>
        )}

        <Field
          label={
            !esArgentina
              ? "Nombre y apellido o razón social"
              : esPersona
                ? "Nombre y apellido"
                : "Razón social"
          }
          error={errores.razonSocial}
          // En Argentina la fila de arriba ya está completa (país + condición).
          // Por pasos, comparte la fila con el teléfono.
          className={esArgentina && !pasos ? "sm:col-span-2" : undefined}
        >
          <Input
            value={form.razonSocial}
            onChange={(e) => set("razonSocial", e.target.value)}
            // Indicación y no un ejemplo: un nombre o una razón social inventados
            // pueden coincidir con alguien real.
            placeholder={
              esArgentina && !esPersona
                ? "Como figura en la constancia de inscripción"
                : "Como figura en el documento"
            }
          />
        </Field>
        {pasos && (
          <Field
            label="Teléfono"
            hint="Para coordinar el pedido. Queda guardado para las próximas compras."
            error={errores.telefono}
          >
            <Input
              type="tel"
              value={form.telefono ?? ""}
              onChange={(e) => set("telefono", e.target.value)}
              placeholder="Código de área y número"
            />
          </Field>
        )}
        </>
        )}

        {ver(0) && (
        <>
        <Field label="Tipo de documento" error={errores.tipoDoc}>
          <Select
            options={tiposDoc.map((t) => ({ label: TIPO_DOC_LABEL[t], value: t }))}
            value={form.tipoDoc}
            onValueChange={(v) => cambiarTipoDoc(v as TipoDoc)}
            disabled={tiposDoc.length === 1}
            className={SELECT_CLASS}
          />
        </Field>

        <Field label={`Número de ${TIPO_DOC_LABEL[form.tipoDoc]}`} error={errores.nroDoc}>
          <Input
            value={form.nroDoc}
            // Los guiones y puntos se ponen solos. El del RUC recién al salir
            // del campo: su número no tiene largo fijo.
            onChange={(e) => set("nroDoc", formatearDocAlEscribir(form.tipoDoc, e.target.value))}
            onBlur={() =>
              set("nroDoc", formatearDocAlEscribir(form.tipoDoc, form.nroDoc, { alSalir: true }))
            }
            placeholder={PLACEHOLDER_DOC[form.tipoDoc]}
            // El CNPJ nuevo trae letras: con teclado numérico no se podría tipear.
            inputMode={form.tipoDoc === "CNPJ" ? "text" : "numeric"}
          />
        </Field>
        </>
        )}

        {/*
          El domicilio se pide SIEMPRE, no solo a quien discrimina IVA.

          La regla de AFIP para factura B es por MONTO, no por condición fiscal:
          por debajo de cierto importe se puede emitir a "Consumidor Final" sin
          identificar a nadie, pero por encima hay que consignar nombre,
          documento **y domicilio**. Con un mínimo de $100.000 para envío
          gratis, acá superar ese umbral es lo normal, no la excepción.

          Obligatorio solo para quienes discriminan IVA (ver `validarFacturacion`):
          al consumidor final se le pide pero no se le bloquea la compra —
          frenarlo por un dato que en su caso puede no hacer falta es perder la
          venta.

          Ocupa las dos columnas: el desplegable de sugerencias necesita el
          ancho completo para que las direcciones largas no se corten.
        */}
        {ver(1) && (
        <div className="sm:col-span-2 flex flex-col gap-4">
            {/*
              Una sola línea al principio; ciudad, provincia y CP aparecen
              recién cuando hay una dirección resuelta y ya vienen cargados. Ese
              es el 90% del valor: son justo los campos que la gente deja mal o
              vacíos, y un CP equivocado en una factura es un problema.
            */}
            <DireccionAutocomplete
              label={domicilioOpcional ? "Domicilio fiscal (opcional)" : "Domicilio fiscal"}
              value={form.domicilioCalle ?? ""}
              onChange={(v) => {
                set("domicilioCalle", v);
                // Volver a escribir invalida lo resuelto y esconde los campos
                // derivados... salvo en modo manual, donde el usuario ya dijo
                // que los completa él.
                if (!modoManual) setDireccionResuelta(false);
              }}
              onSeleccionar={(s) => {
                setForm((f) => ({
                  ...f,
                  domicilioCalle: s.calle,
                  // Solo se pisa lo que la sugerencia realmente trae: si viene
                  // sin CP, se conserva el que el usuario ya había escrito.
                  domicilioCiudad: s.ciudad || f.domicilioCiudad,
                  // En Argentina, con el nombre de la lista (el desplegable).
                  domicilioProvincia:
                    (f.pais === "AR" ? provinciaCanonica(s.provincia) : s.provincia) ||
                    f.domicilioProvincia,
                  domicilioCp: s.cp || f.domicilioCp,
                }));
                // Elegir una sugerencia vuelve al modo automático: si antes
                // estaba a mano y ahora sí encontró su calle, que la ayuda
                // vuelva a funcionar.
                setModoManual(false);
                setDireccionResuelta(true);
              }}
              onCargarAMano={() => {
                setModoManual(true);
                setDireccionResuelta(true);
              }}
              suspendido={modoManual}
              pais={form.pais}
              // Vuelta del modo manual, como ayuda pegada al campo y no como un
              // botón suelto: sin esto `modoManual` nunca volvía a `false` (el
              // autocompletado suspendido no busca). El reset de lo ya resuelto
              // vive en DireccionAutocomplete, atado a `suspendido`.
              ayuda={
                modoManual ? (
                  <>
                    Está cargando la dirección a mano.{" "}
                    <button
                      type="button"
                      onClick={() => setModoManual(false)}
                      className="font-medium text-primary hover:underline"
                    >
                      Buscar sugerencias
                    </button>
                  </>
                ) : !direccionResuelta && (form.domicilioCalle ?? "").trim().length > 0 ? (
                  // Escape a mano. Nominatim no tiene todas las calles
                  // (probado: "tejedor puerto iguazu" devuelve cero). Un
                  // autocompletado nunca puede ser la única forma de entrar un
                  // dato obligatorio.
                  <>
                    {r("¿No aparece su dirección?", "¿No aparece tu dirección?")}{" "}
                    <button
                      type="button"
                      onClick={() => {
                        setModoManual(true);
                        setDireccionResuelta(true);
                      }}
                      className="font-medium text-primary hover:underline"
                    >
                      Cargarla a mano
                    </button>
                  </>
                ) : undefined
              }
              placeholder={r("Escriba la calle y el número…", "Escribí la calle y el número…")}
              error={errores.domicilioCalle}
            />

            {direccionResuelta && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="Ciudad" error={errores.domicilioCiudad}>
                  <Input
                    value={form.domicilioCiudad ?? ""}
                    onChange={(e) => set("domicilioCiudad", e.target.value)}
                    placeholder="Puerto Iguazú"
                  />
                </Field>
                <Field label="Provincia" error={errores.domicilioProvincia}>
                  {esArgentina ? (
                    <Select
                      options={OPCIONES_PROVINCIA}
                      value={provinciaCanonica(form.domicilioProvincia) ?? ""}
                      onValueChange={(v) => set("domicilioProvincia", v)}
                      placeholder="Seleccionar provincia"
                      className={SELECT_CLASS}
                    />
                  ) : (
                    <Input
                      value={form.domicilioProvincia ?? ""}
                      onChange={(e) => set("domicilioProvincia", e.target.value)}
                      placeholder="Misiones"
                    />
                  )}
                </Field>
                <Field label="Código postal">
                  <Input
                    value={form.domicilioCp ?? ""}
                    onChange={(e) => set("domicilioCp", e.target.value)}
                    placeholder="3370"
                    inputMode="numeric"
                  />
                </Field>
              </div>
            )}
            {pasos && extraDomicilio}
        </div>
        )}

        {/*
          Vive acá y no solo en el checkout para que se pida UNA vez: el
          checkout lo precarga desde el perfil. No es obligatorio para guardar
          los datos fiscales (no frena la factura), pero el pedido sí lo exige.
        */}
        {!pasos && (
        <Field
          label="Teléfono de contacto"
          hint="Se precarga al finalizar cada pedido."
          error={errores.telefono}
        >
          <Input
            type="tel"
            value={form.telefono ?? ""}
            onChange={(e) => set("telefono", e.target.value)}
            placeholder="Código de área y número"
          />
        </Field>
        )}
      </div>

      {pasos ? (
        <div className="flex items-center gap-3">
          {paso > 0 && (
            <Button
              variant="ghost"
              onClick={() => {
                setErrores({});
                setPaso(paso - 1);
              }}
              disabled={guardando}
              // Con barra fija, en el celular "Volver" va arriba del paso (lo pone el checkout).
              className={barraFija ? "hidden lg:inline-flex" : undefined}
            >
              Volver
            </Button>
          )}
          {(() => {
            const boton =
              paso < ultimo ? (
                <Button size={barraFija ? "lg" : undefined} className={barraFija ? "w-full lg:w-auto" : "ml-auto"} onClick={siguiente}>
                  Continuar
                </Button>
              ) : (
                <Button size={barraFija ? "lg" : undefined} className={barraFija ? "w-full lg:w-auto" : "ml-auto"} onClick={guardar} disabled={guardando || ocupado}>
                  {guardando ? "Guardando…" : (textoGuardar ?? (onPaso ? "Continuar" : "Guardar datos de facturación"))}
                </Button>
              );
            return barraFija ? (
              <div className="lg:ml-auto">
                <BarraFija total={totalBarraFija}>{boton}</BarraFija>
              </div>
            ) : (
              boton
            );
          })()}
        </div>
      ) : (
      <div>
        <Button onClick={guardar} disabled={guardando}>
          {guardando ? "Guardando…" : "Guardar datos de facturación"}
        </Button>
      </div>
      )}
    </div>
  );
}

function Dato({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-text">{value}</dd>
    </div>
  );
}

/**
 * Editor del teléfono solo. Se usa cuando el resto del perfil está en solo
 * lectura (cuenta vinculada): pega al PATCH, que no toca nada más.
 */
function TelefonoContactoForm({
  inicial,
  onGuardado,
}: {
  inicial: string;
  onGuardado?: () => void;
}) {
  const r = useRegistro();
  const [telefono, setTelefono] = useState(inicial);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [exito, setExito] = useState(false);

  async function guardar() {
    if (!telefonoValido(telefono)) {
      setError(r("Ingrese un teléfono válido, con código de área.", "Ingresá un teléfono válido, con código de área."));
      return;
    }
    setGuardando(true);
    setError("");
    try {
      const res = await fetch("/api/mi-cuenta/facturacion", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telefono }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.errores?.telefono ?? json?.error ?? "No pudimos guardar el teléfono.");
        return;
      }
      setExito(true);
      setTimeout(() => setExito(false), 3000);
      onGuardado?.();
    } catch {
      setError(r("No pudimos conectarnos. Revise su conexión.", "No pudimos conectarnos. Revisá tu conexión."));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {exito && (
        <div className="rounded-lg bg-success/10 px-4 py-3 text-sm font-medium text-success">
          Teléfono guardado.
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Teléfono de contacto"
          hint="Se precarga al finalizar cada pedido."
          error={error}
        >
          <Input
            type="tel"
            value={telefono}
            onChange={(e) => {
              setTelefono(e.target.value);
              setError("");
            }}
            placeholder="Código de área y número"
          />
        </Field>
      </div>
      <div>
        <Button onClick={guardar} disabled={guardando}>
          {guardando ? "Guardando…" : "Guardar teléfono"}
        </Button>
      </div>
    </div>
  );
}
