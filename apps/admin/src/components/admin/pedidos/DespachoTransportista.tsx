"use client"

import { useCallback, useEffect, useState } from "react"
import { Alert, Badge, Button, Dialog, Field, Input, Select, useToast } from "@myd-org/ui"
import type { AccionDespacho, DespachoDto, FormularioDespacho } from "@/lib/envio-despacho"
import type { PedidoDetalleDto } from "@/lib/pedidos-repo"
import { puedeTransicionar, type EstadoPedido } from "@/lib/pedidos-transiciones"
import { PROVINCIAS, claveProvincia } from "@/lib/provincias"
import { fmtFechaPedido } from "./format"
import { useCambiarEstado } from "./useCambiarEstado"

// Despacho por transportista: el operador revisa los datos y los carga en la cuenta del comercio; después paga e
// imprime la etiqueta en la web del transportista y anota acá el número de seguimiento. Nada es automático: ni la
// carga al cobrarse, ni el paso a "En camino".

const OPCIONES_PROVINCIA = PROVINCIAS.map((p) => ({ value: claveProvincia(p), label: p }))
const ERROR = "No se pudo procesar el envío. Inténtelo nuevamente."

interface Props {
  pedido: PedidoDetalleDto
  onChanged: (pedido: PedidoDetalleDto) => void
  onConflicto: () => void
}

