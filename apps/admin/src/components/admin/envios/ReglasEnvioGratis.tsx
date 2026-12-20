"use client"

import { useEffect, useState } from "react"
import { Badge, Button, Dialog, EmptyState, useToast } from "@myd-org/ui"
import type { ReglaGratisDto } from "@/lib/envio-gratis-validacion"
import { formDesdeRegla, formVacio, resumenDestinos, textoMinimo, type FormReglaGratis } from "./envio-gratis-form"
import { ReglaEnvioGratisEditor } from "./ReglaEnvioGratisEditor"

// Reglas de envío gratis por zona (change `envio-gratis-por-zona`, R1): lista con nombre, estado,
// mínimo y destinos; alta y edición en un panel; activar/desactivar y borrar con confirmación. Cada
// cambio avisa al Shop (best-effort). Rige para los pedidos NUEVOS.

const TITULO_SECCION = "text-xs font-semibold uppercase tracking-wider"

export function ReglasEnvioGratis() {
  const [reglas, setReglas] = useState<ReglaGratisDto[] | null>(null)
  const [errorCarga, setErrorCarga] = useState(false)
  const [editando, setEditando] = useState<{ id: string | null; form: FormReglaGratis } | null>(null)
  const [aBorrar, setABorrar] = useState<ReglaGratisDto | null>(null)
  const [ocupada, setOcupada] = useState<string | null>(null)
  const { toast } = useToast()

  const cargar = () =>
    fetch("/api/admin/envios/gratis", { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as { reglas?: ReglaGratisDto[] } | null
        if (!res.ok || !json?.reglas) setErrorCarga(true)
        else {
          setReglas(json.reglas)
          setErrorCarga(false)
        }
      })
      .catch(() => setErrorCarga(true))

  useEffect(() => {
    let vivo = true
    fetch("/api/admin/envios/gratis", { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as { reglas?: ReglaGratisDto[] } | null
        if (!vivo) return
        if (!res.ok || !json?.reglas) setErrorCarga(true)
        else setReglas(json.reglas)
      })
      .catch(() => vivo && setErrorCarga(true))
    return () => {
      vivo = false
    }
  }, [])

  const avisar = (titulo: string, propagado: boolean) =>
    propagado
      ? toast({ title: titulo, tone: "success" })
      : toast({ title: titulo, description: "El Shop se actualizará en el próximo ciclo.", tone: "warning" })

  async function alternarActiva(r: ReglaGratisDto) {
    setOcupada(r.id)
    try {
      const res = await fetch(`/api/admin/envios/gratis/${r.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ activo: !r.activo }),
      })
      const json = (await res.json().catch(() => null)) as { error?: string; propagado?: boolean } | null
      if (!res.ok) {
        toast({ title: json?.error ?? "No pudimos actualizar la regla. Inténtelo nuevamente.", tone: "danger" })
        return
      }
      avisar(r.activo ? "Regla desactivada" : "Regla activada", json?.propagado === true)
      await cargar()
    } catch {
      toast({ title: "Error de conexión. Inténtelo nuevamente.", tone: "danger" })
    } finally {
      setOcupada(null)
    }
  }

  async function borrar(r: ReglaGratisDto) {
    setOcupada(r.id)
    try {
      const res = await fetch(`/api/admin/envios/gratis/${r.id}`, { method: "DELETE" })
      const json = (await res.json().catch(() => null)) as { error?: string; propagado?: boolean } | null
      if (!res.ok) {
        toast({ title: json?.error ?? "No pudimos eliminar la regla. Inténtelo nuevamente.", tone: "danger" })
        return
      }
      setABorrar(null)
      avisar("Regla eliminada", json?.propagado === true)
      await cargar()
    } catch {
      toast({ title: "Error de conexión. Inténtelo nuevamente.", tone: "danger" })
    } finally {
      setOcupada(null)
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={TITULO_SECCION} style={{ color: "var(--ink-faint)" }}>
          Envío gratis
        </h3>
        {!editando && reglas && reglas.length > 0 && (
          <Button variant="secondary" size="sm" onClick={() => setEditando({ id: null, form: formVacio() })}>
            Agregar regla
          </Button>
        )}
      </div>
      <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
        Cada regla define dónde el envío es gratis y desde qué monto. Si un destino coincide con varias, rige la más específica: localidad,
        después provincia y, por último, todo el país. Donde no hay regla, el envío es con costo a coordinar.
      </p>

      {errorCarga && (
        <p className="text-sm" role="alert" style={{ color: "var(--red)" }}>
          No pudimos cargar las reglas de envío gratis. Recargue la página.
        </p>
      )}
      {!reglas && !errorCarga && (
        <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
          Cargando…
        </p>
      )}

      {editando ? (
        <div className="rounded-lg border p-4" style={{ borderColor: "var(--border)" }}>
          <ReglaEnvioGratisEditor
            key={editando.id ?? "nueva"}
            id={editando.id}
            inicial={editando.form}
            onCancelar={() => setEditando(null)}
            onGuardada={(_, propagado) => {
              setEditando(null)
              avisar("Regla guardada", propagado)
              void cargar()
            }}
          />
        </div>
      ) : (
        reglas &&
        (reglas.length === 0 ? (
          <EmptyState
            title="Todavía no hay reglas de envío gratis"
            description="Sin reglas, el envío a domicilio es con costo a coordinar en todos los destinos."
            action={
              <Button variant="secondary" size="sm" onClick={() => setEditando({ id: null, form: formVacio() })}>
                Agregar regla
              </Button>
            }
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {reglas.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 rounded-lg border p-3" style={{ borderColor: "var(--border)" }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <strong style={{ color: "var(--ink)" }}>{r.nombre}</strong>
                    <Badge tone={r.activo ? "success" : "neutral"}>{r.activo ? "Activa" : "Inactiva"}</Badge>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setEditando({ id: r.id, form: formDesdeRegla(r) })} disabled={ocupada === r.id}>
                      Editar
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => void alternarActiva(r)} disabled={ocupada === r.id}>
                      {r.activo ? "Desactivar" : "Activar"}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setABorrar(r)} disabled={ocupada === r.id}>
                      Eliminar
                    </Button>
                  </div>
                </div>
                <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
                  {resumenDestinos(r.destinos)} · {textoMinimo(r.minimo)}
                </p>
              </li>
            ))}
          </ul>
        ))
      )}

      <Dialog
        open={aBorrar !== null}
        onOpenChange={(o) => {
          if (!o && !ocupada) setABorrar(null)
        }}
        title="Eliminar regla"
        description={aBorrar ? `Se eliminará la regla «${aBorrar.nombre}». Los pedidos ya creados conservan su envío.` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setABorrar(null)} disabled={ocupada !== null}>
              Cancelar
            </Button>
            <Button variant="danger" onClick={() => aBorrar && void borrar(aBorrar)} disabled={ocupada !== null}>
              {ocupada ? "Eliminando…" : "Eliminar"}
            </Button>
          </>
        }
      />
    </section>
  )
}
