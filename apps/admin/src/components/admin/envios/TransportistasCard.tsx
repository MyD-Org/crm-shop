"use client"

import { useEffect, useState } from "react"
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Select, Switch, useToast } from "@myd-org/ui"
import { ENTREGA_LABEL, TRANSPORTISTAS, transportistaPorId, type EntregaTransportista, type TransportistaDto } from "@/lib/transportistas"
import { api, ErrorApi } from "../catalogo/tipos"

// Transportistas (change `envios-multiproveedor`): uno por transportista y sucursal de origen. El
// formulario sale del catálogo `TRANSPORTISTAS`: sumar uno nuevo no toca esta pantalla.

const URL_API = "/api/admin/envios/transportistas"

type Sucursal = { slug: string; nombre: string; activa: boolean; cp: string | null }
interface Form {
  id: string | null
  proveedor: string
  sucursalOrigen: string
  servicios: string[]
  entregas: EntregaTransportista[]
  recargoPct: string
  recargoFijo: string
  gratisAplica: boolean
  itemAlegraId: string
  itemAlegraIva: string
  activo: boolean
  orden: number
}

const aTexto = (n: number) => String(n).replace(".", ",")
const formNuevo = (): Form => ({
  id: null,
  proveedor: TRANSPORTISTAS[0].id,
  sucursalOrigen: "",
  servicios: TRANSPORTISTAS[0].servicios.map((s) => s.id),
  entregas: [...TRANSPORTISTAS[0].entregas],
  recargoPct: "0",
  recargoFijo: "0",
  gratisAplica: true,
  itemAlegraId: "",
  itemAlegraIva: "21",
  activo: false,
  orden: 10,
})
const formDe = (t: TransportistaDto): Form => ({
  id: t.id,
  proveedor: t.proveedor,
  sucursalOrigen: t.sucursalOrigen,
  servicios: t.servicios,
  entregas: t.entregas,
  recargoPct: aTexto(t.recargoPct),
  recargoFijo: aTexto(t.recargoFijo),
  gratisAplica: t.gratisAplica,
  itemAlegraId: t.itemAlegraId ?? "",
  itemAlegraIva: aTexto(t.itemAlegraIva),
  activo: t.activo,
  orden: t.orden,
})

const alternar = <T,>(lista: T[], x: T, si: boolean) => (si ? [...lista, x] : lista.filter((y) => y !== x))

