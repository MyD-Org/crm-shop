"use client"

import { useEffect, useState } from "react"
import { Button, Field, Input } from "@myd-org/ui"
import { textosDatosEnvio, type DatosEnvio } from "@/lib/catalogo-datos-envio"
import { api, ErrorApi } from "./tipos"

/**
 * Datos de envío del producto (`catalog_datos_envio`): peso y medidas de la unidad de venta embalada,
 * unidad mínima y unidades por caja master. Se cargan por script (Coresa) y se pueden corregir a
 * mano acá (PUT …/envio): un dato manual no se reemplaza con los del proveedor. Sólo en el admin:
 * la tienda no los muestra. Quien ve la ficha tiene la sección Catálogo, que es el permiso de la
 * edición.
 */

type CampoForm = "pesoKg" | "altoCm" | "anchoCm" | "largoCm" | "unidadMinima" | "unidadesPorCaja"
type Form = Record<CampoForm, string>

const aTexto = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","))

function formDe(d: DatosEnvio | null): Form {
  return {
    pesoKg: aTexto(d?.pesoKg),
    altoCm: aTexto(d?.altoCm),
    anchoCm: aTexto(d?.anchoCm),
    largoCm: aTexto(d?.largoCm),
    unidadMinima: aTexto(d?.unidadMinima),
    unidadesPorCaja: aTexto(d?.unidadesPorCaja),
  }
}

const CAMPOS_CON_ERROR_PROPIO = ["pesoKg", "medidas", "unidadMinima", "unidadesPorCaja"]

export function DatosEnvioProducto({ alegraId }: { alegraId: string }) {
  const [datos, setDatos] = useState<DatosEnvio | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [errorForm, setErrorForm] = useState<{ mensaje: string; campo?: string } | null>(null)
  const url = `/api/admin/catalogo/productos/${encodeURIComponent(alegraId)}/envio`

  useEffect(() => {
    let vigente = true
    api<{ datosEnvio: DatosEnvio | null }>(url)
      .then((r) => {
        if (vigente) setDatos(r.datosEnvio)
      })
      .catch((err) => {
        if (vigente) setError(err instanceof ErrorApi ? err.message : "No pudimos cargar los datos de envío.")
      })
    return () => {
      vigente = false
    }
  }, [url])

  const editar = () => {
    setForm(formDe(datos ?? null))
    setErrorForm(null)
  }
  const cancelar = () => {
    setForm(null)
    setErrorForm(null)
  }
  const cambiar = (campo: CampoForm) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const valor = e.target.value
    setForm((f) => (f ? { ...f, [campo]: valor } : f))
  }

  async function guardar() {
    if (!form) return
    setGuardando(true)
    setErrorForm(null)
    try {
      const r = await api<{ datosEnvio: DatosEnvio | null }>(url, { method: "PUT", body: JSON.stringify(form) })
      setDatos(r.datosEnvio)
      setForm(null)
    } catch (err) {
      setErrorForm(
        err instanceof ErrorApi
          ? { mensaje: err.message, campo: err.campo }
          : { mensaje: "No pudimos guardar los datos de envío. Inténtelo nuevamente." },
      )
    } finally {
      setGuardando(false)
    }
  }

  const errorDe = (campo: string) => (errorForm?.campo === campo ? errorForm.mensaje : undefined)
  const errorGeneral = errorForm && !CAMPOS_CON_ERROR_PROPIO.includes(errorForm.campo ?? "") ? errorForm.mensaje : null

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium" style={{ color: "var(--ink)" }}>
          Datos de envío
        </span>
        {!form && datos !== undefined && !error && (
          <Button type="button" variant="ghost" size="sm" onClick={editar}>
            {datos === null ? "Cargar datos" : "Editar"}
          </Button>
        )}
      </div>
      {error ? (
        <p className="text-xs" role="alert" style={{ color: "var(--red)" }}>
          {error}
        </p>
      ) : datos === undefined ? (
        <p className="text-xs" style={{ color: "var(--ink-faint)" }}>
          Cargando…
        </p>
      ) : form ? (
        <div className="flex flex-col gap-3">
          <Field label="Peso con embalaje (kg)" error={errorDe("pesoKg")}>
            <Input inputMode="decimal" value={form.pesoKg} onChange={cambiar("pesoKg")} disabled={guardando} />
          </Field>
          <div className="flex flex-col gap-1">
            <div className="grid grid-cols-3 gap-2">
              <Field label="Alto (cm)">
                <Input inputMode="decimal" value={form.altoCm} onChange={cambiar("altoCm")} disabled={guardando} />
              </Field>
              <Field label="Ancho (cm)">
                <Input inputMode="decimal" value={form.anchoCm} onChange={cambiar("anchoCm")} disabled={guardando} />
              </Field>
              <Field label="Largo (cm)">
                <Input inputMode="decimal" value={form.largoCm} onChange={cambiar("largoCm")} disabled={guardando} />
              </Field>
            </div>
            {errorDe("medidas") && (
              <p className="text-xs" role="alert" style={{ color: "var(--red)" }}>
                {errorDe("medidas")}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Unidad mínima de venta" error={errorDe("unidadMinima")}>
              <Input inputMode="numeric" value={form.unidadMinima} onChange={cambiar("unidadMinima")} disabled={guardando} />
            </Field>
            <Field label="Unidades por caja master" error={errorDe("unidadesPorCaja")}>
              <Input
                inputMode="numeric"
                value={form.unidadesPorCaja}
                onChange={cambiar("unidadesPorCaja")}
                disabled={guardando}
              />
            </Field>
          </div>
          {errorGeneral && (
            <p className="text-xs" role="alert" style={{ color: "var(--red)" }}>
              {errorGeneral}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={cancelar} disabled={guardando}>
              Cancelar
            </Button>
            <Button type="button" size="sm" onClick={() => void guardar()} loading={guardando}>
              Guardar
            </Button>
          </div>
        </div>
      ) : datos === null ? (
        <p className="text-xs" style={{ color: "var(--ink-faint)" }}>
          Este producto no tiene datos de envío cargados.
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          {textosDatosEnvio(datos).map((t) => (
            <div key={t.etiqueta} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="shrink-0 text-xs" style={{ color: "var(--ink-faint)" }}>
                {t.etiqueta}
              </span>
              <span className="text-right" style={{ color: "var(--ink)" }}>
                {t.valor}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs" style={{ color: "var(--ink-faint)" }}>
        Corresponden a la unidad de venta embalada. Un dato cargado a mano no se reemplaza con los del proveedor. No se
        muestran en la tienda: se usarán para calcular el envío.
      </p>
    </section>
  )
}
