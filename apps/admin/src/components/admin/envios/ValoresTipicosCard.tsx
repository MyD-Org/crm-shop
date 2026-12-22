"use client"

import { useEffect, useState } from "react"
import { Button, Card, Field, Input, useToast } from "@myd-org/ui"
import type { CategoriaValoresDto } from "@/lib/categoria-datos-envio-repo"
import type { ValoresTipicos } from "@/lib/categoria-datos-envio"
import { api, ErrorApi } from "../catalogo/tipos"

// Peso y medidas típicos por categoría: con ellos la tienda cotiza con un transportista los productos que
// no tienen datos propios. Una categoría sin valor hereda el de la superior.

const URL_API = "/api/admin/envios/categorias"
type Respuesta = { categorias: CategoriaValoresDto[] }
type Form = Record<keyof ValoresTipicos, string>

const CAMPOS: { campo: keyof ValoresTipicos; label: string }[] = [
  { campo: "pesoKg", label: "Peso (kg)" },
  { campo: "altoCm", label: "Alto (cm)" },
  { campo: "anchoCm", label: "Ancho (cm)" },
  { campo: "largoCm", label: "Largo (cm)" },
]

const aTexto = (n: number) => String(n).replace(".", ",")
const formDe = (v: ValoresTipicos | null): Form => ({
  pesoKg: v ? aTexto(v.pesoKg) : "",
  altoCm: v ? aTexto(v.altoCm) : "",
  anchoCm: v ? aTexto(v.anchoCm) : "",
  largoCm: v ? aTexto(v.largoCm) : "",
})

export function resumenValores(c: Pick<CategoriaValoresDto, "propio" | "heredadoDe">): string {
  if (c.propio) return `${aTexto(c.propio.pesoKg)} kg · ${[c.propio.altoCm, c.propio.anchoCm, c.propio.largoCm].map(aTexto).join(" × ")} cm`
  return c.heredadoDe ? `Usa los de ${c.heredadoDe}` : "Sin valores: no se cotiza"
}

export function ValoresTipicosCard() {
  const [categorias, setCategorias] = useState<CategoriaValoresDto[] | null>(null)
  const [errorCarga, setErrorCarga] = useState(false)
  const [editando, setEditando] = useState<{ id: string; form: Form } | null>(null)
  const [error, setError] = useState<{ mensaje: string; campo?: string } | null>(null)
  const [guardando, setGuardando] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    let vivo = true
    api<Respuesta>(URL_API)
      .then((r) => vivo && setCategorias(r.categorias))
      .catch(() => vivo && setErrorCarga(true))
    return () => {
      vivo = false
    }
  }, [])

  async function guardar(categoriaId: string, valores: Form | null) {
    setGuardando(true)
    setError(null)
    try {
      const r = await api<Respuesta>(URL_API, { method: "PUT", body: JSON.stringify({ categoriaId, valores }) })
      setCategorias(r.categorias)
      setEditando(null)
      toast({ title: valores ? "Valores guardados" : "Valores quitados", tone: "success" })
    } catch (e) {
      setError(e instanceof ErrorApi ? { mensaje: e.message, campo: e.campo } : { mensaje: "No pudimos guardar. Inténtelo nuevamente." })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Card
      title="Peso y medidas típicos"
      description="Se usan para cotizar con un transportista los productos que no tienen peso y medidas propios. Indique los de una unidad ya embalada. Una categoría sin valores usa los de la categoría superior."
    >
      {errorCarga && (
        <p className="text-sm" role="alert" style={{ color: "var(--red)" }}>
          No pudimos cargar las categorías. Recargue la página.
        </p>
      )}
      {!categorias && !errorCarga && (
        <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
          Cargando…
        </p>
      )}
      {categorias?.length === 0 && (
        <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
          La tienda todavía no tiene categorías.
        </p>
      )}
      <ul className="flex flex-col divide-y" style={{ borderColor: "var(--border)" }}>
        {categorias?.map((c) => (
          <li key={c.id} className="flex flex-col gap-2 py-3" style={{ borderColor: "var(--border)" }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-medium" style={{ color: "var(--ink)" }}>
                  {c.ruta}
                </div>
                <div className="text-xs" style={{ color: c.propio || c.heredadoDe || c.sinDatos === 0 ? "var(--ink-soft)" : "var(--amber)" }}>
                  {resumenValores(c)}
                  {c.sinDatos > 0 && ` · ${c.sinDatos} ${c.sinDatos === 1 ? "producto sin datos propios" : "productos sin datos propios"}`}
                </div>
              </div>
              {editando?.id !== c.id && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={guardando}
                  aria-label={`Editar ${c.ruta}`}
                  onClick={() => {
                    setError(null)
                    setEditando({ id: c.id, form: formDe(c.propio) })
                  }}
                >
                  {c.propio ? "Editar" : "Cargar"}
                </Button>
              )}
            </div>
            {editando?.id === c.id && (
              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                  {CAMPOS.map(({ campo, label }) => (
                    <Field key={campo} label={label}>
                      <Input
                        inputMode="decimal"
                        value={editando.form[campo]}
                        disabled={guardando}
                        onChange={(e) => setEditando({ id: c.id, form: { ...editando.form, [campo]: e.target.value } })}
                      />
                    </Field>
                  ))}
                </div>
                {error && (
                  <p className="text-sm" role="alert" style={{ color: "var(--red)" }}>
                    {error.mensaje}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={guardando} onClick={() => void guardar(c.id, editando.form)}>
                    {guardando ? "Guardando…" : "Guardar"}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={guardando} onClick={() => setEditando(null)}>
                    Cancelar
                  </Button>
                  {c.propio && (
                    <Button size="sm" variant="ghost" disabled={guardando} onClick={() => void guardar(c.id, null)}>
                      Quitar valores
                    </Button>
                  )}
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}
