"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Download, RefreshCw } from "lucide-react"
import { Alert, Badge, Button, Dialog, Progress, Stepper } from "@myd-org/ui"
import type { Informe } from "@/lib/precios-fuente-informe"
import type { EstadoCuentaFuente, Requisitos } from "@/lib/precios-fuente-modo"
import { pasosTienda, type Vinculadas } from "./fuente-precios-ui"
import { TEXTOS, fmtPct, fmtPrecio } from "./precios-online-textos"
import { api, ErrorApi, fmtFechaHora } from "./tipos"

// Panel "Fuente de precios" de Listas de precios (change `precios-desde-listas-alegra`, E3): una
// tarjeta por tienda con su modo (cálculo del CRM o listas de Alegra), los pasos para usar los
// precios de Alegra (vínculos, precios preparados, informe, activación) con UNA acción primaria
// (el paso que falta), la última lectura completa de Alegra y la alerta de configuración; el informe
// de comparación (ver, descargar, aprobar); el cambio de modo con confirmación; y el botón
// "Traer precios de Alegra ahora", que retoma la
// lectura por tramos hasta que termina. Si los precios tomados de Alegra de alguna cuenta quedaron
// pendientes (vínculo nuevo, sync), los prepara por tramos (/api/admin/precios-fuente/sombra) y
// muestra «Preparando precios de Alegra… N de M». Textos en usted (precios-online-textos.ts).

const T = TEXTOS.fuentePanel
const MAX_TRAMOS = 15
// Tramos de ~20 s del recálculo de la sombra por vuelta del panel (unos 10 min como máximo).
const MAX_TRAMOS_SOMBRA = 30
const FILAS_MAX = 50

interface Progreso {
  cuenta: string
  nombre?: string
  leidos: number
  estimado: number | null
}

type RespuestaTraer =
  | { ok: true; continuar: true; progreso: Progreso | null }
  | { ok: true; continuar: false; parcial: boolean; sombraPendiente?: boolean; cuentas: { id: string; ultimaLecturaCompleta: string | null }[] }

interface EstadoSombraDto {
  cuentaId: string
  pendiente: boolean
  procesados: number
  total: number
  alerta: string | null
}

interface RespuestaSombra {
  continuar: boolean
  cuentas: EstadoSombraDto[]
}

/** Avance total del recálculo de las cuentas que faltan. */
function avanceSombra(cuentas: EstadoSombraDto[]): { procesados: number; total: number } | null {
  const pend = cuentas.filter((c) => c.pendiente && !c.alerta)
  if (pend.length === 0) return null
  return { procesados: pend.reduce((a, c) => a + c.procesados, 0), total: pend.reduce((a, c) => a + c.total, 0) }
}

const num = (n: number) => n.toLocaleString("es-AR")

function textoProgreso(p: Progreso | null): string {
  if (!p) return T.trayendo
  if (p.cuenta === "principal") return T.trayendoPrincipal(num(p.leidos), p.estimado ? num(p.estimado) : null)
  return T.trayendoCuenta(p.nombre ?? p.cuenta, p.leidos > 0 ? num(p.leidos) : null, p.estimado ? num(p.estimado) : null)
}

function Seccion({ titulo, total, children }: { titulo: string; total: number; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-sm font-medium">
        {titulo} <span style={{ color: "var(--ink-soft)" }}>({num(total)})</span>
      </h4>
      {total === 0 ? (
        <p className="text-sm" style={{ color: "var(--ink-faint)" }}>{T.sinHallazgos}</p>
      ) : (
        <>
          <div className="overflow-x-auto">{children}</div>
          {total > FILAS_MAX && <p className="text-xs" style={{ color: "var(--ink-soft)" }}>{T.mostrandoPrimeros(FILAS_MAX, total)}</p>}
        </>
      )}
    </section>
  )
}

