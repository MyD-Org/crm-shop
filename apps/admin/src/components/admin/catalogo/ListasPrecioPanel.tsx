"use client"

import { useCallback, useEffect, useState } from "react"
import { Info, Settings } from "lucide-react"
import { Alert, Badge, Button, Checkbox, Dialog, EmptyState, Field, Input, Select, Tooltip } from "@myd-org/ui"
import type { CambioPrecios } from "@/lib/precios-online-cambios"
import type { ConfigPrecios, ListaAlegraDto, ListaDto, MarcaDto } from "@/lib/precios-online-repo"
import type { EstadoFuente } from "@/lib/precios-fuente-repo"
import { AvisoFuenteTiendas } from "./AvisoFuenteTiendas"
import { VistaPreviaDialog } from "./VistaPreviaDialog"
import { FuentePreciosPanel, ID_MATRIZ_VINCULOS } from "./FuentePreciosPanel"
import { usoDelCalculo, type Vinculadas } from "./fuente-precios-ui"
import { BuscadorProducto, type ProductoElegido } from "./BuscadorProducto"
import { TEXTOS, fmtCoef } from "./precios-online-textos"
import { api, ErrorApi, type CategoriaDto } from "./tipos"

interface Props {
  categorias: CategoriaDto[]
  /** Se llama tras aplicar un cambio (la grilla y las alertas se recargan). */
  onCambio: () => void
}

/** `volver`: reabre el formulario de donde salió el cambio, con lo que se había cargado. */
type Previa = { cambios: CambioPrecios[]; titulo: string; nombre: string; volver?: () => void }
type FormLista = { id: string | null; nombre: string; coeficiente: string; orden: string; privada: boolean }
type FormEnlace = { listaId: string; clave: string }
type TipoAjuste = "producto" | "marca" | "categoria"
type FormAjuste = {
  listaId: string
  tipo: TipoAjuste
  marca: string
  categoriaId: string
  productos: ProductoElegido[]
  coeficiente: string
}

/** "1,6" -> "1.6": el servidor valida el formato. */
const aPunto = (v: string) => v.trim().replace(",", ".")

/**
 * Solapa "Listas", en tres partes: (1) «Fuente de precios», una tarjeta por tienda con los pasos
 * para usar los precios de Alegra (FuentePreciosPanel); (2) «Listas de Alegra por tienda», la
 * matriz lista web × tienda con la lista de Alegra de la cuenta de cada tienda; (3) «Cálculo del
 * CRM», plegable: alta, edición, referencia, activación y baja de las listas de precio online, sus
 * ajustes por producto, marca o categoría, los clientes de cuenta corriente de las privadas y los
 * umbrales. Ningún cambio del cálculo se aplica directo: todos pasan por la vista previa
 * (VistaPreviaDialog), que muestra el efecto y exige confirmación.
 */
