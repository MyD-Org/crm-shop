"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Alert, Badge, Button, Checkbox, EmptyState, SearchInput, Select, Table, Tabs, Input, type TableColumn } from "@myd-org/ui"
import type { AlertasPrecios } from "@/lib/precios-online-costos"
import type { PrecioTienda, ResumenFuente } from "@/lib/precios-fuente-tiendas"
import type { EstadoGrilla, FilaGrilla, ProductoId, ReferenciaAlegra } from "@/lib/precios-online-grilla"
import type { ListaDto } from "@/lib/precios-online-repo"
import { AjusteProductosDialog } from "./AjusteProductosDialog"
import { AvisoFuenteTiendas, useResumenFuente } from "./AvisoFuenteTiendas"
import { textoFuenteGeneral } from "./fuente-precios-ui"
import { HistorialPanel } from "./HistorialPanel"
import { ListasPrecioPanel } from "./ListasPrecioPanel"
import { RetenidosPanel } from "./RetenidosPanel"
import { TEXTOS, fmtCoef, fmtPrecio, textoOrigen } from "./precios-online-textos"
import { api, ErrorApi, type CategoriaDto } from "./tipos"

interface Props {
  categorias: CategoriaDto[]
}

type Sub = "productos" | "listas" | "retenidos" | "historial"
const PAGINA = 50
const TODOS = "todos"
const TONO_ESTADO: Record<EstadoGrilla, "success" | "warning" | "danger" | "info" | "neutral"> = {
  ok: "success",
  "sin-costo": "danger",
  "sin-precio": "warning",
  retenido: "warning",
  nuevo: "info",
}

/**
 * Sección "Precios online" del catálogo: grilla paginada en servidor con costo, precio de cada
 * lista, coeficiente efectivo y su ORIGEN (general / categoría / marca), alertas de pendientes y
 * las solapas de listas, retenidos e historial. Los precios de las listas de Alegra aparecen solo
 * como referencia informativa, agrupados por cuenta.
 */
export function PreciosOnlinePanel({ categorias }: Props) {
  const [sub, setSub] = useState<Sub>("productos")
  const [alertas, setAlertas] = useState<AlertasPrecios | null>(null)
  const [listas, setListas] = useState<ListaDto[]>([])
  const [version, setVersion] = useState(0)
  // Se vuelve a leer con cada cambio (p. ej. una tienda que pasó a los precios de Alegra).
  const resumenFuente = useResumenFuente(version)

  const recargarAlertas = useCallback(async () => {
    try {
      const [a, l] = await Promise.all([
        api<{ alertas: AlertasPrecios }>("/api/admin/precios-online/alertas"),
        api<{ listas: ListaDto[] }>("/api/admin/precios-online/listas"),
      ])
      setAlertas(a.alertas)
      setListas(l.listas)
    } catch {
      /* los paneles muestran su propio error de carga */
    }
  }, [])

  useEffect(() => {
    void (async () => {
      await recargarAlertas()
    })()
  }, [recargarAlertas, version])

  const [estadoInicial, setEstadoInicial] = useState<{ estado: EstadoGrilla | ""; n: number }>({ estado: "", n: 0 })
  const alCambio = () => setVersion((v) => v + 1)

  // Con todas las tiendas en los precios de Alegra los retenidos no se pueden resolver (el servidor
  // responde calculo_sin_uso) ni afectan ningún precio: no se muestran ni la solapa ni el aviso.
  const conRetenidos = !resumenFuente?.calculoBloqueado
  const retenidos = conRetenidos ? (alertas?.retenidos ?? 0) : 0
  const subVisible: Sub = sub === "retenidos" && !conRetenidos ? "productos" : sub

  const sinPendientes = alertas && alertas.sinCosto + alertas.sinPrecio + alertas.nuevosSinRevisar + retenidos === 0

  const irAGrilla = (estado: EstadoGrilla) => {
    setEstadoInicial((p) => ({ estado, n: p.n + 1 }))
    setSub("productos")
  }

  return (
    <div className="flex flex-col gap-4">
      {/* E6: qué precio usa cada tienda (el texto de siempre si todas usan el cálculo). Con todas en
          Alegra, el aviso de que el cálculo quedó bloqueado. */}
      <p className="text-sm" style={{ color: "var(--ink-soft)" }}>{textoFuenteGeneral(resumenFuente)}</p>
      {resumenFuente?.calculoBloqueado && <AvisoFuenteTiendas contexto="calculo" resumen={resumenFuente} />}

      {alertas && (
        <section className="flex flex-wrap items-center gap-2" aria-label="Pendientes">
          {sinPendientes ? (
            <span className="text-sm" style={{ color: "var(--ink-soft)" }}>{TEXTOS.sinPendientes}</span>
          ) : (
            <>
              <Alerta etiqueta={TEXTOS.alertas.sinCosto} n={alertas.sinCosto} tono="danger" onClick={() => irAGrilla("sin-costo")} />
              <Alerta etiqueta={TEXTOS.alertas.sinPrecio} n={alertas.sinPrecio} tono="warning" onClick={() => irAGrilla("sin-precio")} />
              <Alerta etiqueta={TEXTOS.alertas.nuevos} n={alertas.nuevosSinRevisar} tono="info" onClick={() => irAGrilla("nuevo")} />
              <Alerta etiqueta={TEXTOS.alertas.retenidos} n={retenidos} tono="warning" onClick={() => setSub("retenidos")} />
            </>
          )}
        </section>
      )}

      <Tabs
        variant="underline"
        value={subVisible}
        onValueChange={(v) => setSub(v as Sub)}
        items={[
          { value: "productos", label: "Productos" },
          { value: "listas", label: "Listas" },
          ...(conRetenidos ? [{ value: "retenidos", label: retenidos ? `Retenidos (${retenidos})` : "Retenidos" }] : []),
          { value: "historial", label: "Historial" },
        ]}
      />

      {subVisible === "productos" && (
        <GrillaPrecios key={`${estadoInicial.n}-${version}`} categorias={categorias} listas={listas} estadoInicial={estadoInicial.estado} onCambio={alCambio} />
      )}
      {subVisible === "listas" && <ListasPrecioPanel categorias={categorias} onCambio={alCambio} />}
      {subVisible === "retenidos" && <RetenidosPanel onCambio={alCambio} />}
      {subVisible === "historial" && <HistorialPanel onCambio={alCambio} />}
    </div>
  )
}