export function DespachoTransportista({ pedido, onChanged, onConflicto }: Props) {
  const { toast } = useToast()
  const [despacho, setDespacho] = useState<DespachoDto | null>(null)
  const [fallo, setFallo] = useState(false)
  const [accion, setAccion] = useState<AccionDespacho | null>(null)
  const [form, setForm] = useState<FormularioDespacho | null>(null)
  const [campoMal, setCampoMal] = useState<{ campo: string; error: string } | null>(null)
  const [tracking, setTracking] = useState("")
  const [ocupado, setOcupado] = useState(false)
  // El envío que se veía al abrir «Volver a cargar»: es el que el operador revisó o anuló.
  const [reemplaza, setReemplaza] = useState("")
  const cambio = useCambiarEstado<{ id: string; estado: EstadoPedido }>({
    onChanged: (p) => onChanged(p as unknown as PedidoDetalleDto),
    onConflicto,
  })

  const url = `/api/admin/pedidos/${pedido.id}/envio`
  const recibir = useCallback((d: DespachoDto) => {
    setDespacho(d)
    setTracking(d.envio?.tracking ?? "")
    setFallo(false)
  }, [])
  const cargarEstado = useCallback(async () => {
    const res = await fetch(url, { cache: "no-store" }).catch(() => null)
    const d = res?.ok ? ((await res.json().catch(() => null)) as DespachoDto | null) : null
    if (d) recibir(d)
    else setFallo(true)
  }, [url, recibir])
  useEffect(() => {
    void (async () => {
      await cargarEstado()
    })()
  }, [cargarEstado])

  const t = pedido.transporte
  if (!t) return null
  if (!despacho) {
    return fallo ? (
      <Alert tone="danger" title="No se pudo consultar el envío">
        <Button variant="ghost" onClick={() => void cargarEstado()}>Reintentar</Button>
      </Alert>
    ) : (
      <p className="text-sm" style={{ color: "var(--ink-faint)" }}>Consultando el envío…</p>
    )
  }

  const { envio } = despacho
  const despachable = pedido.estado === "confirmado" || pedido.estado === "preparacion"
  const aDomicilio = t.entrega === "domicilio"

  async function enviar(metodo: "POST" | "PATCH", cuerpo: unknown): Promise<DespachoDto | null> {
    setOcupado(true)
    setCampoMal(null)
    const res = await fetch(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) }).catch(() => null)
    const body = (res ? await res.json().catch(() => null) : null) as (DespachoDto & { error?: string; campo?: string }) | null
    setOcupado(false)
    if (res?.ok && body) {
      recibir(body)
      return body
    }
    const error = body?.error ?? ERROR
    if (body?.campo) setCampoMal({ campo: body.campo, error })
    toast({ title: error, tone: "danger" })
    // Sin un campo que corregir, el estado pudo cambiar (otro operador, o la tienda no llegó a contestar).
    if (!body?.campo) {
      setAccion(null)
      await cargarEstado()
    }
    return null
  }

  async function despachar(a: AccionDespacho, formulario: FormularioDespacho) {
    const d = await enviar("POST", { accion: a, formulario, ...(a === "reemplazar" ? { referencia: reemplaza } : {}) })
    if (!d) return
    setAccion(null)
    if (d.envio?.estado === "cargado") toast({ title: "El envío quedó cargado.", tone: "success" })
  }

  async function guardarTracking() {
    const primero = !envio?.tracking
    if (await enviar("PATCH", { tracking })) {
      toast({ title: primero ? "Número guardado. Se le avisa al comprador por email." : "Número actualizado.", tone: "success" })
    }
  }

  function abrir(a: AccionDespacho) {
    setForm(despacho!.formulario)
    setCampoMal(null)
    setReemplaza(despacho!.envio?.referencia ?? "")
    setAccion(a)
  }

  const campo = (k: keyof FormularioDespacho, label: string, extra: { numerico?: boolean; max?: number } = {}) => (
    <Field label={label} error={campoMal?.campo === k ? campoMal.error : undefined}>
      <Input
        value={form?.[k] ?? ""}
        inputMode={extra.numerico ? "numeric" : undefined}
        maxLength={extra.max}
        disabled={ocupado}
        onChange={(e) => setForm((f) => f && { ...f, [k]: e.target.value })}
      />
    </Field>
  )

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p style={{ color: "var(--ink)" }}>{t.nombre}{aDomicilio ? " · A domicilio" : " · A sucursal"}</p>

      {pedido.estado === "cancelado" && envio && envio.estado !== "error" && (
        <Alert tone="warning" title={envio.estado === "cargado" ? "Anule el envío en la web del transportista" : "Revise el envío en la web del transportista"}>
          {envio.estado === "cargado"
            ? `El pedido está cancelado, pero el envío ${envio.referencia} se cargó. Cancelar el pedido no lo anula.`
            : `El pedido está cancelado, pero el envío ${envio.referencia} pudo haberse cargado. Si figura, anúlelo.`}
        </Alert>
      )}

      {!envio && !despachable && pedido.estado === "pendiente" && (
        <p style={{ color: "var(--ink-soft)" }}>El envío se puede cargar cuando el pedido esté confirmado.</p>
      )}
      {!envio && despachable && (
        <>
          {pedido.pagoEstado !== "pagado" && (
            <Alert tone="warning" title="El pago no figura registrado">Verifíquelo antes de despachar.</Alert>
          )}
          <Button onClick={() => abrir("cargar")}>Cargar envío</Button>
        </>
      )}

      {envio?.estado === "cargando" && (
        <>
          <p style={{ color: "var(--ink-soft)" }}>El envío {envio.referencia} se está cargando.</p>
          <Button variant="ghost" onClick={() => void cargarEstado()}>Actualizar</Button>
          <p className="text-xs" style={{ color: "var(--ink-faint)" }}>Si pasaron más de dos minutos, puede reintentarlo.</p>
        </>
      )}
      {envio?.estado === "error" && (
        <>
          <Alert tone="danger" title="El transportista no aceptó el envío">{envio.error ?? "Revise los datos."}</Alert>
          {despachable && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => abrir("reintentar")}>Corregir y reintentar</Button>
              <Button variant="ghost" onClick={() => abrir("reemplazar")}>Cargar con otro número</Button>
            </div>
          )}
        </>
      )}
      {envio?.estado === "sin_confirmar" && (
        <Alert tone="warning" title="No se sabe si el envío se cargó">
          {envio.error ?? "El transportista no respondió."} Al reintentar se mandan los mismos datos con el número {envio.referencia}.
          Si sigue igual, búsquelo en la web del transportista: si no figura, o si lo anula, puede volver a cargarlo.
        </Alert>
      )}
      {(envio?.estado === "sin_confirmar" || envio?.estado === "cargando") && despachable && (
        <Button variant={envio.estado === "cargando" ? "ghost" : "primary"} loading={ocupado} onClick={() => void despachar("reintentar", despacho.formulario)}>
          Reintentar
        </Button>
      )}
      {envio?.estado === "sin_confirmar" && despachable && (
        <Button variant="ghost" disabled={ocupado} onClick={() => abrir("reemplazar")}>Volver a cargar</Button>
      )}

      {envio?.estado === "cargado" && pedido.estado !== "cancelado" && (
        <>
          <div className="flex items-center gap-2">
            <Badge tone="success">Cargado</Badge>
            <span style={{ color: "var(--ink-soft)" }}>
              {[envio.referencia, envio.cargadoPor, envio.cargadoEn && fmtFechaPedido(envio.cargadoEn)].filter(Boolean).join(" · ")}
            </span>
          </div>
          {!envio.tracking && (
            <ol className="list-decimal pl-5" style={{ color: "var(--ink-soft)" }}>
              <li>Ingrese a la web del transportista y busque el envío {envio.referencia}.</li>
              <li>Páguelo e imprima la etiqueta.</li>
              <li>Pegue la etiqueta y lleve el paquete a la sucursal.</li>
              <li>Anote abajo el número de seguimiento.</li>
            </ol>
          )}
          <Field label="Número de seguimiento" error={campoMal?.campo === "tracking" ? campoMal.error : undefined}>
            <Input value={tracking} maxLength={60} disabled={ocupado} onChange={(e) => setTracking(e.target.value)} />
          </Field>
          <Button
            variant={envio.tracking ? "ghost" : "primary"}
            loading={ocupado && accion === null}
            disabled={!tracking.trim() || tracking.trim() === envio.tracking}
            onClick={() => void guardarTracking()}
          >
            Guardar número
          </Button>
          {envio.tracking && puedeTransicionar(pedido.estado, "en_camino", "envio") && (
            <Button loading={cambio.guardando} onClick={() => cambio.pedirCambio({ id: pedido.id, estado: pedido.estado }, "en_camino", pedido.factura !== null)}>
              Pasar el pedido a «En camino»
            </Button>
          )}
          {despachable && <Button variant="ghost" onClick={() => abrir("reemplazar")}>Volver a cargar</Button>}
        </>
      )}

      <Dialog
        dismissible={false}
        open={accion !== null}
        onOpenChange={(open) => { if (!open && !ocupado) setAccion(null) }}
        title={accion === "reemplazar" ? "Volver a cargar el envío" : "Cargar envío"}
        description={
          accion === "reemplazar"
            ? `Se crea un envío nuevo, con otro número, y ${reemplaza} deja de seguirse. Verifique antes en la web del transportista que ${reemplaza} no figure o esté anulado: si no, quedan los dos.`
            : `Revise los datos. Se cargan en la cuenta de ${t.nombre} del comercio.`
        }
        headerBorder={false}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAccion(null)} disabled={ocupado}>Volver</Button>
            <Button loading={ocupado} onClick={() => accion && form && void despachar(accion, form)}>
              {accion === "reemplazar" ? "Ya lo verifiqué, volver a cargar" : "Cargar envío"}
            </Button>
          </div>
        }
      >
        {form && (
          <div className="flex flex-col gap-3">
            {campo("nombre", "Nombre de quien recibe", { max: 80 })}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {campo("telefono", "Teléfono", { max: 30 })}
              {campo("email", "Email", { max: 120 })}
            </div>
            {aDomicilio ? (
              <>
                <p className="text-xs" style={{ color: "var(--ink-soft)" }}>Dirección que escribió el comprador: {pedido.entrega.direccion ?? "—"}</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="col-span-2">{campo("calle", "Calle", { max: 80 })}</div>
                  {campo("altura", "Altura", { max: 10 })}
                  {campo("cp", "Código postal", { max: 8 })}
                  {campo("piso", "Piso", { max: 10 })}
                  {campo("depto", "Depto.", { max: 10 })}
                  <div className="col-span-2">{campo("ciudad", "Ciudad", { max: 80 })}</div>
                </div>
                <Field label="Provincia" error={campoMal?.campo === "provincia" ? campoMal.error : undefined}>
                  <Select
                    options={OPCIONES_PROVINCIA}
                    value={form.provincia}
                    onValueChange={(v) => setForm((f) => f && { ...f, provincia: v })}
                    placeholder="Seleccione…"
                    disabled={ocupado}
                  />
                </Field>
              </>
            ) : (
              <p style={{ color: "var(--ink-soft)" }}>
                Retira en {[t.sucursal?.nombre, t.sucursal?.direccion].filter(Boolean).join(" — ")}.
              </p>
            )}
            {despacho.bultoEstimado && (
              <Alert tone="warning" title="Peso y medidas estimados">
                Algún producto no los tiene cargados y se usaron los valores típicos de su categoría. Pese y mida el paquete.
              </Alert>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {campo("pesoG", "Peso (g)", { numerico: true, max: 6 })}
              {campo("altoCm", "Alto (cm)", { numerico: true, max: 3 })}
              {campo("anchoCm", "Ancho (cm)", { numerico: true, max: 3 })}
              {campo("largoCm", "Largo (cm)", { numerico: true, max: 3 })}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  )
}