function Tabla({ cols, filas }: { cols: string[]; filas: ReactNode[][] }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr style={{ color: "var(--ink-soft)" }}>
          {cols.map((c) => (
            <th key={c} className="py-1 pr-3 text-left font-normal">{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.slice(0, FILAS_MAX).map((f, i) => (
          <tr key={i} className="border-t" style={{ borderColor: "var(--line)" }}>
            {f.map((v, j) => (
              <td key={j} className="py-1 pr-3 align-top">{v}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const producto = (p: { codigo: string | null; nombre: string }) => (p.codigo ? `${p.codigo} · ${p.nombre}` : p.nombre)

/** Destino del paso «Listas vinculadas» (la tabla de ListasPrecioPanel). */
export const ID_MATRIZ_VINCULOS = "listas-alegra-por-tienda"

interface Props {
  onCambio?: () => void
  /** Cambia cuando se guardó un vínculo: el panel recarga y prepara los precios pendientes. */
  version?: number
  /** Listas web activas vinculadas por cuenta (id de cuenta → n de total). */
  vinculadas?: Record<string, Vinculadas>
}

export function FuentePreciosPanel({ onCambio, version = 0, vinculadas = {} }: Props) {
  const [cuentas, setCuentas] = useState<EstadoCuentaFuente[] | null>(null)
  const [error, setError] = useState("")
  const [aviso, setAviso] = useState("")
  // Traer precios
  const [trayendo, setTrayendo] = useState(false)
  const [progreso, setProgreso] = useState<Progreso | null>(null)
  // Preparar precios de Alegra (recálculo de la sombra por tramos)
  const [preparando, setPreparando] = useState(false)
  const [avance, setAvance] = useState<{ procesados: number; total: number } | null>(null)
  const preparandoRef = useRef(false)
  // El callback del padre cambia en cada render: se lee de una ref para no re-disparar el efecto.
  const onCambioRef = useRef(onCambio)
  useEffect(() => {
    onCambioRef.current = onCambio
  }, [onCambio])
  // Informe
  const [informeDe, setInformeDe] = useState<EstadoCuentaFuente | null>(null)
  const [informe, setInforme] = useState<{ informe: Informe; aprobacion: { vigente: boolean; huella: string | null } } | null>(null)
  const [errorInforme, setErrorInforme] = useState("")
  const [aprobando, setAprobando] = useState(false)
  // Modo
  const [modoDe, setModoDe] = useState<{ cuenta: EstadoCuentaFuente; destino: "calculo" | "alegra" } | null>(null)
  const [requisitos, setRequisitos] = useState<Requisitos | null>(null)
  const [errorModo, setErrorModo] = useState("")
  const [cambiando, setCambiando] = useState(false)

  const cargar = useCallback(async (): Promise<EstadoCuentaFuente[] | null> => {
    try {
      const r = await api<{ cuentas: EstadoCuentaFuente[] }>("/api/admin/precios-fuente/modo")
      setCuentas(r.cuentas)
      setError("")
      return r.cuentas
    } catch (err) {
      setError(err instanceof ErrorApi ? err.message : T.errorCarga)
      return null
    }
  }, [])

  /** Prepara por tramos los precios de Alegra pendientes; cada tramo es una llamada corta. */
  const preparar = useCallback(
    async (avisarAlTerminar: boolean) => {
      if (preparandoRef.current) return
      preparandoRef.current = true
      setPreparando(true)
      try {
        for (let tramo = 1; tramo <= MAX_TRAMOS_SOMBRA; tramo++) {
          let r: RespuestaSombra
          try {
            r = await api<RespuestaSombra>("/api/admin/precios-fuente/sombra", { method: "POST" })
          } catch (err) {
            setError(err instanceof ErrorApi ? err.message : T.prepararError)
            return
          }
          setAvance(avanceSombra(r.cuentas))
          if (!r.continuar) {
            if (avisarAlTerminar) setAviso(T.prepararListo)
            await cargar()
            onCambioRef.current?.()
            return
          }
        }
        setError(T.prepararSigue)
      } finally {
        preparandoRef.current = false
        setPreparando(false)
        setAvance(null)
      }
    },
    [cargar],
  )

  useEffect(() => {
    void (async () => {
      const cs = await cargar()
      // Precios de Alegra pendientes (un vínculo recién guardado, una sync): se preparan solos.
      if (cs?.some((c) => c.sombra?.pendiente && !c.alerta)) await preparar(version > 0)
    })()
  }, [cargar, preparar, version])

  const tienda = (c: EstadoCuentaFuente) => c.tienda

  async function traer() {
    setTrayendo(true)
    setError("")
    setAviso("")
    setProgreso(null)
    try {
      for (let tramo = 1; tramo <= MAX_TRAMOS; tramo++) {
        let r: RespuestaTraer
        try {
          r = await api<RespuestaTraer>("/api/admin/precios-fuente/traer", { method: "POST" })
        } catch (err) {
          // El 409 de "lectura en curso" y los errores del servidor ya vienen en usted.
          setError(err instanceof ErrorApi ? err.message : T.traerError)
          return
        }
        if (!r.continuar) {
          setAviso(r.parcial ? T.traerParcial : T.traerListo)
          await cargar()
          onCambio?.()
          // La lectura terminó; si quedaron precios de Alegra por preparar, se siguen por tramos.
          if (r.sombraPendiente) {
            setTrayendo(false)
            await preparar(true)
          }
          return
        }
        setProgreso(r.progreso)
      }
      setError(T.traerSigue)
    } finally {
      setTrayendo(false)
      setProgreso(null)
    }
  }

  async function abrirInforme(c: EstadoCuentaFuente) {
    setInformeDe(c)
    setInforme(null)
    setErrorInforme("")
    try {
      setInforme(await api(`/api/admin/precios-fuente/informe?cuentaId=${encodeURIComponent(c.id)}`))
    } catch (err) {
      setErrorInforme(err instanceof ErrorApi ? err.message : T.errorCarga)
    }
  }

  async function aprobar() {
    if (!informeDe || !informe) return
    setAprobando(true)
    setErrorInforme("")
    try {
      await api("/api/admin/precios-fuente/informe/aprobar", {
        method: "POST",
        body: JSON.stringify({ cuentaId: informeDe.id, huella: informe.informe.huella }),
      })
      setInforme({ ...informe, aprobacion: { vigente: true, huella: informe.informe.huella } })
      setAviso(T.aprobado)
      await cargar()
    } catch (err) {
      setErrorInforme(err instanceof ErrorApi ? err.message : T.errorCarga)
    } finally {
      setAprobando(false)
    }
  }

  async function abrirModo(c: EstadoCuentaFuente, destino: "calculo" | "alegra") {
    setModoDe({ cuenta: c, destino })
    setRequisitos(null)
    setErrorModo("")
    try {
      setRequisitos(await api<Requisitos>(`/api/admin/precios-fuente/modo?cuentaId=${encodeURIComponent(c.id)}`))
    } catch (err) {
      setErrorModo(err instanceof ErrorApi ? err.message : T.errorModo)
    }
  }

  async function confirmarModo() {
    if (!modoDe) return
    setCambiando(true)
    setErrorModo("")
    try {
      const r = await api<{ cambio: boolean; avisado: boolean }>("/api/admin/precios-fuente/modo", {
        method: "POST",
        body: JSON.stringify({ cuentaId: modoDe.cuenta.id, modo: modoDe.destino, confirmar: true }),
      })
      setAviso(r.cambio && !r.avisado ? T.sinAviso : T.modoCambiado(tienda(modoDe.cuenta), modoDe.destino === "alegra"))
      setModoDe(null)
      await cargar()
      onCambio?.()
    } catch (err) {
      setErrorModo(err instanceof ErrorApi ? err.message : T.errorModo)
    } finally {
      setCambiando(false)
    }
  }

  if (cuentas === null && !error) return null
  if (cuentas !== null && cuentas.length === 0) return null

  const i = informe?.informe
  const puedeActivar = modoDe?.destino === "calculo" || (requisitos !== null && requisitos.faltantes.length === 0)

  return (
    <section className="flex flex-col gap-3" aria-labelledby="fuente-precios-titulo">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="fuente-precios-titulo" className="text-base font-medium">{T.titulo}</h3>
        <Button variant="secondary" size="sm" loading={trayendo} disabled={preparando} onClick={() => void traer()}>
          <RefreshCw size={13} aria-hidden="true" /> {T.traer}
        </Button>
      </div>
      <p className="text-sm" style={{ color: "var(--ink-soft)" }}>{T.ayuda}</p>
      <p className="text-sm" style={{ color: "var(--ink-soft)" }}>{T.recordatorioMasivo}</p>
      {trayendo && (
        <div className="flex flex-col gap-1" role="status">
          <span className="text-xs" style={{ color: "var(--ink-soft)" }}>{textoProgreso(progreso)}</span>
          {progreso?.estimado ? <Progress value={Math.min(100, Math.round((progreso.leidos / progreso.estimado) * 100))} /> : null}
        </div>
      )}
      {preparando && (
        <div className="flex flex-col gap-1" role="status">
          <span className="text-xs" style={{ color: "var(--ink-soft)" }}>
            {avance ? T.preparando(num(avance.procesados), num(avance.total)) : T.preparando("…", "…")}
          </span>
          {avance && avance.total > 0 ? <Progress value={Math.min(100, Math.round((avance.procesados / avance.total) * 100))} /> : null}
        </div>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {aviso && <Alert tone="success">{aviso}</Alert>}

      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {(cuentas ?? []).map((c) => {
          const { pasos, accion } = pasosTienda(c, vinculadas[c.id] ?? { n: 0, total: 0 }, fmtFechaHora)
          const idTitulo = `fuente-tienda-${c.id}`
          return (
            <li
              key={c.id}
              className="flex min-w-0 flex-col gap-3 rounded-[var(--radius)] border p-4"
              style={{ borderColor: "var(--line)" }}
              aria-labelledby={idTitulo}
            >
              <div className="flex flex-wrap items-center gap-2">
                <h4 id={idTitulo} className="text-sm font-medium">{T.tiendaCuenta(c.tienda, c.nombre)}</h4>
                <Badge tone={c.modo === "alegra" ? "info" : "neutral"}>{c.modo === "alegra" ? T.modoAlegra : T.modoCalculo}</Badge>
              </div>
              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                {c.ultimaLecturaCompleta ? T.ultimaLectura(fmtFechaHora(c.ultimaLecturaCompleta)) : T.sinLectura}
              </p>
              {!c.principal && !c.sitio && <Alert tone="warning">{T.sinSitio}</Alert>}
              {c.alerta && <Alert tone="warning">{c.alerta}</Alert>}
              <Stepper steps={pasos} orientation="vertical" size="sm" ariaLabel={T.pasosTitulo(c.tienda)} stateLabels={T.estadoPaso} />
              <div className="flex flex-wrap gap-2">
                {/* La acción que toca ahora va primero y es la única primaria. */}
                {accion === "vincular" && (
                  <Button size="sm" href={`#${ID_MATRIZ_VINCULOS}`}>{T.vincular}</Button>
                )}
                {accion === "preparar" && (
                  <Button size="sm" loading={preparando} disabled={trayendo} onClick={() => void preparar(true)}>{T.preparar}</Button>
                )}
                {accion === "activar" && <Button size="sm" onClick={() => void abrirModo(c, "alegra")}>{T.pasarAlegra}</Button>}
                <Button size="sm" variant={accion === "informe" ? "primary" : "outline"} onClick={() => void abrirInforme(c)}>
                  {T.verInforme}
                </Button>
                {c.modo === "calculo" && accion !== "activar" && (
                  <Button size="sm" variant="outline" onClick={() => void abrirModo(c, "alegra")}>{T.pasarAlegra}</Button>
                )}
                {c.modo === "alegra" && (
                  <Button size="sm" variant="outline" onClick={() => void abrirModo(c, "calculo")}>{T.volverCalculo}</Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      <Dialog
        open={informeDe !== null}
        onOpenChange={(v) => !v && setInformeDe(null)}
        title={informeDe ? T.informeTitulo(tienda(informeDe)) : ""}
        description={T.informeAyuda}
        size="lg"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setInformeDe(null)}>{T.cerrar}</Button>
            {informeDe && i && (
              <a
                className="inline-flex items-center gap-1 text-sm underline"
                href={`/api/admin/precios-fuente/informe?cuentaId=${encodeURIComponent(informeDe.id)}&formato=csv`}
                download
              >
                <Download size={13} /> {T.descargarCsv}
              </a>
            )}
            {i && !i.sombra.pendiente && !informe?.aprobacion.vigente && (
              <Button loading={aprobando} onClick={() => void aprobar()}>{T.aprobar}</Button>
            )}
          </div>
        }
      >
        {errorInforme && <Alert tone="danger">{errorInforme}</Alert>}
        {!i && !errorInforme && <p className="text-sm" role="status">{T.generando}</p>}
        {i && informe && (
          <div className="flex flex-col gap-4">
            <p className="text-sm">{T.resumen(i.resumen)}</p>
            <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
              {i.corrida?.terminadaAt ? T.corrida(fmtFechaHora(i.corrida.terminadaAt)) : T.sinCorrida}
            </p>
            {i.sombra.pendiente && <Alert tone="warning">{T.informeProvisorio}</Alert>}
            {i.sinCalcular > 0 && <Alert tone="warning">{T.sinCalcular(i.sinCalcular)}</Alert>}
            {informe.aprobacion.vigente ? (
              <Alert tone="success">{T.aprobadoVigente}</Alert>
            ) : informe.aprobacion.huella ? (
              <Alert tone="warning">{T.aprobadoVencido}</Alert>
            ) : null}

            <Seccion titulo={T.secciones.vinculosFaltantes} total={i.vinculosFaltantes.length}>
              <Tabla cols={[T.col.lista]} filas={i.vinculosFaltantes.map((v) => [v.nombre])} />
            </Seccion>
            <Seccion titulo={T.secciones.diferencias} total={i.diferencias.length}>
              <Tabla
                cols={[T.col.producto, T.col.lista, T.col.mostrado, T.col.alegra, T.col.diferencia]}
                filas={i.diferencias.map((d) => [
                  producto(d),
                  d.lista,
                  d.mostrado === null ? T.sinPrecio : fmtPrecio(d.mostrado),
                  d.alegra === null ? T.sinPrecio : fmtPrecio(d.alegra),
                  d.salto ? <Badge tone="danger">{d.salto}</Badge> : fmtPct(d.diferenciaPct),
                ])}
              />
            </Seccion>
            <Seccion titulo={T.secciones.sinReferencia} total={i.sinReferencia.length}>
              <Tabla cols={[T.col.producto, T.col.mostrado]} filas={i.sinReferencia.map((p) => [producto(p), fmtPrecio(p.precioMostrado)])} />
            </Seccion>
            <Seccion titulo={T.secciones.fueraDeCuenta} total={i.fueraDeCuenta.length}>
              <Tabla
                cols={[T.col.producto, T.col.stock, T.col.ventas]}
                filas={i.fueraDeCuenta.map((p) => [producto(p), p.stock === null ? "—" : num(p.stock), num(p.ventas90)])}
              />
            </Seccion>
            <Seccion titulo={T.secciones.campanias} total={i.campanias.length}>
              <Tabla
                cols={[T.col.producto, T.col.campania, T.col.alegra]}
                filas={i.campanias.map((c) => [producto(c), `${c.campania} (${c.pct} %)`, `${fmtPrecio(c.precioAlegra)} → ${fmtPrecio(c.precioCampania)}`])}
              />
            </Seccion>
            <Seccion titulo={T.secciones.paresAmbiguos} total={i.paresAmbiguos.length}>
              <Tabla cols={[T.col.producto, T.col.items]} filas={i.paresAmbiguos.map((p) => [producto(p), p.items.join(", ")])} />
            </Seccion>
            <Seccion titulo={T.secciones.ivaDistinto} total={i.ivaDistinto.length}>
              <Tabla
                cols={[T.col.producto, T.col.iva]}
                filas={i.ivaDistinto.map((p) => [producto(p), `${p.ivaPrincipal ?? "—"} % / ${p.ivaCuenta ?? "—"} %`])}
              />
            </Seccion>
          </div>
        )}
      </Dialog>

      <Dialog
        open={modoDe !== null}
        onOpenChange={(v) => !v && !cambiando && setModoDe(null)}
        title={modoDe ? (modoDe.destino === "alegra" ? T.confirmarAlegraTitulo(tienda(modoDe.cuenta)) : T.confirmarCalculoTitulo(tienda(modoDe.cuenta))) : ""}
        description={modoDe?.destino === "alegra" ? T.confirmarAlegraAyuda : T.confirmarCalculoAyuda}
        dismissible={false}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={cambiando} onClick={() => setModoDe(null)}>{T.cancelar}</Button>
            <Button loading={cambiando} disabled={!puedeActivar || requisitos === null} onClick={() => void confirmarModo()}>
              {T.confirmar}
            </Button>
          </div>
        }
      >
        {errorModo && <Alert tone="danger">{errorModo}</Alert>}
        {!requisitos && !errorModo && <p className="text-sm" role="status">{T.revisando}</p>}
        {requisitos && modoDe && (
          <div className="flex flex-col gap-2 text-sm">
            {modoDe.destino === "alegra" &&
              (requisitos.faltantes.length > 0 ? (
                <Alert tone="warning">
                  <p>{T.faltan}</p>
                  <ul className="list-disc pl-5">
                    {requisitos.faltantes.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </Alert>
              ) : (
                <Alert tone="success">{T.listoParaActivar}</Alert>
              ))}
            {modoDe.destino === "calculo" && <p>{T.retenidos(requisitos.retenidos)}</p>}
          </div>
        )}
      </Dialog>
    </section>
  )
}
