"use client"

import { useEffect, useState } from "react"
import { Badge, Button, Card, Checkbox, Dialog, Field, Input, Select, Switch, Table, Tabs, Textarea, useToast } from "@myd-org/ui"
import type { MedioPagoConAvisos } from "@/lib/medios-pago-shop-repo"
import {
  LISTA_IGUAL_QUE_EL_MEDIO,
  LISTA_POR_DEFECTO,
  aplicarMedioGuardado,
  cambiosDeCuotas,
  cambiosDeListasPorForma,
  mapearListasDeFormas,
  hayPrecioDistinto,
  pestanaDeError,
  type PestanaMedio,
  listasPorFormaDesdeDto,
  listasPorFormaDelEditor,
  listasEfectivasDelEditor,
  type ListasPorFormaForm,
  cuerpoDeOpciones,
  cuerpoDePrecios,
  validarFilasCuotas,
  type CondicionCuotasForm,
  type FilaCuotasForm,
} from "@/lib/medios-pago-shop-form"
import { normalizarIdentificador } from "@/lib/identificador"
import { MARCAS_TARJETA } from "@/lib/marcas-tarjeta"
import { EditorChipsMedio } from "@/components/admin/EditorChipsMedio"
import { TONO_BADGE_DE_CHIP, bannerDelMedio, type BannerMedio, type ChipMedio } from "@/lib/medios-pago-shop-chips"
import { EditorBannerMedio } from "@/components/admin/EditorBannerMedio"
import { AvisoFuenteTiendas } from "@/components/admin/catalogo/AvisoFuenteTiendas"
import {
  OPCIONES_COBRO,
  ROTULO_FORMA,
  ROTULO_OPCION,
  errorDeOpcionesResultantes,
  filasDeFormas,
  lineaEnLaTienda,
  opcionesAplicables,
  opcionesDelMedio,
  type FormaPrecio,
  type OpcionCobro,
} from "@/lib/medios-pago-shop-opciones"
import { esMedioDelSistema, esSlugCobro, validarMedioPagoCambios, validarMedioPagoNuevo } from "@/lib/medios-pago-shop-validacion"

// Configuración → Sucursales y ventas: medios de pago que el checkout del Shop ofrece. Cada
// guardado avisa al Shop (best-effort): si el aviso no llegó, el cambio igual quedó guardado y la
// tienda lo toma en su próximo ciclo. El identificador (slug) es lo que queda en el pedido: no
// se puede cambiar, y un medio ya usado se desactiva en lugar de eliminarse.

type Errores = Record<string, string>

type Form = {
  editandoSlug: string | null
  slug: string
  nombre: string
  instrucciones: string
  aplicaRetiro: boolean
  aplicaEnvio: boolean
  activo: boolean
  listaOnlineId: string
  /** Cuotas sin interés (medio con cobro en línea): cantidad y lista de cada condición. */
  cuotasFilas: FilaCuotasForm[]
  /**
   * Lista por forma de pago (sólo Mercado Pago y Payway): id de lista o "igual que el medio". En Mercado
   * Pago incluye `credito_1pago` ("igual que el medio" = igual que crédito en cuotas).
   */
  listasPorForma: ListasPorFormaForm
  destacarEnCatalogo: boolean
  mostrarEnFicha: boolean
  /** "Solo cuentas corrientes": el público no ve este medio (a lo sumo uno por tenant). */
  soloCuentaCorriente: boolean
  /** Etiquetas del medio en el checkout (hasta 3), en el orden en que se muestran. */
  chips: ChipMedio[]
  /** Banner de ahorro (se guarda dentro de `chips`). */
  banner: BannerMedio
  /** Formas de pago del cobro en línea (sólo se editan en un medio con cobro en línea). */
  opcionesCobro: OpcionCobro[]
}

type Lista = { id: string; nombre: string }
type MedioPagoDto = MedioPagoConAvisos

const formVacio: Form = {
  editandoSlug: null,
  slug: "",
  nombre: "",
  instrucciones: "",
  aplicaRetiro: true,
  aplicaEnvio: true,
  activo: true,
  listaOnlineId: LISTA_POR_DEFECTO,
  cuotasFilas: [],
  listasPorForma: {},
  destacarEnCatalogo: false,
  mostrarEnFicha: false,
  soloCuentaCorriente: false,
  chips: [],
  banner: bannerDelMedio("", null),
  opcionesCobro: [...OPCIONES_COBRO],
}

const desdeDto = (m: MedioPagoDto, refId: string | null): Form => ({
  editandoSlug: m.slug,
  slug: m.slug,
  nombre: m.nombre,
  instrucciones: m.instrucciones,
  aplicaRetiro: m.aplicaRetiro,
  aplicaEnvio: m.aplicaEnvio,
  activo: m.activo,
  listaOnlineId: m.listaOnlineId ?? LISTA_POR_DEFECTO,
  cuotasFilas: m.condicionesCuotas.map((c) => ({
    cuotas: String(c.cuotas),
    listaId: c.listaId,
    montoMinimo: c.montoMinimo === null ? "" : String(Number(c.montoMinimo)),
    marcas: c.marcas,
  })),
  listasPorForma: listasPorFormaDelEditor(m, refId),
  destacarEnCatalogo: m.destacarEnCatalogo,
  mostrarEnFicha: m.mostrarEnFicha,
  soloCuentaCorriente: m.audiencia === "cuenta_corriente",
  chips: m.chips ?? [],
  banner: bannerDelMedio(m.slug, m.banner),
  opcionesCobro: m.opcionesCobro ?? [...OPCIONES_COBRO],
})