function Alerta({ etiqueta, n, tono, onClick }: { etiqueta: string; n: number; tono: "danger" | "warning" | "info"; onClick: () => void }) {
  if (n === 0) return null
  return (
    <button type="button" onClick={onClick} className="cursor-pointer" aria-label={`${etiqueta}: ${n}`}>
      <Badge tone={tono}>
        {etiqueta}: {n}
      </Badge>
    </button>
  )
}

interface GrillaProps {
  categorias: CategoriaDto[]
  listas: ListaDto[]
  estadoInicial: EstadoGrilla | ""
  onCambio: () => void
}

function GrillaPrecios({ categorias, listas, estadoInicial, onCambio }: GrillaProps) {
  const [q, setQ] = useState("")
  const [marca, setMarca] = useState("")
  const [categoria, setCategoria] = useState("")
  const [estado, setEstado] = useState<EstadoGrilla | "">(estadoInicial)
  const [orden, setOrden] = useState<"nombre" | "precio" | "costo">("nombre")
  const [start, setStart] = useState(0)
  const [data, setData] = useState<{ items: FilaGrilla[]; total: number; fuente?: ResumenFuente } | null>(null)
  const [error, setError] = useState("")
  const [cargando, setCargando] = useState(false)
  const [verReferencia, setVerReferencia] = useState(false)
  // Selección masiva (R5): ids elegidos, que se conservan al paginar y al cambiar de filtro.
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set())
  const [avisoSeleccion, setAvisoSeleccion] = useState("")
  const [errorSeleccion, setErrorSeleccion] = useState("")
  const [ajustando, setAjustando] = useState(false)
  const [buscandoIds, setBuscandoIds] = useState(false)

  // Búsqueda con demora: no se consulta en cada tecla.
  const [consulta, setConsulta] = useState({ q: "", marca: "" })
  useEffect(() => {
    const t = setTimeout(() => {
      setConsulta({ q, marca })
      setStart(0)
    }, 300)
    return () => clearTimeout(t)
  }, [q, marca])

  /** Los mismos filtros para la grilla y para `modo=ids`. */
  const filtrosA = (p: URLSearchParams) => {
    if (consulta.q) p.set("q", consulta.q)
    if (consulta.marca) p.set("marca", consulta.marca)
    if (categoria) p.set("categoria", categoria)
    if (estado) p.set("estado", estado)
  }

  const seleccionarTodos = async () => {
    setBuscandoIds(true)
    setErrorSeleccion("")
    try {
      const p = new URLSearchParams({ modo: "ids" })
      filtrosA(p)
      const r = await api<{ items: ProductoId[]; total: number; tope: number }>(`/api/admin/catalogo/precios-online?${p}`)
      setSeleccion(new Set(r.items.map((i) => i.alegraId)))
      setAvisoSeleccion(r.total > r.items.length ? TEXTOS.ajusteLote.topeSeleccion(r.items.length, r.total) : TEXTOS.ajusteLote.seleccionadosTodos(r.total))
    } catch (err) {
      setErrorSeleccion(err instanceof ErrorApi ? err.message : TEXTOS.ajusteLote.errorIds)
    } finally {
      setBuscandoIds(false)
    }
  }
  const alternar = (id: string, on: boolean) =>
    setSeleccion((s) => {
      const n = new Set(s)
      if (on) n.add(id)
      else n.delete(id)
      return n
    })
  const limpiarSeleccion = () => {
    setSeleccion(new Set())
    setAvisoSeleccion("")
  }

  useEffect(() => {
    let cancelado = false
    void (async () => {
      setCargando(true)
      const p = new URLSearchParams({ start: String(start), limit: String(PAGINA), orden })
      filtrosA(p)
      try {
        const r = await api<{ items: FilaGrilla[]; total: number; fuente?: ResumenFuente }>(`/api/admin/catalogo/precios-online?${p}`)
        if (!cancelado) {
          setData(r)
          setError("")
        }
      } catch (err) {
        if (!cancelado) setError(err instanceof ErrorApi ? err.message : TEXTOS.grilla.errorCarga)
      } finally {
        if (!cancelado) setCargando(false)
      }
    })()
    return () => {
      cancelado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consulta, categoria, estado, orden, start])

  const listasActivas = useMemo(() => listas.filter((l) => l.activa), [listas])
  // Tiendas que venden con los precios de Alegra (E6): una columna con su precio por lista.
  const tiendasAlegra = useMemo(() => (data?.fuente?.tiendas ?? []).filter((t) => t.modo === "alegra"), [data])
  const tiendasCalculo = data?.fuente?.tiendasCalculo ?? []
  // Cuentas de Alegra presentes en la página, para agrupar las columnas de referencia.
  const cuentas = useMemo(() => {
    const m = new Map<string, string>()
    for (const f of data?.items ?? []) for (const r of f.referenciaAlegra) m.set(r.cuenta, r.cuenta)
    return [...m.keys()].sort()
  }, [data])

  const paginaSeleccionada = !!data && data.items.length > 0 && data.items.every((f) => seleccion.has(f.alegraId))
  const columnas: TableColumn<FilaGrilla>[] = [
    {
      key: "seleccion",
      header: (
        <Checkbox
          checked={paginaSeleccionada}
          onCheckedChange={(v) => {
            setAvisoSeleccion("")
            setSeleccion((s) => {
              const n = new Set(s)
              for (const f of data?.items ?? []) {
                if (v === true) n.add(f.alegraId)
                else n.delete(f.alegraId)
              }
              return n
            })
          }}
          aria-label={TEXTOS.ajusteLote.seleccionarPagina}
        />
      ),
      render: (f) => (
        <Checkbox
          checked={seleccion.has(f.alegraId)}
          onCheckedChange={(v) => alternar(f.alegraId, v === true)}
          aria-label={`${TEXTOS.ajusteLote.seleccionarFila}: ${f.nombre}`}
        />
      ),
    },
    {
      key: "producto",
      header: TEXTOS.grilla.producto,
      render: (f) => (
        <span>
          <span className="font-medium">{f.nombre}</span>
          <span className="block text-xs" style={{ color: "var(--ink-faint)" }}>
            {[f.code, f.marca, f.categoriaNombre].filter(Boolean).join(" · ")}
          </span>
        </span>
      ),
    },
    { key: "costo", header: TEXTOS.grilla.costo, align: "right", className: "tabular-nums", render: (f) => fmtPrecio(f.costo) },
    ...listasActivas.map(
      (l): TableColumn<FilaGrilla> => ({
        key: `lista-${l.id}`,
        header: (
          <span>
            {l.nombre}
            {l.esReferencia ? ` (${TEXTOS.listas.referencia.toLowerCase()})` : ""}
            {tiendasAlegra.length > 0 && (
              <span className="block text-xs font-normal">{TEXTOS.fuenteTiendas.listaCalculo(tiendasCalculo)}</span>
            )}
          </span>
        ),
        align: "right",
        render: (f) => {
          const p = f.precios.find((x) => x.listaId === l.id)
          if (!p) return "—"
          return (
            <span className="tabular-nums">
              {fmtPrecio(p.precio)}
              <span className="block text-xs" style={{ color: "var(--ink-soft)" }}>
                × {fmtCoef(p.coeficiente)} · {textoOrigen(p.origen)}
              </span>
            </span>
          )
        },
      }),
    ),
    ...tiendasAlegra.map(
      (t, i): TableColumn<FilaGrilla> => ({
        key: `tienda-${t.cuentaId}`,
        header: (
          <span>
            {TEXTOS.fuenteTiendas.columna(t.tienda)}
            <span className="block text-xs font-normal">{TEXTOS.fuenteTiendas.columnaAyuda(t.cuentaNombre)}</span>
          </span>
        ),
        render: (f) => <PrecioEnTienda precio={f.porTienda?.[i]} listas={listasActivas} />,
      }),
    ),
    ...(verReferencia
      ? cuentas.map(
          (cuenta): TableColumn<FilaGrilla> => ({
            key: `ref-${cuenta}`,
            header: (
              <span>
                {TEXTOS.grilla.referenciaTitulo}
                <span className="block text-xs font-normal">{cuenta}</span>
              </span>
            ),
            render: (f) => <ReferenciaCuenta refs={f.referenciaAlegra.filter((r) => r.cuenta === cuenta)} />,
          }),
        )
      : []),
    {
      key: "estado",
      header: TEXTOS.grilla.estadoCol,
      render: (f) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone={TONO_ESTADO[f.estado]}>{TEXTOS.estados[f.estado]}</Badge>
          {f.enCampania && <Badge tone="info">{TEXTOS.campania(f.enCampania)}</Badge>}
        </span>
      ),
    },
  ]

  const total = data?.total ?? 0
  return (
    <section className="flex flex-col gap-4" aria-label={TEXTOS.titulo}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <SearchInput value={q} onValueChange={setQ} onClear={() => setQ("")} placeholder={TEXTOS.grilla.buscar} aria-label={TEXTOS.grilla.buscar} />
        </div>
        <Input value={marca} onChange={(e) => setMarca(e.target.value)} placeholder={TEXTOS.grilla.marca} aria-label={TEXTOS.grilla.marca} className="w-40" />
        <Select
          value={categoria || TODOS}
          onValueChange={(v) => {
            setCategoria(v === TODOS ? "" : v)
            setStart(0)
          }}
          aria-label={TEXTOS.grilla.categoria}
          options={[
            { value: TODOS, label: TEXTOS.grilla.todasCategorias },
            { value: "sin", label: TEXTOS.grilla.sinCategoria },
            ...categorias.map((c) => ({ value: c.id, label: `${"— ".repeat(Math.max(0, c.nivel - 1))}${c.nombre}` })),
          ]}
        />
        <Select
          value={estado || TODOS}
          onValueChange={(v) => {
            setEstado(v === TODOS ? "" : (v as EstadoGrilla))
            setStart(0)
          }}
          aria-label={TEXTOS.grilla.estado}
          options={[{ value: TODOS, label: TEXTOS.grilla.todosEstados }, ...Object.entries(TEXTOS.estados).map(([value, label]) => ({ value, label }))]}
        />
        <Select
          value={orden}
          onValueChange={(v) => setOrden(v as "nombre" | "precio" | "costo")}
          aria-label="Ordenar por"
          options={[
            { value: "nombre", label: "Ordenar por nombre" },
            { value: "precio", label: "Ordenar por precio" },
            { value: "costo", label: "Ordenar por costo" },
          ]}
        />
      </div>

      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={verReferencia} onCheckedChange={setVerReferencia} aria-label={TEXTOS.grilla.mostrarReferencia} />
        {TEXTOS.grilla.mostrarReferencia}
        {verReferencia && <span style={{ color: "var(--ink-soft)" }}>· {TEXTOS.grilla.referenciaAyuda}</span>}
      </label>

      {error && <Alert tone="danger">{error}</Alert>}
      {errorSeleccion && <Alert tone="danger">{errorSeleccion}</Alert>}
      {(seleccion.size > 0 || total > 0) && (
        <div className="flex flex-wrap items-center gap-2 text-sm" aria-label="Selección">
          {seleccion.size > 0 && (
            <>
              <Badge tone="info">{TEXTOS.ajusteLote.cantidad(seleccion.size)}</Badge>
              <Button size="sm" onClick={() => setAjustando(true)} disabled={data?.fuente?.calculoBloqueado === true}>
                {TEXTOS.ajusteLote.ajustar}
              </Button>
              <Button size="sm" variant="ghost" onClick={limpiarSeleccion}>{TEXTOS.ajusteLote.limpiar}</Button>
            </>
          )}
          {total > (data?.items.length ?? 0) && (
            <Button size="sm" variant="outline" disabled={buscandoIds} onClick={() => void seleccionarTodos()}>
              {TEXTOS.ajusteLote.seleccionarTodos(total)}
            </Button>
          )}
          {avisoSeleccion && <span style={{ color: "var(--ink-soft)" }}>{avisoSeleccion}</span>}
        </div>
      )}
      {listasActivas.length === 0 && data && <Alert tone="neutral">{TEXTOS.grilla.sinListas}</Alert>}
      {data && data.items.length === 0 ? (
        <EmptyState title={TEXTOS.grilla.sinResultados} />
      ) : (
        <Table columns={columnas} rows={data?.items ?? []} rowKey={(f) => f.alegraId} />
      )}
      <div className="flex items-center justify-between gap-2 text-sm">
        <span style={{ color: "var(--ink-soft)" }}>
          {cargando ? TEXTOS.grilla.cargando : total === 0 ? "" : `${start + 1}–${Math.min(start + PAGINA, total)} de ${total}`}
        </span>
        <span className="flex gap-2">
          <Button size="sm" variant="outline" disabled={start === 0} onClick={() => setStart((s) => Math.max(0, s - PAGINA))}>
            {TEXTOS.grilla.anterior}
          </Button>
          <Button size="sm" variant="outline" disabled={start + PAGINA >= total} onClick={() => setStart((s) => s + PAGINA)}>
            {TEXTOS.grilla.siguiente}
          </Button>
        </span>
      </div>
      {ajustando && (
        <AjusteProductosDialog
          open
          onClose={() => setAjustando(false)}
          alegraIds={[...seleccion]}
          listas={listas}
          onAplicado={() => {
            setAjustando(false)
            limpiarSeleccion()
            onCambio()
          }}
        />
      )}
    </section>
  )
}