export function ListasPrecioPanel({ categorias, onCambio }: Props) {
  const [listas, setListas] = useState<ListaDto[] | null>(null)
  const [config, setConfig] = useState<ConfigPrecios | null>(null)
  const [listasAlegra, setListasAlegra] = useState<ListaAlegraDto[]>([])
  const [marcas, setMarcas] = useState<MarcaDto[]>([])
  const [cuentasConAviso, setCuentasConAviso] = useState<string[]>([])
  const [enlace, setEnlace] = useState<FormEnlace | null>(null)
  const [confirmarPublica, setConfirmarPublica] = useState<ListaDto | null>(null)
  const [error, setError] = useState("")
  const [form, setForm] = useState<FormLista | null>(null)
  const [ajuste, setAjuste] = useState<FormAjuste | null>(null)
  const [errorForm, setErrorForm] = useState("")
  const [previa, setPrevia] = useState<Previa | null>(null)
  const [umbrales, setUmbrales] = useState({ confirmacion: "", retencion: "" })
  // Fuente de precios por tienda (vínculos con listas de Alegra por cuenta; el sitio de cada tienda se deduce).
  const [fuente, setFuente] = useState<EstadoFuente | null>(null)
  const [errorFuente, setErrorFuente] = useState("")
  const [avisoFuente, setAvisoFuente] = useState("")
  // Sección plegable del cálculo: null = según el modo de las tiendas (abierta si todas calculan).
  const [calculoAbierto, setCalculoAbierto] = useState<boolean | null>(null)
  // Sube con cada vínculo guardado: el panel de fuente prepara los precios de Alegra pendientes.
  const [versionFuente, setVersionFuente] = useState(0)

  const cargarFuente = useCallback(async () => {
    try {
      const r = await api<EstadoFuente>("/api/admin/precios-fuente/vinculos")
      setFuente(r)
      setErrorFuente("")
    } catch (err) {
      setErrorFuente(err instanceof ErrorApi ? err.message : TEXTOS.fuente.errorCarga)
    }
  }, [])

  const cargar = useCallback(async () => {
    void cargarFuente()
    try {
      const r = await api<{ listas: ListaDto[]; listasAlegra: ListaAlegraDto[]; cuentasConAviso?: string[]; config: ConfigPrecios; marcas?: MarcaDto[] }>("/api/admin/precios-online/listas")
      setListas(r.listas)
      setMarcas(r.marcas ?? [])
      setListasAlegra(r.listasAlegra)
      setCuentasConAviso(r.cuentasConAviso ?? [])
      setConfig(r.config)
      setUmbrales({ confirmacion: r.config.umbralConfirmacionPct.replace(".", ","), retencion: r.config.umbralRetencionPct.replace(".", ",") })
      setError("")
    } catch (err) {
      setError(err instanceof ErrorApi ? err.message : TEXTOS.grilla.errorCarga)
    }
  }, [cargarFuente])

  useEffect(() => {
    void (async () => {
      await cargar()
    })()
  }, [cargar])

  const nombreReferencia = listas?.find((l) => l.esReferencia)?.nombre ?? listas?.[0]?.nombre ?? ""

  const pedirPrevia = (cambios: CambioPrecios[], titulo: string, nombre?: string, volver?: () => void) =>
    setPrevia({ cambios, titulo, nombre: nombre ?? nombreReferencia, volver })

  const guardarLista = () => {
    if (!form) return
    const coeficiente = aPunto(form.coeficiente)
    const orden = form.orden.trim() === "" ? undefined : Number(form.orden)
    if (orden !== undefined && !Number.isInteger(orden)) {
      setErrorForm("El orden indicado no es válido.")
      return
    }
    const cambio: CambioPrecios = form.id
      ? { op: "editarLista", listaId: form.id, nombre: form.nombre, coeficiente, privada: form.privada, ...(orden !== undefined ? { orden } : {}) }
      : { op: "crearLista", nombre: form.nombre, coeficiente, privada: form.privada, ...(orden !== undefined ? { orden } : {}) }
    const anterior = form
    setErrorForm("")
    setForm(null)
    pedirPrevia([cambio], form.id ? `${TEXTOS.listas.editar}: ${form.nombre}` : TEXTOS.listas.nueva, form.nombre, () => setForm(anterior))
  }

  const guardarAjuste = () => {
    if (!ajuste) return
    const coeficiente = aPunto(ajuste.coeficiente)
    // Por producto: un cambio por producto elegido, todos en la misma vista previa.
    const cambios: CambioPrecios[] =
      ajuste.tipo === "producto"
        ? ajuste.productos.map((p) => ({ op: "upsertOverride", listaId: ajuste.listaId, tipo: "producto", alegraId: p.alegraId, coeficiente }))
        : ajuste.tipo === "marca"
          ? [{ op: "upsertOverride", listaId: ajuste.listaId, tipo: "marca", marca: ajuste.marca, coeficiente }]
          : [{ op: "upsertOverride", listaId: ajuste.listaId, tipo: "categoria", categoriaId: ajuste.categoriaId, coeficiente }]
    const lista = listas?.find((l) => l.id === ajuste.listaId)
    const anterior = ajuste
    setAjuste(null)
    pedirPrevia(cambios, TEXTOS.listas.nuevoAjuste, lista?.nombre, () => setAjuste(anterior))
  }

  const textoAjuste = (o: ListaDto["overrides"][number]) => {
    if (o.tipo === "producto") {
      const nombre = o.productoNombre ?? `${o.alegraId} (ya no está en el catálogo)`
      return `Producto ${nombre}${o.productoCodigo ? ` · ${o.productoCodigo}` : ""}`
    }
    if (o.tipo === "marca") return `Marca ${marcas.find((m) => m.clave === o.marca)?.nombre ?? o.marca}`
    return `Categoría ${o.categoriaNombre ?? ""}`
  }

  const [avanzados, setAvanzados] = useState(false)

  /** Ícono de información con la explicación del umbral (tooltip del DS; accesible con teclado). */
  const info = (texto: string) => (
    <Tooltip content={texto} side="top">
      <span tabIndex={0} role="img" aria-label={`${TEXTOS.listas.masInformacion}: ${texto}`} className="inline-flex">
        <Info size={14} aria-hidden="true" />
      </span>
    </Tooltip>
  )

  const guardarUmbrales = () => {
    setAvanzados(false)
    pedirPrevia(
      [{ op: "setUmbrales", confirmacionPct: aPunto(umbrales.confirmacion), retencionPct: aPunto(umbrales.retencion) }],
      TEXTOS.listas.umbrales,
    )
  }

  const [confirmarBaja, setConfirmarBaja] = useState<ListaDto | null>(null)

  /** "cuenta|id" -> la opción de la lista de Alegra elegida. */
  const claveAlegra = (x: { alegraAccount: string; alegraPriceListId: string }) => `${x.alegraAccount}|${x.alegraPriceListId}`
  const nombreCuenta = (x: ListaAlegraDto) => x.cuentaNombre ?? (x.alegraAccount === "principal" ? TEXTOS.listas.cuentaPrincipal : x.alegraAccount)
  const etiquetaAlegra = (x: ListaAlegraDto) => `${nombreCuenta(x)} · ${x.nombre} (${TEXTOS.listas.contactos(x.contactos)})`
  const nombreDelEnlace = (m: { alegraAccount: string; alegraPriceListId: string }) => {
    const x = listasAlegra.find((o) => claveAlegra(o) === claveAlegra(m))
    return x ? etiquetaAlegra(x) : `${m.alegraAccount} · Lista ${m.alegraPriceListId}`
  }
  /** Las listas de Alegra todavía libres (una lista de Alegra apunta a una sola lista online). */
  const alegraLibres = (listas ?? []).length === 0 ? listasAlegra : listasAlegra.filter((x) => !listas?.some((l) => l.mapeos.some((m) => claveAlegra(m) === claveAlegra(x))))

  const guardarEnlace = () => {
    if (!enlace || !enlace.clave) return
    const [alegraAccount, ...resto] = enlace.clave.split("|")
    const lista = listas?.find((l) => l.id === enlace.listaId)
    const cambio: CambioPrecios = { op: "setMapeo", alegraAccount, alegraPriceListId: resto.join("|"), listaId: enlace.listaId }
    const anterior = enlace
    setEnlace(null)
    pedirPrevia([cambio], TEXTOS.listas.agregarEnlace, lista?.nombre, () => setEnlace(anterior))
  }

  /** Guarda o quita (`alegraPriceListId = null`) el vínculo de una lista con una lista de Alegra de la cuenta. */
  const guardarVinculo = async (listaId: string, cuentaId: string, alegraPriceListId: string | null) => {
    setAvisoFuente("")
    try {
      await api("/api/admin/precios-fuente/vinculos", { method: "POST", body: JSON.stringify({ listaId, cuentaId, alegraPriceListId }) })
      setErrorFuente("")
      setAvisoFuente(TEXTOS.fuente.guardado)
      await cargarFuente()
      setVersionFuente((v) => v + 1)
    } catch (err) {
      setErrorFuente(err instanceof ErrorApi ? err.message : TEXTOS.fuente.errorGuardar)
    }
  }

  const cuentasFuente = fuente?.cuentas ?? []
  const listasActivas = (listas ?? []).filter((l) => l.activa)
  /** Listas web activas con lista de Alegra, por cuenta (paso 1 de cada tienda). */
  const vinculadas: Record<string, Vinculadas> = Object.fromEntries(
    cuentasFuente.map((c) => [
      c.id,
      { n: listasActivas.filter((l) => fuente?.vinculos.some((v) => v.listaId === l.id && v.cuentaId === c.id)).length, total: listasActivas.length },
    ]),
  )
  const uso = usoDelCalculo(cuentasFuente)
  const abierto = calculoAbierto ?? !uso.algunaEnAlegra

  /** Celda de la matriz: la lista de Alegra de la cuenta de la tienda para la lista web. */
  const celdaVinculo = (l: ListaDto, c: EstadoFuente["cuentas"][number]) => {
    if (!fuente) return null
    const vinculo = fuente.vinculos.find((v) => v.listaId === l.id && v.cuentaId === c.id)
    const opciones = fuente.listasAlegra[c.id] ?? []
    // Un vínculo a una lista que Alegra ya no devuelve se sigue mostrando.
    const conActual =
      vinculo && !opciones.some((o) => o.id === vinculo.alegraPriceListId)
        ? [...opciones, { id: vinculo.alegraPriceListId, nombre: vinculo.alegraPriceListNombre }]
        : opciones
    if (conActual.length === 0) return <p className="text-sm" style={{ color: "var(--ink-faint)" }}>{TEXTOS.fuente.sinListas}</p>
    return (
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <Select
            value={vinculo?.alegraPriceListId ?? ""}
            onValueChange={(v) => void guardarVinculo(l.id, c.id, v)}
            placeholder={TEXTOS.fuente.seleccione}
            options={conActual.map((o) => ({ value: o.id, label: o.nombre }))}
            aria-label={TEXTOS.fuente.selectLabel(l.nombre, c.tienda)}
          />
        </div>
        {vinculo && (
          <Button size="sm" variant="ghost" aria-label={TEXTOS.fuente.quitarLabel(l.nombre, c.tienda)} onClick={() => void guardarVinculo(l.id, c.id, null)}>
            {TEXTOS.fuente.quitar}
          </Button>
        )}
      </div>
    )
  }

  return (
    <section className="flex flex-col gap-6" aria-label={TEXTOS.listas.titulo}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-medium">{TEXTOS.listas.titulo}</h2>
        <Button onClick={() => setForm({ id: null, nombre: "", coeficiente: "", orden: "", privada: false })}>{TEXTOS.listas.nueva}</Button>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {listas && listas.length === 0 && <EmptyState title={TEXTOS.listas.sinListas} description={TEXTOS.ayudaGeneral} />}
      {errorFuente && <Alert tone="danger">{errorFuente}</Alert>}
      {fuente && fuente.cuentasConAviso.length > 0 && <Alert tone="warning">{TEXTOS.fuente.avisoListas(fuente.cuentasConAviso)}</Alert>}

      {/* 1. Fuente de precios: una tarjeta por tienda, con el paso que falta. */}
      {cuentasFuente.length > 0 && (
        <FuentePreciosPanel
          version={versionFuente}
          vinculadas={vinculadas}
          onCambio={() => {
            void cargarFuente()
            onCambio()
          }}
        />
      )}

      {/* 2. Listas de Alegra por tienda: lista web × tienda. */}
      {cuentasFuente.length > 0 && listas && listas.length > 0 && (
        <section id={ID_MATRIZ_VINCULOS} className="flex scroll-mt-4 flex-col gap-3" aria-labelledby="matriz-vinculos-titulo">
          <h3 id="matriz-vinculos-titulo" className="text-base font-medium">{TEXTOS.fuente.titulo}</h3>
          <p className="text-sm" style={{ color: "var(--ink-soft)" }}>{TEXTOS.fuente.ayuda}</p>
          {avisoFuente && <Alert tone="success">{avisoFuente}</Alert>}
          <div className="rounded-[var(--radius)] border px-4" style={{ borderColor: "var(--line)" }}>
            {/* En mobile cada fila se apila: la tienda va como rótulo de su celda. */}
            <table className="w-full text-sm">
              <thead className="hidden md:table-header-group">
                <tr style={{ color: "var(--ink-soft)" }}>
                  <th scope="col" className="py-2 pr-3 text-left font-normal">{TEXTOS.fuente.columnaLista}</th>
                  {cuentasFuente.map((c) => (
                    <th key={c.id} scope="col" className="py-2 pr-3 text-left font-normal">
                      <span className="flex flex-wrap items-center gap-2">
                        {TEXTOS.fuente.columnaTienda(c.tienda, c.nombre)}
                        {c.modo === "alegra" && <Badge tone="info">{TEXTOS.fuente.modoAlegra}</Badge>}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {listas.map((l, i) => (
                  <tr
                    key={l.id}
                    className={`flex flex-col gap-2 py-3 md:table-row md:py-0 ${i > 0 ? "border-t" : "md:border-t"}`}
                    style={{ borderColor: "var(--line)" }}
                  >
                    <th scope="row" className="text-left font-medium md:py-2 md:pr-3 md:align-middle">
                      <span className="flex flex-wrap items-center gap-2">
                        {l.nombre}
                        {l.esReferencia && <Badge tone="info">{TEXTOS.listas.referencia}</Badge>}
                        {l.privada && <Badge tone="warning">{TEXTOS.listas.privada}</Badge>}
                        {!l.activa && <Badge tone="neutral">{TEXTOS.listas.inactiva}</Badge>}
                      </span>
                    </th>
                    {cuentasFuente.map((c) => (
                      <td key={c.id} className="flex flex-col gap-1 md:table-cell md:min-w-[14rem] md:py-2 md:pr-3 md:align-middle">
                        <span className="text-xs md:hidden" style={{ color: "var(--ink-soft)" }} aria-hidden="true">
                          {TEXTOS.fuente.columnaTienda(c.tienda, c.nombre)}
                        </span>
                        {celdaVinculo(l, c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 3. Cálculo del CRM: plegable; cerrado si alguna tienda ya vende con los precios de Alegra. */}
      {listas && listas.length > 0 && (
        <details
          open={abierto}
          onToggle={(e) => setCalculoAbierto((e.currentTarget as HTMLDetailsElement).open)}
          className="rounded-[var(--radius)] border"
          style={{ borderColor: "var(--line)" }}
        >
          <summary className="cursor-pointer px-4 py-3 text-base font-medium">{TEXTOS.fuente.calculoTitulo}</summary>
          <div className="flex flex-col gap-4 px-4 pb-4">
            {cuentasFuente.length > 0 &&
              (uso.sinUso ? (
                <Alert tone="warning">{TEXTOS.fuente.calculoSinUso}</Alert>
              ) : (
                <p className="text-sm" style={{ color: "var(--ink-soft)" }}>{TEXTOS.fuente.calculoUsadoEn(uso.tiendas)}</p>
              ))}
            {listas?.map((l) => (
              <article key={l.id} className="flex flex-col gap-3 rounded-[var(--radius)] border p-4" style={{ borderColor: "var(--line)" }}>
                <header className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-medium">{l.nombre}</h3>
                  <span className="text-sm tabular-nums">× {fmtCoef(l.coeficiente)}</span>
                  {l.esReferencia && <Badge tone="info">{TEXTOS.listas.referencia}</Badge>}
                  {l.privada && <Badge tone="warning">{TEXTOS.listas.privada}</Badge>}
                  {!l.activa && <Badge tone="neutral">{TEXTOS.listas.inactiva}</Badge>}
                  <span className="flex-1" />
                  <Button size="sm" variant="outline" onClick={() => setForm({ id: l.id, nombre: l.nombre, coeficiente: fmtCoef(l.coeficiente), orden: String(l.orden), privada: l.privada })}>
                    {TEXTOS.listas.editar}
                  </Button>
                  {!l.esReferencia && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        l.privada
                          ? setConfirmarPublica(l)
                          : pedirPrevia([{ op: "editarLista", listaId: l.id, privada: true }], TEXTOS.listas.hacerPrivada, l.nombre)
                      }
                    >
                      {l.privada ? TEXTOS.listas.hacerPublica : TEXTOS.listas.hacerPrivada}
                    </Button>
                  )}
                  {!l.esReferencia && l.activa && (
                    <Button size="sm" variant="outline" onClick={() => pedirPrevia([{ op: "setReferencia", listaId: l.id }], TEXTOS.listas.marcarReferencia, l.nombre)}>
                      {TEXTOS.listas.marcarReferencia}
                    </Button>
                  )}
                  {!l.esReferencia && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => pedirPrevia([{ op: "editarLista", listaId: l.id, activa: !l.activa }], l.activa ? TEXTOS.listas.desactivar : TEXTOS.listas.activar, l.nombre)}
                    >
                      {l.activa ? TEXTOS.listas.desactivar : TEXTOS.listas.activar}
                    </Button>
                  )}
                  {!l.esReferencia && (
                    <Button size="sm" variant="danger" onClick={() => setConfirmarBaja(l)}>
                      {TEXTOS.listas.eliminar}
                    </Button>
                  )}
                </header>

                {l.privada && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-col">
                        <h4 className="text-sm" style={{ color: "var(--ink-soft)" }}>{TEXTOS.listas.enlaces}</h4>
                        <p className="text-xs" style={{ color: "var(--ink-faint)" }}>{TEXTOS.listas.enlacesLinea}</p>
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => setEnlace({ listaId: l.id, clave: "" })}>
                        {TEXTOS.listas.agregarEnlace}
                      </Button>
                    </div>
                    {l.mapeos.length === 0 ? (
                      <p className="text-sm" style={{ color: "var(--ink-faint)" }}>{TEXTOS.listas.sinEnlaces}</p>
                    ) : (
                      <ul className="flex flex-col gap-1">
                        {l.mapeos.map((m) => (
                          <li key={m.id} className="flex items-center gap-2 text-sm">
                            <span>{nombreDelEnlace(m)}</span>
                            <span className="flex-1" />
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                pedirPrevia(
                                  [{ op: "setMapeo", alegraAccount: m.alegraAccount, alegraPriceListId: m.alegraPriceListId, listaId: null }],
                                  TEXTOS.listas.quitarEnlace,
                                  l.nombre,
                                )
                              }
                            >
                              {TEXTOS.listas.quitarEnlace}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm" style={{ color: "var(--ink-soft)" }}>{TEXTOS.listas.ajustes}</h4>
                    <Button size="sm" variant="ghost" onClick={() => setAjuste({ listaId: l.id, tipo: "marca", marca: "", categoriaId: "", productos: [], coeficiente: "" })}>
                      {TEXTOS.listas.nuevoAjuste}
                    </Button>
                  </div>
                  {l.overrides.length === 0 ? (
                    <p className="text-sm" style={{ color: "var(--ink-faint)" }}>{TEXTOS.listas.sinAjustes}</p>
                  ) : (
                    <ul className="flex flex-col gap-1">
                      {l.overrides.map((o) => (
                        <li key={o.id} className="flex items-center gap-2 text-sm">
                          <span className="min-w-0 truncate">{textoAjuste(o)}</span>
                          <span className="tabular-nums">× {fmtCoef(o.coeficiente)}</span>
                          <span className="flex-1" />
                          <Button size="sm" variant="ghost" onClick={() => pedirPrevia([{ op: "borrarOverride", overrideId: o.id }], TEXTOS.listas.quitarAjuste, l.nombre)}>
                            {TEXTOS.listas.quitarAjuste}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            ))}
            {config && (
              <div>
                <Button variant="ghost" size="sm" onClick={() => setAvanzados(true)}>
                  <Settings size={14} aria-hidden="true" />
                  {TEXTOS.listas.ajustesAvanzados}
                </Button>
              </div>
            )}
          </div>
        </details>
      )}

      <Dialog
        open={avanzados}
        onOpenChange={setAvanzados}
        title={TEXTOS.listas.ajustesAvanzados}
        description={TEXTOS.listas.umbralAyuda}
        dismissible={false}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAvanzados(false)}>{TEXTOS.listas.cerrar}</Button>
            <Button onClick={guardarUmbrales}>{TEXTOS.listas.revisarCambio}</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          {/* Field.label del DS es solo texto: el ícono de información va junto al campo. */}
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Field label={TEXTOS.listas.umbralConfirmacion}>
                <Input inputMode="decimal" value={umbrales.confirmacion} onChange={(e) => setUmbrales((u) => ({ ...u, confirmacion: e.target.value }))} />
              </Field>
            </div>
            {info(TEXTOS.listas.umbralConfirmacionInfo)}
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Field label={TEXTOS.listas.umbralRetencion}>
                <Input inputMode="decimal" value={umbrales.retencion} onChange={(e) => setUmbrales((u) => ({ ...u, retencion: e.target.value }))} />
              </Field>
            </div>
            {info(TEXTOS.listas.umbralRetencionInfo)}
          </div>
        </div>
      </Dialog>

      <Dialog
        open={form !== null}
        onOpenChange={(v) => !v && setForm(null)}
        title={form?.id ? TEXTOS.listas.editar : TEXTOS.listas.nueva}
        dismissible={false}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setForm(null)}>{TEXTOS.listas.cancelar}</Button>
            <Button onClick={guardarLista}>{TEXTOS.listas.guardar}</Button>
          </div>
        }
      >
        {form && (
          <div className="flex flex-col gap-3">
            <AvisoFuenteTiendas contexto="calculo" />
            {errorForm && <Alert tone="danger">{errorForm}</Alert>}
            <Field label={TEXTOS.listas.nombre}>
              <Input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} maxLength={60} />
            </Field>
            <Field label={TEXTOS.listas.coeficiente} hint={TEXTOS.listas.coeficienteAyuda}>
              <Input inputMode="decimal" value={form.coeficiente} onChange={(e) => setForm({ ...form, coeficiente: e.target.value })} />
            </Field>
            <Field label={TEXTOS.listas.orden}>
              <Input inputMode="numeric" value={form.orden} onChange={(e) => setForm({ ...form, orden: e.target.value })} />
            </Field>
            <div className="flex flex-col gap-0.5">
              <label htmlFor="lista-privada" className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--ink)" }}>
                <Checkbox id="lista-privada" checked={form.privada} onCheckedChange={(v) => setForm({ ...form, privada: v === true })} />
                {TEXTOS.listas.privadaCampo}
              </label>
              <p className="text-xs pl-6" style={{ color: "var(--ink-soft)" }}>{TEXTOS.listas.privadaAyuda}</p>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog
        open={enlace !== null}
        onOpenChange={(v) => !v && setEnlace(null)}
        title={TEXTOS.listas.agregarEnlace}
        description={TEXTOS.listas.enlacesAyuda}
        dismissible={false}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEnlace(null)}>{TEXTOS.listas.cancelar}</Button>
            <Button onClick={guardarEnlace} disabled={!enlace?.clave}>{TEXTOS.listas.guardar}</Button>
          </div>
        }
      >
        {enlace && cuentasConAviso.length > 0 && <Alert tone="warning">{TEXTOS.listas.avisoListasAlegra(cuentasConAviso)}</Alert>}
        {enlace &&
          (alegraLibres.length === 0 ? (
            <Alert tone="warning">{TEXTOS.listas.sinListasAlegra}</Alert>
          ) : (
            <Field label={TEXTOS.listas.listaAlegra}>
              <Select
                value={enlace.clave}
                onValueChange={(v) => setEnlace({ ...enlace, clave: v })}
                placeholder={TEXTOS.listas.seleccioneListaAlegra}
                options={alegraLibres.map((x) => ({ value: claveAlegra(x), label: etiquetaAlegra(x) }))}
              />
            </Field>
          ))}
      </Dialog>

      <Dialog
        open={confirmarPublica !== null}
        onOpenChange={(v) => !v && setConfirmarPublica(null)}
        title={TEXTOS.listas.hacerPublica}
        description={confirmarPublica ? TEXTOS.listas.confirmarPublica(confirmarPublica.nombre, confirmarPublica.mapeos.length) : undefined}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmarPublica(null)}>{TEXTOS.listas.cancelar}</Button>
            <Button
              onClick={() => {
                if (!confirmarPublica) return
                const l = confirmarPublica
                setConfirmarPublica(null)
                pedirPrevia([{ op: "editarLista", listaId: l.id, privada: false }], TEXTOS.listas.hacerPublica, l.nombre)
              }}
            >
              {TEXTOS.listas.hacerPublica}
            </Button>
          </div>
        }
      />

      <Dialog
        open={ajuste !== null}
        onOpenChange={(v) => !v && setAjuste(null)}
        title={TEXTOS.listas.nuevoAjuste}
        description={TEXTOS.listas.ajustesAyuda}
        dismissible={false}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAjuste(null)}>{TEXTOS.listas.cancelar}</Button>
            <Button onClick={guardarAjuste} disabled={ajuste?.tipo === "producto" && ajuste.productos.length === 0}>
              {TEXTOS.listas.guardar}
            </Button>
          </div>
        }
      >
        {ajuste && (
          <div className="flex flex-col gap-3">
            <AvisoFuenteTiendas contexto="calculo" />
            <Field label="Tipo de ajuste">
              <Select
                value={ajuste.tipo}
                onValueChange={(v) => setAjuste({ ...ajuste, tipo: v as TipoAjuste })}
                options={[
                  { value: "producto", label: TEXTOS.listas.ajusteProducto },
                  { value: "marca", label: TEXTOS.listas.ajusteMarca },
                  { value: "categoria", label: TEXTOS.listas.ajusteCategoria },
                ]}
              />
            </Field>
            {ajuste.tipo === "producto" ? (
              <Field label="Producto" hint={TEXTOS.ajusteLote.remiteListas}>
                <BuscadorProducto elegidos={ajuste.productos} onCambiar={(p) => setAjuste({ ...ajuste, productos: p })} />
              </Field>
            ) : ajuste.tipo === "marca" ? (
              <Field label={TEXTOS.grilla.marca}>
                <Select
                  value={ajuste.marca}
                  onValueChange={(v) => setAjuste({ ...ajuste, marca: v })}
                  placeholder="Seleccione una marca"
                  options={marcas.map((m) => ({ value: m.clave, label: m.nombre }))}
                />
              </Field>
            ) : (
              <Field label={TEXTOS.grilla.categoria}>
                <Select
                  value={ajuste.categoriaId}
                  onValueChange={(v) => setAjuste({ ...ajuste, categoriaId: v })}
                  placeholder="Seleccione una categoría"
                  options={categorias.map((c) => ({ value: c.id, label: `${"— ".repeat(Math.max(0, c.nivel - 1))}${c.nombre}` }))}
                />
              </Field>
            )}
            <Field label={TEXTOS.listas.coeficiente} hint={TEXTOS.listas.coeficienteAyuda}>
              <Input inputMode="decimal" value={ajuste.coeficiente} onChange={(e) => setAjuste({ ...ajuste, coeficiente: e.target.value })} />
            </Field>
          </div>
        )}
      </Dialog>

      <Dialog
        open={confirmarBaja !== null}
        onOpenChange={(v) => !v && setConfirmarBaja(null)}
        title={TEXTOS.listas.eliminar}
        description={confirmarBaja ? TEXTOS.listas.confirmarEliminar(confirmarBaja.nombre, confirmarBaja.mapeos.length) : undefined}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmarBaja(null)}>{TEXTOS.listas.cancelar}</Button>
            <Button
              variant="danger"
              onClick={() => {
                if (!confirmarBaja) return
                const l = confirmarBaja
                setConfirmarBaja(null)
                pedirPrevia([{ op: "borrarLista", listaId: l.id }], `${TEXTOS.listas.eliminar}: ${l.nombre}`, l.nombre)
              }}
            >
              {TEXTOS.listas.eliminar}
            </Button>
          </div>
        }
      />

      {previa && (
        <VistaPreviaDialog
          open
          onClose={() => setPrevia(null)}
          onVolver={
            previa.volver &&
            (() => {
              previa.volver?.()
              setPrevia(null)
            })
          }
          cambios={previa.cambios}
          titulo={previa.titulo}
          nombreParaConfirmar={previa.nombre}
          onAplicado={() => {
            setPrevia(null)
            void cargar()
            onCambio()
          }}
        />
      )}
    </section>
  )
}