// El destacado y la ficha se configuran sólo editando un medio ya creado; la lista se enlaza aparte
// (Precios online: vista previa, aplicar e historial).
const cuerpo = (f: Form) => ({
  ...(f.editandoSlug ? { ...cuerpoDePrecios(f) } : { slug: f.slug }),
  nombre: f.nombre,
  instrucciones: f.instrucciones,
  aplicaRetiro: f.aplicaRetiro,
  aplicaEnvio: f.aplicaEnvio,
  activo: f.activo,
  audiencia: f.soloCuentaCorriente ? "cuenta_corriente" : "publico",
  chips: [...f.chips, f.banner],
})

const porOrden = (a: MedioPagoDto, b: MedioPagoDto) => a.orden - b.orden || a.nombre.localeCompare(b.nombre)

/** Nombre a mostrar de la lista enlazada (sin enlace rige la lista de referencia). */
const nombreDeLista = (m: MedioPagoDto) => m.listaOnlineNombre

/**
 * Mercado Pago define las cuotas y quién paga el interés en su propia cuenta (el Brick las muestra
 * tal como vienen de allá): en el admin sólo se elige la lista de precios del medio.
 */
const cuotasEnElProcesador = (slug: string | null) => slug === "mercadopago"

/** Nombre del procesador de cada fila fija de cobro en línea, para la nota de credenciales. */
const NOMBRE_PROCESADOR: Readonly<Record<string, string>> = { mercadopago: "Mercado Pago", payway: "Payway", nave: "Nave" }

/** Sólo Mercado Pago y Payway pueden tener una lista distinta por forma de pago. */
const admiteListasPorForma = (slug: string | null) => slug === "mercadopago" || slug === "payway"

async function enviar(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  })
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
  return { res, json }
}

function CheckboxLabel(props: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <label htmlFor={props.id} className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--ink)" }}>
        <Checkbox id={props.id} checked={props.checked} disabled={props.disabled} onCheckedChange={props.onChange} />
        {props.label}
      </label>
      {props.hint && (
        <p className="text-xs pl-6" style={{ color: "var(--ink-soft)" }}>
          {props.hint}
        </p>
      )}
    </div>
  )
}