/** Precio que muestra una tienda en `alegra` (la sombra), por lista activa. */
function PrecioEnTienda({ precio, listas }: { precio: PrecioTienda | undefined; listas: ListaDto[] }) {
  const T = TEXTOS.fuenteTiendas
  if (!precio || !precio.enCuenta) return <span className="text-xs" style={{ color: "var(--ink-faint)" }}>{T.fueraDeCuenta}</span>
  if (precio.motivo === "sin_referencia") return <span className="text-xs" style={{ color: "var(--ink-faint)" }}>{T.sinReferencia}</span>
  const conPrecio = listas.filter((l) => precio.precios[l.id] !== undefined)
  if (conPrecio.length === 0) return <span className="text-xs" style={{ color: "var(--ink-faint)" }}>{T.sinPrecio}</span>
  return (
    <ul className="text-xs tabular-nums">
      {conPrecio.map((l) => (
        <li key={l.id}>
          {l.nombre}: {fmtPrecio(precio.precios[l.id])}
        </li>
      ))}
    </ul>
  )
}

/** Precios de las listas de Alegra de UNA cuenta, solo como referencia (no intervienen en el cálculo). */
function ReferenciaCuenta({ refs }: { refs: ReferenciaAlegra[] }) {
  if (refs.length === 0) return <span style={{ color: "var(--ink-faint)" }}>—</span>
  return (
    <ul className="text-xs tabular-nums" style={{ color: "var(--ink-soft)" }}>
      {refs.map((r) => (
        <li key={`${r.listaId}-${r.listaNombre}`}>
          {r.listaNombre}: {fmtPrecio(r.precio)}
        </li>
      ))}
    </ul>
  )
}
