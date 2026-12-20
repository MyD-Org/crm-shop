"use client"

import { useState } from "react"
import { Button, Checkbox, Field, Input, SegmentedControl, Switch } from "@myd-org/ui"
import { validarReglaGratis, type ReglaGratisDto, type TipoDestinoGratis } from "@/lib/envio-gratis-validacion"
import { PROVINCIAS, claveProvincia } from "@/lib/provincias"
import { payloadDeForm, textoMinimoDeForm, type FormReglaGratis } from "./envio-gratis-form"
import { LocalidadesAtendidasEditor } from "./LocalidadesAtendidasEditor"

// Alta y edición de una regla de envío gratis (change `envio-gratis-por-zona`, R1): nombre, activa,
// mínimo (sin impuestos) y destinos de un solo tipo: todo el país, provincias o localidades (con sus
// abreviaturas). Valida con la misma función que el servidor; los destinos repetidos entre reglas los
// confirma el servidor (409).

type Errores = Record<string, string>

const OPCIONES_TIPO = [
  { value: "localidad", label: "Localidades" },
  { value: "provincia", label: "Provincias" },
  { value: "pais", label: "Todo el país" },
]

const OPCIONES_MINIMO = [
  { value: "sin_minimo", label: "Sin mínimo" },
  { value: "desde", label: "Desde $" },
]

export function ReglaEnvioGratisEditor({
  id,
  inicial,
  onGuardada,
  onCancelar,
}: {
  /** null = regla nueva. */
  id: string | null
  inicial: FormReglaGratis
  onGuardada: (r: ReglaGratisDto, propagado: boolean) => void
  onCancelar: () => void
}) {
  const [form, setForm] = useState<FormReglaGratis>(inicial)
  const [errores, setErrores] = useState<Errores>({})
  const [guardando, setGuardando] = useState(false)

  const cambiar = <K extends keyof FormReglaGratis>(campo: K, valor: FormReglaGratis[K]) => {
    setForm((f) => ({ ...f, [campo]: valor }))
    setErrores((e) => ({ ...e, [campo === "provincias" || campo === "localidades" || campo === "tipo" ? "destinos" : campo]: "", general: "" }))
  }

  const alternarProvincia = (clave: string, marcada: boolean) => {
    const set = new Set(form.provincias)
    if (marcada) set.add(clave)
    else set.delete(clave)
    cambiar("provincias", [...set])
  }

  async function guardar() {
    const cuerpo = payloadDeForm(form)
    const v = validarReglaGratis(cuerpo, [])
    if (!v.ok) {
      setErrores({ [v.campo]: v.error })
      return
    }
    setGuardando(true)
    try {
      const res = await fetch(id ? `/api/admin/envios/gratis/${id}` : "/api/admin/envios/gratis", {
        method: id ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(cuerpo),
      })
      const json = (await res.json().catch(() => null)) as { error?: string; campo?: string; propagado?: boolean; regla?: ReglaGratisDto } | null
      if (!res.ok || !json?.regla) {
        const campo = json?.campo && ["nombre", "minimo", "destinos"].includes(json.campo) ? json.campo : "general"
        setErrores({ [campo]: json?.error ?? "No pudimos guardar la regla. Inténtelo nuevamente." })
        return
      }
      onGuardada(json.regla, json.propagado === true)
    } catch {
      setErrores({ general: "Error de conexión. Inténtelo nuevamente." })
    } finally {
      setGuardando(false)
    }
  }

  const minimoTexto = textoMinimoDeForm(form)

  return (
    <div className="flex flex-col gap-4">
      {errores.general && (
        <p className="text-sm" role="alert" style={{ color: "var(--red)" }}>
          {errores.general}
        </p>
      )}

      <Field label="Nombre de la regla" hint="Para identificarla en esta lista, por ejemplo: Mar del Plata." error={errores.nombre}>
        <Input value={form.nombre} maxLength={60} onChange={(e) => cambiar("nombre", e.target.value)} aria-invalid={Boolean(errores.nombre)} />
      </Field>

      <Switch
        id="regla-gratis-activa"
        checked={form.activo}
        onCheckedChange={(v) => cambiar("activo", v)}
        label={form.activo ? "Activa: rige para los pedidos nuevos" : "Inactiva: no se aplica"}
      />

      <Field label="Dónde es gratis" error={errores.destinos}>
        <div className="flex flex-col gap-3">
          <SegmentedControl
            ariaLabel="Tipo de destino"
            options={OPCIONES_TIPO}
            value={form.tipo}
            onValueChange={(v) => cambiar("tipo", v as TipoDestinoGratis)}
          />

          {form.tipo === "pais" && (
            <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
              El envío es gratis en todo el país, salvo donde otra regla de provincia o de localidad defina otra cosa.
            </p>
          )}

          {form.tipo === "provincia" && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" role="group" aria-label="Provincias con envío gratis">
              {PROVINCIAS.map((p) => {
                const clave = claveProvincia(p)
                const idCheck = `regla-gratis-prov-${clave}`
                return (
                  <label key={clave} htmlFor={idCheck} className="flex cursor-pointer items-center gap-2 text-sm" style={{ color: "var(--ink)" }}>
                    <Checkbox id={idCheck} checked={form.provincias.includes(clave)} onCheckedChange={(v) => alternarProvincia(clave, v)} />
                    {p}
                  </label>
                )
              })}
            </div>
          )}

          {form.tipo === "localidad" && (
            <LocalidadesAtendidasEditor
              localidades={form.localidades}
              etiquetaAgregar="Agregar localidad"
              ayuda={
                <>
                  Si una localidad tiene su propia regla, rige ésa aunque la compra no llegue a su mínimo. Con una regla por localidad, el Envío
                  rápido también es gratis al alcanzar el mínimo. Las abreviaturas (por ejemplo «mdp») se reconocen cuando el cliente las escribe.
                </>
              }
              onChange={(ls) =>
                cambiar(
                  "localidades",
                  ls.map((l) => ({ ...l, provinciaClave: form.localidades.find((x) => x.georefId === l.georefId)?.provinciaClave ?? null })),
                )
              }
            />
          )}
        </div>
      </Field>

      <Field label="Monto mínimo de compra" hint="Sin impuestos. Con «Sin mínimo» el envío es gratis en cualquier compra." error={errores.minimo}>
        <div className="flex flex-col gap-2">
          <SegmentedControl
            ariaLabel="Monto mínimo para el envío gratis"
            options={OPCIONES_MINIMO}
            value={form.minimoModo}
            onValueChange={(v) => cambiar("minimoModo", v as FormReglaGratis["minimoModo"])}
          />
          {form.minimoModo === "desde" && (
            <Input
              inputMode="decimal"
              placeholder="82644,63"
              aria-label="Monto mínimo sin impuestos"
              value={form.minimo}
              onChange={(e) => cambiar("minimo", e.target.value)}
              aria-invalid={Boolean(errores.minimo)}
            />
          )}
          {minimoTexto && (
            <p className="text-xs" style={{ color: "var(--ink-soft)" }} aria-live="polite">
              {minimoTexto}
            </p>
          )}
        </div>
      </Field>

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void guardar()} disabled={guardando}>
          {guardando ? "Guardando…" : "Guardar regla"}
        </Button>
        <Button variant="ghost" onClick={onCancelar} disabled={guardando}>
          Cancelar
        </Button>
      </div>
    </div>
  )
}