export function MediosPagoShopCard() {
  const [medios, setMedios] = useState<MedioPagoDto[] | null>(null)
  const [listas, setListas] = useState<Lista[]>([])
  const [listaReferencia, setListaReferencia] = useState<Lista | null>(null)
  const [errorCarga, setErrorCarga] = useState(false)
  const [form, setForm] = useState<Form | null>(null)
  const [borrar, setBorrar] = useState<MedioPagoDto | null>(null)
  const [errores, setErrores] = useState<Errores>({})
  const [guardando, setGuardando] = useState(false)
  const [pestana, setPestana] = useState<PestanaMedio>("general")
  const { toast } = useToast()
  const nombreReferencia = listaReferencia?.nombre ?? "Lista de referencia"
  const referenciaId = listaReferencia?.id ?? null

  // Al guardar con errores, salta a la pestaña del primer campo con error.
  const marcarErrores = (e: Errores) => {
    setErrores(e)
    const p = pestanaDeError(e)
    if (p) setPestana(p)
  }

  const medioEditado = form?.editandoSlug ? medios?.find((m) => m.slug === form.editandoSlug) : undefined
  const cobroOnline = Boolean(medioEditado?.cobroOnline)
  // Mercado Pago y Payway con cobro en línea eligen la lista por forma de pago, sin "lista del medio".
  const porForma = Boolean(form?.editandoSlug && admiteListasPorForma(form.editandoSlug) && cobroOnline)
  const hayCuotas = Boolean(form?.editandoSlug && cobroOnline && !cuotasEnElProcesador(form.editandoSlug))
  const pestanas = [
    { value: "general", label: "General" },
    ...(form?.editandoSlug ? [{ value: "precios", label: "Precios" }] : []),
    ...(hayCuotas ? [{ value: "cuotas", label: "Cuotas" }] : []),
  ]
  const pestanaActual: PestanaMedio = pestanas.some((t) => t.value === pestana) ? pestana : "general"
  // Sin precio distinto del de referencia no hay nada que destacar ni mostrar en la ficha.
  const listasEfectivas = form
    ? porForma && form.editandoSlug
      ? listasEfectivasDelEditor(form.editandoSlug, form.opcionesCobro, form.listasPorForma)
      : [form.listaOnlineId]
    : []
  const puedeMostrarPrecio = Boolean(form && !form.soloCuentaCorriente && hayPrecioDistinto(listasEfectivas, referenciaId))

  /** Opciones del selector de lista: todas las listas (la de referencia con su nombre); una desactivada se ve hasta elegir otra. */
  const opcionesDeLista = (valor: string) => [
    ...(referenciaId === null ? [{ value: LISTA_POR_DEFECTO, label: nombreReferencia }] : []),
    ...(listaReferencia && !listas.some((l) => l.id === listaReferencia.id) ? [{ value: listaReferencia.id, label: listaReferencia.nombre }] : []),
    ...listas.map((l) => ({ value: l.id, label: l.nombre })),
    ...(valor !== LISTA_POR_DEFECTO && valor !== referenciaId && !listas.some((l) => l.id === valor)
      ? [{ value: valor, label: "Lista desactivada" }]
      : []),
  ]

  useEffect(() => {
    let vivo = true
    enviar("/api/admin/medios-pago-shop", "GET")
      .then(({ res, json }) => {
        if (!vivo) return
        if (!res.ok || !json?.medios) setErrorCarga(true)
        else {
          setMedios((json.medios as MedioPagoDto[]).slice().sort(porOrden))
          setListas(Array.isArray(json.listas) ? (json.listas as Lista[]) : [])
          setListaReferencia((json.listaReferencia as Lista | null | undefined) ?? null)
        }
      })
      .catch(() => vivo && setErrorCarga(true))
    return () => {
      vivo = false
    }
  }, [])

  /**
   * Enlaza (o desenlaza con null) la lista de precio online del medio por el camino de cualquier
   * cambio de precios: vista previa, aplicar y entrada en el historial. Devuelve el error, si hay.
   */
  async function aplicarCambiosDePrecios(cambios: unknown[]): Promise<string | null> {
    const previa = await enviar("/api/admin/precios-online/previsualizar", "POST", { cambios })
    if (!previa.res.ok || !previa.json?.previa) {
      return typeof previa.json?.error === "string" ? previa.json.error : "No pudimos enlazar la lista de precios."
    }
    const { baseVersion, huella } = previa.json.previa as { baseVersion: number; huella: string }
    const r = await enviar("/api/admin/precios-online/aplicar", "POST", { cambios, baseVersion, huella })
    if (!r.res.ok) return typeof r.json?.error === "string" ? r.json.error : "No pudimos enlazar la lista de precios."
    return null
  }

  /** Recarga los avisos tras un cambio que puede afectarlos (otro medio dejó de estar destacado). */
  async function recargarAvisos() {
    try {
      const { res, json } = await enviar("/api/admin/medios-pago-shop", "GET")
      if (res.ok && json?.medios) setMedios((json.medios as MedioPagoDto[]).slice().sort(porOrden))
    } catch {
      // Los avisos son informativos: si la recarga falla se conservan los que hay.
    }
  }

  const avisar = (titulo: string, propagado: unknown) => {
    if (propagado === true) toast({ title: titulo, tone: "success" })
    else toast({ title: titulo, description: "El Shop se actualizará en el próximo ciclo.", tone: "warning" })
  }

  const cambiar = (parcial: Partial<Form>) => {
    setForm((f) => (f ? { ...f, ...parcial } : f))
    setErrores({})
  }

  function manejarError(status: number, json: Record<string, unknown> | null) {
    const mensaje = typeof json?.error === "string" ? json.error : undefined
    if (status === 404) marcarErrores({ general: "No encontramos ese registro. Recargue la página." })
    else if ((status === 400 || status === 409) && mensaje) {
      const campo = typeof json?.campo === "string" && json.campo !== "body" ? json.campo : "general"
      marcarErrores({ [campo]: mensaje })
    } else marcarErrores({ general: mensaje ?? "No pudimos guardar. Inténtelo nuevamente." })
  }

  async function guardar() {
    if (!form) return
    setErrores({})
    const actual = form.editandoSlug ? medios?.find((m) => m.slug === form.editandoSlug) : undefined
    const c = {
      ...cuerpo(form),
      ...(form.editandoSlug && !puedeMostrarPrecio ? { destacarEnCatalogo: false, mostrarEnFicha: false } : {}),
      ...(actual?.cobroOnline ? cuerpoDeOpciones(form.opcionesCobro, actual.opcionesCobro ?? OPCIONES_COBRO) : {}),
    }
    const v = form.editandoSlug ? validarMedioPagoCambios(c) : validarMedioPagoNuevo(c)
    if (!v.ok) return marcarErrores({ [v.campo === "body" ? "general" : v.campo]: v.error })
    if (actual?.cobroOnline) {
      const e = errorDeOpcionesResultantes({ slug: actual.slug, activo: form.activo, cobroOnline: true, opcionesCobro: form.opcionesCobro })
      if (e) return marcarErrores({ opcionesCobro: e })
    }

    // Cuotas sin interés: sólo un medio con cobro en línea las tiene; se validan antes de guardar nada.
    let cuotasDeseadas: CondicionCuotasForm[] | null = null
    if (form.editandoSlug && medios?.find((m) => m.slug === form.editandoSlug)?.cobroOnline) {
      const v2 = validarFilasCuotas(form.cuotasFilas)
      if (!v2.ok) return marcarErrores({ cuotas: v2.error })
      cuotasDeseadas = v2.filas
    }

    setGuardando(true)
    try {
      const { res, json } = form.editandoSlug
        ? await enviar(`/api/admin/medios-pago-shop/${form.editandoSlug}`, "PATCH", c)
        : await enviar("/api/admin/medios-pago-shop", "POST", {
            ...c,
            // El alta va al final de la lista.
            orden: (medios ?? []).reduce((max, m) => Math.max(max, m.orden), -1) + 1,
          })
      if (!res.ok || !json) return manejarError(res.status, json)
      const nuevo = json.medio as MedioPagoDto
      setMedios((prev) => aplicarMedioGuardado(prev ?? [], nuevo))
      const porFormaGuardado = admiteListasPorForma(nuevo.slug) && nuevo.cobroOnline
      const mapeo = porFormaGuardado
        ? mapearListasDeFormas({
            formas: opcionesDelMedio(nuevo.slug),
            ofrecidas: opcionesAplicables(nuevo.slug, form.opcionesCobro),
            listaDeForma: form.listasPorForma,
            referenciaId,
          })
        : null
      const listaCodificada = mapeo ? mapeo.listaOnlineId : form.listaOnlineId
      const listaElegida = listaCodificada === LISTA_POR_DEFECTO ? null : listaCodificada
      const cambioLista = form.editandoSlug !== null && listaElegida !== nuevo.listaOnlineId
      // Un solo cambio de precios (previa + aplicar + historial) con la lista del pago único y las cuotas.
      const cambiosPrecios: unknown[] = []
      if (cambioLista) cambiosPrecios.push({ op: "setCondicion", medioSlug: nuevo.slug, cuotas: null, listaId: listaElegida })
      if (mapeo) {
        cambiosPrecios.push(
          ...cambiosDeListasPorForma(nuevo.slug, listasPorFormaDesdeDto(nuevo.listasPorForma ?? []), mapeo.listasPorForma),
        )
      }
      if (cuotasDeseadas) {
        cambiosPrecios.push(
          ...cambiosDeCuotas(
            nuevo.slug,
            nuevo.condicionesCuotas.map((c) => ({
              cuotas: c.cuotas,
              listaId: c.listaId,
              montoMinimo: c.montoMinimo,
              marcas: c.marcas,
            })),
            cuotasDeseadas,
          ),
        )
      }
      if (cambiosPrecios.length > 0) {
        const falla = await aplicarCambiosDePrecios(cambiosPrecios)
        if (falla) {
          marcarErrores({ listaOnlineId: `Los datos del medio se guardaron, pero no se pudo cambiar la lista ni las cuotas. ${falla}` })
          void recargarAvisos()
          return
        }
      }
      setForm(null)
      if (nuevo.destacarEnCatalogo || cambiosPrecios.length > 0) void recargarAvisos()
      avisar(form.editandoSlug ? "Medio de pago actualizado" : "Medio de pago agregado", json.propagado)
    } catch {
      marcarErrores({ general: "Error de conexión. Inténtelo nuevamente." })
    } finally {
      setGuardando(false)
    }
  }

  async function alternarActivo(m: MedioPagoDto) {
    try {
      const { res, json } = await enviar(`/api/admin/medios-pago-shop/${m.slug}`, "PATCH", { activo: !m.activo })
      if (!res.ok || !json) {
        toast({ title: typeof json?.error === "string" ? json.error : "No pudimos actualizar el medio de pago.", tone: "danger" })
        return
      }
      const nuevo = json.medio as MedioPagoDto
      setMedios((prev) => (prev ?? []).map((x) => (x.slug === nuevo.slug ? nuevo : x)))
      avisar(nuevo.activo ? "Medio de pago activado" : "Medio de pago desactivado", json.propagado)
    } catch {
      toast({ title: "Error de conexión. Inténtelo nuevamente.", tone: "danger" })
    }
  }

  /** Mueve un medio una posición y renumera `orden` (0..n-1) sólo donde cambió. */
  async function mover(slug: string, delta: -1 | 1) {
    if (!medios) return
    const lista = medios.slice()
    const i = lista.findIndex((m) => m.slug === slug)
    const j = i + delta
    if (i < 0 || j < 0 || j >= lista.length) return
    ;[lista[i], lista[j]] = [lista[j], lista[i]]
    const renumerada = lista.map((m, idx) => ({ ...m, orden: idx }))
    setGuardando(true)
    try {
      let propagado: unknown = true
      for (const m of renumerada) {
        const antes = medios.find((x) => x.slug === m.slug)
        if (antes && antes.orden === m.orden) continue
        const { res, json } = await enviar(`/api/admin/medios-pago-shop/${m.slug}`, "PATCH", { orden: m.orden })
        if (!res.ok) {
          toast({ title: typeof json?.error === "string" ? json.error : "No pudimos reordenar los medios de pago.", tone: "danger" })
          return
        }
        if (json?.propagado !== true) propagado = false
      }
      setMedios(renumerada)
      avisar("Orden actualizado", propagado)
    } catch {
      toast({ title: "Error de conexión. Inténtelo nuevamente.", tone: "danger" })
    } finally {
      setGuardando(false)
    }
  }

  async function confirmarBorrar() {
    if (!borrar) return
    setGuardando(true)
    try {
      const { res, json } = await enviar(`/api/admin/medios-pago-shop/${borrar.slug}`, "DELETE")
      if (!res.ok) {
        toast({ title: typeof json?.error === "string" ? json.error : "No pudimos eliminar el medio de pago.", tone: "danger" })
        setBorrar(null)
        return
      }
      setMedios((prev) => (prev ?? []).filter((m) => m.slug !== borrar.slug))
      setBorrar(null)
      avisar("Medio de pago eliminado", json?.propagado)
    } catch {
      toast({ title: "Error de conexión. Inténtelo nuevamente.", tone: "danger" })
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Card
      title="Medios de pago del checkout"
      description="Son los medios que el cliente puede elegir al finalizar la compra. El pago se coordina con el cliente después: acá se define qué se le ofrece y qué instrucciones ve. Los cambios rigen para los pedidos nuevos."
    >
      <AvisoFuenteTiendas contexto="medios" />
      {errorCarga && (
        <p className="text-sm" role="alert" style={{ color: "var(--red)" }}>
          No pudimos cargar los medios de pago. Recargue la página.
        </p>
      )}
      {!medios && !errorCarga && (
        <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
          Cargando…
        </p>
      )}
      {medios && (
        <div className="flex flex-col gap-3">
          <Table<MedioPagoDto>
            rows={medios}
            rowKey={(m) => m.slug}
            empty={
              <p className="text-sm py-4" style={{ color: "var(--ink-soft)" }}>
                Todavía no hay medios de pago. Agregue el primero.
              </p>
            }
            columns={[
              {
                key: "nombre",
                header: "Medio de pago",
                render: (m) => (
                  <div className="flex flex-col">
                    <span>{m.nombre}</span>
                    <span className="text-xs" style={{ color: "var(--ink-soft)" }}>{m.slug}</span>
                    {m.audiencia === "cuenta_corriente" && <Badge tone="info">Solo cuentas corrientes</Badge>}
                    {(m.chips ?? []).length > 0 && (
                      <div className="flex flex-wrap gap-1" aria-label="Etiquetas del checkout">
                        {m.chips.map((c, i) => (
                          <Badge key={i} tone={TONO_BADGE_DE_CHIP[c.tono]}>{c.texto}</Badge>
                        ))}
                      </div>
                    )}
                    {bannerDelMedio(m.slug, m.banner).activo && (
                      <span className="text-xs" style={{ color: "var(--ink-soft)" }}>Banner: {bannerDelMedio(m.slug, m.banner).texto}</span>
                    )}
                    {lineaEnLaTienda(m, medios) && (
                      <span className="text-xs font-medium" style={{ color: "var(--ink)" }}>{lineaEnLaTienda(m, medios)}</span>
                    )}
                    {esSlugCobro(m.slug) && (
                      <span className="text-xs" role="note" style={{ color: "var(--ink-soft)" }}>
                        {NOMBRE_PROCESADOR[m.slug] ?? "Mercado Pago"} solo se ofrece si las credenciales están cargadas en la tienda.
                      </span>
                    )}
                  </div>
                ),
              },
              {
                key: "precios",
                header: "Precio",
                render: (m) => {
                  const lista = nombreDeLista(m)
                  return (
                    <div className="flex flex-col gap-0.5">
                      <span>{lista ?? nombreReferencia}</span>
                      {m.destacarEnCatalogo && <Badge tone="info">Destacado en catálogo</Badge>}
                      {m.mostrarEnFicha && <span className="text-xs" style={{ color: "var(--ink-soft)" }}>Destacado en la ficha</span>}
                      {m.avisos.map((a) => (
                        <span key={a} className="text-xs" role="note" style={{ color: "var(--amber, var(--ink-soft))" }}>
                          {a}
                        </span>
                      ))}
                    </div>
                  )
                },
                hideBelow: "sm",
              },
              {
                key: "aplica",
                header: "Aplica a",
                render: (m) => [m.aplicaRetiro ? "Retiro" : null, m.aplicaEnvio ? "Envío" : null].filter(Boolean).join(" y "),
                hideBelow: "sm",
              },
              {
                key: "estado",
                header: "Estado",
                render: (m) => <Badge tone={m.activo ? "success" : "neutral"}>{m.activo ? "Activo" : "Inactivo"}</Badge>,
              },
              {
                key: "acciones",
                header: "",
                align: "right",
                render: (m) => {
                  const i = medios.findIndex((x) => x.slug === m.slug)
                  return (
                    <div className="flex gap-1 justify-end flex-wrap">
                      <Button size="sm" variant="ghost" disabled={guardando || i === 0} aria-label={`Subir ${m.nombre}`} onClick={() => void mover(m.slug, -1)}>
                        Subir
                      </Button>
                      <Button size="sm" variant="ghost" disabled={guardando || i === medios.length - 1} aria-label={`Bajar ${m.nombre}`} onClick={() => void mover(m.slug, 1)}>
                        Bajar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => { setErrores({}); setForm(desdeDto(m, listaReferencia?.id ?? null)); setPestana("general") }}>
                        Editar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void alternarActivo(m)}>
                        {m.activo ? "Desactivar" : "Activar"}
                      </Button>
                      {!esMedioDelSistema(m.slug) && (
                        <Button size="sm" variant="ghost" onClick={() => setBorrar(m)}>
                          Eliminar
                        </Button>
                      )}
                    </div>
                  )
                },
              },
            ]}
          />
          <div>
            <Button variant="secondary" onClick={() => { setErrores({}); setForm({ ...formVacio }); setPestana("general") }}>
              Agregar medio de pago
            </Button>
          </div>
        </div>
      )}

      <Dialog
        dismissible={false}
        size="lg"
        open={form !== null}
        onOpenChange={(open) => {
          if (!open) setForm(null)
        }}
        title={form?.editandoSlug ? `Editar ${form.nombre || form.editandoSlug}` : "Agregar medio de pago"}
        footer={
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={() => setForm(null)}>Cancelar</Button>
            <Button loading={guardando} disabled={guardando} onClick={() => void guardar()}>Guardar</Button>
          </div>
        }
      >
        {form && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                {form.editandoSlug ? `Identificador: ${form.editandoSlug}` : "Nuevo medio de pago"}
              </p>
              <Switch id="medio-activo" label="Activo" checked={form.activo} onCheckedChange={(v) => cambiar({ activo: v })} />
            </div>
            {pestanas.length > 1 && (
              <Tabs ariaLabel="Secciones del medio de pago" items={pestanas} value={pestanaActual} onValueChange={(v) => setPestana(v as PestanaMedio)} />
            )}

            {pestanaActual === "general" && (
              <div className="flex flex-col gap-3">
                <Field label="Nombre" hint="Es el nombre que ve el cliente." error={errores.nombre}>
                  <Input value={form.nombre} onChange={(e) => cambiar({ nombre: e.target.value })} aria-invalid={Boolean(errores.nombre)} />
                </Field>
                {!form.editandoSlug && (
                  <Field
                    label="Identificador"
                    hint="De 2 a 30 caracteres: letras, números o guiones. Queda en los pedidos y no se puede cambiar."
                    error={errores.slug}
                  >
                    <Input
                      value={form.slug}
                      onChange={(e) => cambiar({ slug: normalizarIdentificador(e.target.value) })}
                      aria-invalid={Boolean(errores.slug)}
                    />
                  </Field>
                )}
                <Field label="Instrucciones para el cliente" hint="Se muestran al elegir este medio. No incluya datos que no quiera dejar visibles." error={errores.instrucciones}>
                  <Textarea rows={3} value={form.instrucciones} onChange={(e) => cambiar({ instrucciones: e.target.value })} aria-invalid={Boolean(errores.instrucciones)} />
                </Field>
                <EditorChipsMedio chips={form.chips} onChange={(chips) => cambiar({ chips })} error={errores.chips?.includes("banner") ? undefined : errores.chips} />
                <EditorBannerMedio id="medio-banner" banner={form.banner} onChange={(banner) => cambiar({ banner })} error={errores.chips?.includes("banner") ? errores.chips : undefined} />
                <div className="flex flex-col gap-2">
                  <CheckboxLabel id="medio-retiro" checked={form.aplicaRetiro} disabled={form.soloCuentaCorriente} onChange={(v) => cambiar({ aplicaRetiro: v })} label="Retiro en el local" />
                  <CheckboxLabel id="medio-envio" checked={form.aplicaEnvio} disabled={form.soloCuentaCorriente} onChange={(v) => cambiar({ aplicaEnvio: v })} label="Envío a domicilio" />
                  {errores.aplicaRetiro && <p className="text-sm" style={{ color: "var(--red)" }}>{errores.aplicaRetiro}</p>}
                  {!cobroOnline && (
                    <CheckboxLabel
                      id="medio-solo-cc"
                      checked={form.soloCuentaCorriente}
                      hint="Solo lo ven los clientes con cuenta corriente. Puede haber uno solo."
                      onChange={(v) =>
                        // Un medio solo para cuentas corrientes aplica a retiro y a envío y no se destaca ni va en la ficha.
                        cambiar(
                          v
                            ? { soloCuentaCorriente: true, aplicaRetiro: true, aplicaEnvio: true, destacarEnCatalogo: false, mostrarEnFicha: false }
                            : { soloCuentaCorriente: false },
                        )
                      }
                      label="Solo cuentas corrientes"
                    />
                  )}
                  {errores.audiencia && <p className="text-sm" style={{ color: "var(--red)" }}>{errores.audiencia}</p>}
                </div>
              </div>
            )}

            {pestanaActual === "precios" && form.editandoSlug && (
              <div className="flex flex-col gap-4">
                {porForma ? (
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-0.5">
                      <p className="text-sm font-semibold" style={{ color: "var(--ink)" }}>Formas de pago</p>
                      <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                        Tilde las que ofrece y elija la lista de precios de cada una. Un medio activo necesita al menos una.
                      </p>
                    </div>
                    {filasDeFormas(form.editandoSlug).map(({ opcion: o, formas }) => {
                      const ofrecida = form.opcionesCobro.includes(o)
                      const casilla = (
                        <CheckboxLabel
                          id={`medio-opcion-${o}`}
                          checked={ofrecida}
                          onChange={(v) =>
                            cambiar({ opcionesCobro: v ? [...form.opcionesCobro, o] : form.opcionesCobro.filter((x) => x !== o) })
                          }
                          label={ROTULO_OPCION[o]}
                        />
                      )
                      const selector = (f: FormaPrecio, rotulo: string) => {
                        const valor = form.listasPorForma[f] ?? (f === "credito_1pago" ? LISTA_IGUAL_QUE_EL_MEDIO : LISTA_POR_DEFECTO)
                        const opciones =
                          f === "credito_1pago"
                            ? [
                                { value: LISTA_IGUAL_QUE_EL_MEDIO, label: "Igual que crédito en cuotas" },
                                ...opcionesDeLista(valor === LISTA_IGUAL_QUE_EL_MEDIO ? LISTA_POR_DEFECTO : valor),
                              ]
                            : opcionesDeLista(valor)
                        return (
                          <Select
                            aria-label={`Lista de precios con ${rotulo}`}
                            value={valor}
                            disabled={!ofrecida}
                            onValueChange={(v) => cambiar({ listasPorForma: { ...form.listasPorForma, [f]: v } })}
                            options={opciones}
                          />
                        )
                      }
                      if (formas.length === 1) {
                        return (
                          <div key={o} className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:items-center">
                            {casilla}
                            {selector(o, ROTULO_OPCION[o])}
                          </div>
                        )
                      }
                      // Mercado Pago: el crédito elige una lista en 1 pago y otra en cuotas; la casilla habilita las dos.
                      return (
                        <div key={o} className="flex flex-col gap-2">
                          {casilla}
                          {formas.map((f) => (
                            <div key={f} className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:items-center pl-6">
                              <span className="text-sm" style={{ color: ofrecida ? "var(--ink)" : "var(--ink-soft)" }}>
                                {ROTULO_FORMA[f]}
                              </span>
                              {selector(f, ROTULO_FORMA[f])}
                            </div>
                          ))}
                          <p className="text-xs pl-6" style={{ color: "var(--ink-soft)" }}>
                            La lista de crédito en cuotas también se usa para las cuotas sin interés que se muestran en el catálogo.
                          </p>
                        </div>
                      )
                    })}
                    {errores.opcionesCobro && <p className="text-sm" style={{ color: "var(--red)" }}>{errores.opcionesCobro}</p>}
                    {errores.listaOnlineId && <p className="text-sm" style={{ color: "var(--red)" }}>{errores.listaOnlineId}</p>}
                  </div>
                ) : (
                  <Field
                    label="Lista de precios"
                    hint={`Se cobra el precio de esta lista si es menor que el de «${nombreReferencia}», la de referencia.`}
                    error={errores.listaOnlineId}
                  >
                    <Select
                      aria-label="Lista de precios"
                      value={form.listaOnlineId}
                      onValueChange={(v) => cambiar({ listaOnlineId: v })}
                      options={opcionesDeLista(form.listaOnlineId)}
                    />
                  </Field>
                )}

                {cuotasEnElProcesador(form.editandoSlug) && form.cuotasFilas.length > 0 && (
                  <div className="flex flex-col gap-2" role="note">
                    <p className="text-sm" style={{ color: "var(--ink)" }}>
                      Las cuotas de Mercado Pago se configuran en su cuenta. Hay{" "}
                      {form.cuotasFilas.length === 1 ? "una condición cargada" : `${form.cuotasFilas.length} condiciones cargadas`} en el admin que siguen aplicando.
                    </p>
                    <div>
                      <Button size="sm" variant="secondary" onClick={() => cambiar({ cuotasFilas: [] })}>
                        Quitar las cuotas del admin
                      </Button>
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-3">
                  <p className="text-sm font-semibold" style={{ color: "var(--ink)" }}>Mostrar el precio</p>
                  <div className="flex flex-col gap-1">
                    <Switch
                      id="medio-destacar"
                      label="Destacar en el catálogo"
                      checked={form.destacarEnCatalogo && puedeMostrarPrecio}
                      disabled={!puedeMostrarPrecio}
                      onCheckedChange={(v) => cambiar({ destacarEnCatalogo: v })}
                    />
                    <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                      Muestra «con {form.nombre || "este medio"}» bajo el precio en el catálogo. Solo un medio puede estar destacado.
                    </p>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Switch
                      id="medio-ficha"
                      label="Destacar en la ficha"
                      checked={form.mostrarEnFicha && puedeMostrarPrecio}
                      disabled={!puedeMostrarPrecio}
                      onCheckedChange={(v) => cambiar({ mostrarEnFicha: v })}
                    />
                    <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                      Agrega una línea con el precio de este medio en la ficha.
                    </p>
                  </div>
                  {errores.destacarEnCatalogo && <p className="text-sm" style={{ color: "var(--red)" }}>{errores.destacarEnCatalogo}</p>}
                </div>
              </div>
            )}

            {pestanaActual === "cuotas" && form.editandoSlug && (
              <div className="flex flex-col gap-3">
                <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                  Cada cantidad cobra el precio de su lista dividido en cuotas, sin recargo. Deben estar activadas en su cuenta del procesador.
                  «Desde $» exige ese total mínimo con impuestos (vacío: sin mínimo). Con «Tarjetas» puede limitarlas a algunas marcas.
                </p>
                {form.cuotasFilas.map((f, i) => (
                  <div key={i} className="flex flex-col gap-2">
                    <div className="grid grid-cols-2 sm:grid-cols-[5rem_1fr_1fr_7rem_auto] gap-2 items-end">
                      <Field label="Cuotas">
                        <Input
                          inputMode="numeric"
                          value={f.cuotas}
                          aria-label={`Cantidad de cuotas ${i + 1}`}
                          onChange={(e) =>
                            cambiar({ cuotasFilas: form.cuotasFilas.map((x, j) => (j === i ? { ...x, cuotas: e.target.value } : x)) })
                          }
                        />
                      </Field>
                      <Field label="Lista de precios">
                        <Select
                          aria-label={`Lista de precios de la fila ${i + 1}`}
                          value={f.listaId || LISTA_POR_DEFECTO}
                          onValueChange={(v) =>
                            cambiar({
                              cuotasFilas: form.cuotasFilas.map((x, j) => (j === i ? { ...x, listaId: v === LISTA_POR_DEFECTO ? "" : v } : x)),
                            })
                          }
                          options={[
                            { value: LISTA_POR_DEFECTO, label: "Seleccione una lista" },
                            ...listas.map((l) => ({ value: l.id, label: l.nombre })),
                            ...(f.listaId && !listas.some((l) => l.id === f.listaId)
                              ? [{ value: f.listaId, label: "Lista desactivada" }]
                              : []),
                          ]}
                        />
                      </Field>
                      <Field label="Desde $">
                        <Input
                          inputMode="decimal"
                          value={f.montoMinimo ?? ""}
                          aria-label={`Monto mínimo de la fila ${i + 1}`}
                          onChange={(e) =>
                            cambiar({ cuotasFilas: form.cuotasFilas.map((x, j) => (j === i ? { ...x, montoMinimo: e.target.value } : x)) })
                          }
                        />
                      </Field>
                      <Field label="Tarjetas">
                        <Select
                          aria-label={`Tarjetas de la fila ${i + 1}`}
                          value={f.marcas ? "elegir" : "todas"}
                          onValueChange={(v) =>
                            cambiar({
                              cuotasFilas: form.cuotasFilas.map((x, j) =>
                                j === i ? { ...x, marcas: v === "elegir" ? (x.marcas ?? []) : null } : x,
                              ),
                            })
                          }
                          options={[
                            { value: "todas", label: "Todas" },
                            { value: "elegir", label: "Elegir" },
                          ]}
                        />
                      </Field>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Quitar la fila ${i + 1}`}
                        onClick={() => cambiar({ cuotasFilas: form.cuotasFilas.filter((_, j) => j !== i) })}
                      >
                        Quitar
                      </Button>
                    </div>
                    {f.marcas && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1" role="group" aria-label={`Tarjetas elegidas de la fila ${i + 1}`}>
                        {MARCAS_TARJETA.map((m) => (
                          <CheckboxLabel
                            key={m.id}
                            id={`medio-cuotas-${i}-marca-${m.id}`}
                            checked={f.marcas?.includes(m.id) ?? false}
                            onChange={(v) =>
                              cambiar({
                                cuotasFilas: form.cuotasFilas.map((x, j) =>
                                  j === i
                                    ? { ...x, marcas: v ? [...(x.marcas ?? []), m.id] : (x.marcas ?? []).filter((y) => y !== m.id) }
                                    : x,
                                ),
                              })
                            }
                            label={m.nombre}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                <div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => cambiar({ cuotasFilas: [...form.cuotasFilas, { cuotas: "", listaId: "", montoMinimo: "", marcas: null }] })}
                  >
                    Agregar cantidad de cuotas
                  </Button>
                </div>
                {errores.cuotas && <p className="text-sm" style={{ color: "var(--red)" }}>{errores.cuotas}</p>}
              </div>
            )}

            {errores.general && <p className="text-sm" style={{ color: "var(--red)" }}>{errores.general}</p>}
          </div>
        )}
      </Dialog>

      <Dialog
        open={borrar !== null}
        onOpenChange={(open) => {
          if (!open) setBorrar(null)
        }}
        title="Eliminar medio de pago"
        description="Se elimina definitivamente. Si algún pedido ya lo eligió, no se podrá eliminar: desactívelo para conservar el historial."
        headerBorder={false}
        footer={
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={() => setBorrar(null)}>Cancelar</Button>
            <Button variant="danger" loading={guardando} onClick={() => void confirmarBorrar()}>Eliminar</Button>
          </div>
        }
      >
        {borrar && <p className="text-sm" style={{ color: "var(--ink)" }}>¿Eliminar el medio de pago &quot;{borrar.nombre}&quot;?</p>}
      </Dialog>
    </Card>
  )
}
