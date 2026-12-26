"use client"

import { useEffect, useState } from "react"
import { Button, Card, Field, Select, Switch, useToast } from "@myd-org/ui"
import type { ConfigDto, EstadoMostrador } from "@/lib/mostrador/config-repo"
import { PAPELES_LISTA, ROTULO_PAPEL, type PapelLista } from "@/lib/mostrador/config"

// Configuración del Mostrador (consulta de productos en el local) por sucursal. Sólo se ofrece en
// las sucursales con cuenta de Alegra propia: la cuenta sale de ahí y acá se elige qué lista de
// precios cumple cada papel.

interface Sucursal {
  slug: string
  nombre: string
}

const SIN_LISTA = "__sin_lista"
const ERROR_CONEXION = "Error de conexión. Inténtelo nuevamente."

export function MostradorSucursalCard({ sucursales }: { sucursales: Sucursal[] }) {
  const [elegida, setElegida] = useState<string | null>(null)
  const slug = sucursales.some((s) => s.slug === elegida) ? (elegida as string) : sucursales[0]?.slug
  if (!slug) return null

  return (
    <Card
      title="Mostrador"
      description="Consulta de productos, precios y stock desde el celular en el local. Se habilita por sucursal; los precios salen de las listas de su cuenta de Alegra."
    >
      <div className="flex flex-col gap-3">
        {sucursales.length > 1 && (
          <Field label="Sucursal">
            <Select
              options={sucursales.map((s) => ({ value: s.slug, label: s.nombre }))}
              value={slug}
              onValueChange={setElegida}
              aria-label="Sucursal del mostrador"
            />
          </Field>
        )}
        <FormularioMostrador key={slug} slug={slug} />
      </div>
    </Card>
  )
}

type Seleccion = Partial<Record<PapelLista, string>>

const seleccionDe = (config: ConfigDto | null): Seleccion =>
  // Si la cuenta cambió, las listas guardadas son de otra: se eligen de nuevo.
  config?.vigente ? Object.fromEntries(PAPELES_LISTA.map((p) => [p, config.listas[p]?.id])) : {}

function FormularioMostrador({ slug }: { slug: string }) {
  const url = `/api/admin/sucursales/${slug}/mostrador`
  const [estado, setEstado] = useState<EstadoMostrador | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [seleccion, setSeleccion] = useState<Seleccion>({})
  const [activo, setActivo] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    let vigente = true
    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as (EstadoMostrador & { error?: string }) | null
        if (!vigente) return
        if (!res.ok || !json) {
          setError(json?.error ?? "No pudimos leer la configuración. Recargue la página.")
          return
        }
        setEstado(json)
        setSeleccion(seleccionDe(json.config))
        setActivo(Boolean(json.config?.vigente && json.config.activo))
      })
      .catch(() => {
        if (vigente) setError(ERROR_CONEXION)
      })
    return () => {
      vigente = false
    }
  }, [url])

  async function guardar() {
    setError(null)
    if (!seleccion.lista) {
      setError("Seleccione la lista del precio de lista.")
      return
    }
    setGuardando(true)
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ activo, listas: seleccion }),
      })
      const json = (await res.json().catch(() => null)) as { error?: string; config?: ConfigDto } | null
      if (!res.ok || !json?.config) {
        setError(json?.error ?? "No pudimos guardar. Inténtelo nuevamente.")
        return
      }
      const config = json.config
      setEstado((e) => (e ? { ...e, config } : e))
      toast({ title: "Configuración del Mostrador guardada", tone: "success" })
    } catch {
      setError(ERROR_CONEXION)
    } finally {
      setGuardando(false)
    }
  }

  const textoError = error && (
    <p className="text-sm" role="alert" style={{ color: "var(--red)" }}>{error}</p>
  )
  if (!estado) {
    return textoError || <p className="text-sm" style={{ color: "var(--ink-soft)" }}>Cargando…</p>
  }

  // Las guardadas siguen elegibles aunque Alegra no responda.
  const guardadas = estado.config?.vigente ? Object.values(estado.config.listas) : []
  const opciones = [...new Map([...guardadas, ...estado.opciones].map((l) => [l.id, l])).values()]

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs" style={{ color: "var(--ink-soft)" }}>Cuenta de Alegra: {estado.cuenta.nombre}</p>
      {estado.config && !estado.config.vigente && (
        <p className="text-sm" style={{ color: "var(--red)" }}>
          La cuenta de Alegra de la sucursal cambió: el Mostrador está deshabilitado. Seleccione las listas nuevamente y guarde.
        </p>
      )}
      {!estado.listasLeidas && (
        <p className="text-sm" style={{ color: "var(--red)" }}>No pudimos leer las listas de precios de Alegra. Inténtelo nuevamente.</p>
      )}
      {PAPELES_LISTA.map((papel) => (
        <Field key={papel} label={ROTULO_PAPEL[papel]}>
          <Select
            options={[
              { value: SIN_LISTA, label: "Sin lista" },
              ...opciones.map((l) => ({ value: l.id, label: l.nombre })),
            ]}
            value={seleccion[papel] ?? SIN_LISTA}
            onValueChange={(v) => setSeleccion((s) => ({ ...s, [papel]: v === SIN_LISTA ? undefined : v }))}
            aria-label={ROTULO_PAPEL[papel]}
          />
        </Field>
      ))}
      <Switch id={`mostrador-${slug}-activo`} checked={activo} onCheckedChange={setActivo} label="Mostrador activo en esta sucursal" />
      {textoError}
      <div>
        <Button loading={guardando} disabled={guardando} onClick={guardar}>Guardar</Button>
      </div>
    </div>
  )
}