export function TransportistasCard() {
  const [lista, setLista] = useState<TransportistaDto[] | null>(null)
  const [credenciales, setCredenciales] = useState<string[] | null>(null)
  const [sucursales, setSucursales] = useState<Sucursal[]>([])
  const [errorCarga, setErrorCarga] = useState(false)
  const [form, setForm] = useState<Form | null>(null)
  const [error, setError] = useState<{ mensaje: string; campo?: string } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [version, setVersion] = useState(0)
  const { toast } = useToast()

  useEffect(() => {
    let vivo = true
    api<{ transportistas: TransportistaDto[]; credenciales: string[] | null }>(URL_API)
      .then((r) => {
        if (!vivo) return
        setLista(r.transportistas)
        setCredenciales(r.credenciales)
        setErrorCarga(false)
      })
      .catch(() => vivo && setErrorCarga(true))
    api<{ sucursales: Sucursal[] }>("/api/admin/sucursales")
      .then((r) => vivo && setSucursales(r.sucursales.filter((s) => s.activa)))
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [version])

  const nombreSucursal = (slug: string) => sucursales.find((s) => s.slug === slug)?.nombre ?? slug
  const cambiar = (c: Partial<Form>) => {
    setForm((f) => (f ? { ...f, ...c } : f))
    setError(null)
  }
  const errorDe = (campo: string) => (error?.campo === campo ? error.mensaje : undefined)

  async function enviar(accion: () => Promise<{ propagado?: boolean }>, titulo: string) {
    setOcupado(true)
    setError(null)
    try {
      const { propagado } = await accion()
      toast(propagado ? { title: titulo, tone: "success" } : { title: titulo, description: "El Shop se actualizará en el próximo ciclo.", tone: "warning" })
      setForm(null)
      setVersion((v) => v + 1)
    } catch (e) {
      setError(e instanceof ErrorApi ? { mensaje: e.message, campo: e.campo } : { mensaje: "No pudimos guardar. Inténtelo nuevamente." })
    } finally {
      setOcupado(false)
    }
  }

  const t = form ? transportistaPorId(form.proveedor) : null
  const CAMPOS_PROPIOS = ["sucursalOrigen", "servicios", "entregas", "recargoPct", "recargoFijo", "itemAlegraId", "itemAlegraIva"]

  return (
    <Card
      title="Transportistas"
      description="Ofrecen envío a todo el país con el precio del transportista. Cada sucursal despacha con su propia cuenta. Rige para los pedidos nuevos."
      action={
        !form ? (
          <Button variant="secondary" onClick={() => setForm(formNuevo())}>
            Agregar transportista
          </Button>
        ) : undefined
      }
    >
      {errorCarga && (
        <p className="text-sm" role="alert" style={{ color: "var(--red)" }}>
          No pudimos cargar los transportistas. Recargue la página.
        </p>
      )}
      {!lista && !errorCarga && (
        <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
          Cargando…
        </p>
      )}

      {!form && lista?.length === 0 && (
        <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
          Todavía no hay transportistas. Fuera de las zonas de envío en el día, el costo queda a coordinar.
        </p>
      )}
      {!form && lista && lista.length > 0 && (
        <ul className="flex flex-col gap-3">
          {lista.map((x) => (
            <li key={x.id} className="flex flex-col gap-2 rounded-lg border p-3" style={{ borderColor: "var(--border)" }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <strong style={{ color: "var(--ink)" }}>{x.nombre}</strong>
                  <Badge tone={x.activo ? "success" : "neutral"}>{x.activo ? "Activo" : "Inactivo"}</Badge>
                  {credenciales && !credenciales.includes(`${x.proveedor}:${x.sucursalOrigen}`) && <Badge tone="warning">Faltan las credenciales</Badge>}
                </div>
                <Button variant="secondary" size="sm" onClick={() => setForm(formDe(x))}>
                  Editar
                </Button>
              </div>
              <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
                Despacha {nombreSucursal(x.sucursalOrigen)} · {x.entregas.map((e) => ENTREGA_LABEL[e].toLowerCase()).join(" y ")}
                {x.recargoPct > 0 && ` · recargo ${aTexto(x.recargoPct)} %`}
                {x.recargoFijo > 0 && ` · recargo fijo $ ${aTexto(x.recargoFijo)}`}
              </p>
            </li>
          ))}
        </ul>
      )}

      {form && t && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field label="Transportista">
              <Select
                value={form.proveedor}
                disabled={form.id !== null}
                onValueChange={(proveedor) => {
                  const n = transportistaPorId(proveedor)
                  if (n) cambiar({ proveedor, servicios: n.servicios.map((s) => s.id), entregas: [...n.entregas] })
                }}
                options={TRANSPORTISTAS.map((x) => ({ value: x.id, label: x.nombre }))}
              />
            </Field>
            <Field label="Sucursal que despacha" hint="Necesita su código postal en Configuración > Sucursales." error={errorDe("sucursalOrigen")}>
              <Select
                value={form.sucursalOrigen}
                disabled={form.id !== null}
                placeholder="Seleccione una sucursal"
                onValueChange={(sucursalOrigen) => cambiar({ sucursalOrigen })}
                options={sucursales.map((s) => ({ value: s.slug, label: s.cp ? `${s.nombre} (CP ${s.cp})` : `${s.nombre} (sin código postal)` }))}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field label="Servicios" error={errorDe("servicios")}>
              <div className="flex flex-wrap gap-4">
                {t.servicios.map((s) => (
                  <label key={s.id} htmlFor={`servicio-${s.id}`} className="flex items-center gap-2 text-sm" style={{ color: "var(--ink)" }}>
                    <Checkbox
                      id={`servicio-${s.id}`}
                      checked={form.servicios.includes(s.id)}
                      onCheckedChange={(v) => cambiar({ servicios: alternar(form.servicios, s.id, v) })}
                    />
                    {s.nombre}
                  </label>
                ))}
              </div>
            </Field>
            <Field label="Formas de entrega" error={errorDe("entregas")}>
              <div className="flex flex-wrap gap-4">
                {t.entregas.map((e) => (
                  <label key={e} htmlFor={`entrega-${e}`} className="flex items-center gap-2 text-sm" style={{ color: "var(--ink)" }}>
                    <Checkbox id={`entrega-${e}`} checked={form.entregas.includes(e)} onCheckedChange={(v) => cambiar({ entregas: alternar(form.entregas, e, v) })} />
                    {ENTREGA_LABEL[e]}
                  </label>
                ))}
              </div>
            </Field>
            <Field label="Recargo (%)" hint="Se suma a la tarifa del transportista, por ejemplo para cubrir el embalaje." error={errorDe("recargoPct")}>
              <Input inputMode="decimal" value={form.recargoPct} onChange={(e) => cambiar({ recargoPct: e.target.value })} />
            </Field>
            <Field label="Recargo fijo ($)" error={errorDe("recargoFijo")}>
              <Input inputMode="decimal" value={form.recargoFijo} onChange={(e) => cambiar({ recargoFijo: e.target.value })} />
            </Field>
            <Field
              label="Ítem de Alegra del envío"
              hint="Id del servicio “Envío” en la cuenta de Alegra de la sucursal. Es obligatorio para activar."
              error={errorDe("itemAlegraId")}
            >
              <Input value={form.itemAlegraId} onChange={(e) => cambiar({ itemAlegraId: e.target.value })} />
            </Field>
            <Field label="IVA del envío (%)" hint="Confirme la alícuota con su contador." error={errorDe("itemAlegraIva")}>
              <Input inputMode="decimal" value={form.itemAlegraIva} onChange={(e) => cambiar({ itemAlegraIva: e.target.value })} />
            </Field>
          </div>
          <Switch
            id="transportista-gratis"
            checked={form.gratisAplica}
            onCheckedChange={(gratisAplica) => cambiar({ gratisAplica })}
            label="Respeta el envío gratis de la tienda"
          />
          {form.gratisAplica ? (
            <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
              Cuando a una compra le corresponde envío gratis, sale sin cargo la opción más económica. Las demás se cobran completas.
            </p>
          ) : (
            <Alert tone="warning" title="Se cobrará aunque la compra tenga envío gratis">
              Las reglas de envío gratis por provincia o para todo el país y los cupones de envío gratis no se aplicarán a este transportista.
            </Alert>
          )}
          <Switch
            id="transportista-activo"
            checked={form.activo}
            onCheckedChange={(activo) => cambiar({ activo })}
            label={form.activo ? "Activo: la tienda lo ofrece" : "Inactivo: la tienda no lo ofrece"}
          />
          {error && !CAMPOS_PROPIOS.includes(error.campo ?? "") && (
            <p className="text-sm" role="alert" style={{ color: "var(--red)" }}>
              {error.mensaje}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={ocupado}
              onClick={() =>
                void enviar(() => {
                  const { id, ...cuerpo } = form
                  return api(id ? `${URL_API}/${id}` : URL_API, { method: id ? "PUT" : "POST", body: JSON.stringify(cuerpo) })
                }, "Transportista guardado")
              }
            >
              {ocupado ? "Guardando…" : "Guardar"}
            </Button>
            <Button variant="ghost" disabled={ocupado} onClick={() => { setForm(null); setError(null) }}>
              Cancelar
            </Button>
            {form.id && (
              <Button variant="ghost" disabled={ocupado} onClick={() => void enviar(() => api(`${URL_API}/${form.id}`, { method: "DELETE" }), "Transportista eliminado")}>
                Eliminar
              </Button>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}
