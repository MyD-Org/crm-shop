"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft } from "lucide-react"
import { Alert, Button, Field, Input, RadioGroup } from "@myd-org/ui"
import { CONDICIONES_IVA, leerDocumento, MAX_NOMBRE_CLIENTE, telefonoValido, type ClienteMostrador } from "@/lib/mostrador/clientes"
import { crearCliente } from "./api"
import { DatosCliente } from "./DatosCliente"
import { ID_SUBVISTA } from "./subvista"

const OPCIONES_IVA = Object.entries(CONDICIONES_IVA).map(([value, label]) => ({ value, label }))

interface NuevoClienteProps {
  sucursal: string
  inicial: { nombre: string; documento: string; telefono: string }
  onListo: (c: ClienteMostrador) => void
  onVolver: () => void
}

/** Alta corta: sólo el nombre es obligatorio. La condición de IVA se pide únicamente con CUIT. */
export function NuevoCliente({ sucursal, inicial, onListo, onVolver }: NuevoClienteProps) {
  const [d, setD] = useState(inicial)
  const [iva, setIva] = useState<string | undefined>()
  // Los errores aparecen al guardar, no mientras se escribe.
  const [revisar, setRevisar] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [falla, setFalla] = useState<{ error: string; existente: ClienteMostrador | null } | null>(null)
  // El mismo id en cada reintento: si el primero llegó a guardarse, no se crea dos veces.
  const id = useRef("")
  const formulario = useRef<HTMLFormElement>(null)
  const aviso = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.getElementById(ID_SUBVISTA)?.scrollIntoView({ block: "start" })
    formulario.current?.querySelector("input")?.focus({ preventScroll: true })
  }, [])

  // En el celular el aviso puede quedar debajo del borde y parecer que «Guardar» no hizo nada.
  useEffect(() => {
    if (falla) aviso.current?.scrollIntoView({ block: "nearest" })
  }, [falla])

  const doc = leerDocumento(d.documento)
  const conCuit = doc.ok && doc.tipo === "CUIT"
  const errores = {
    nombre: d.nombre.trim() ? undefined : "Ingrese el nombre.",
    documento: doc.ok ? undefined : doc.error,
    iva: conCuit && !iva ? "Seleccione la condición frente al IVA." : undefined,
    telefono: telefonoValido(d.telefono) ? undefined : "Revise el teléfono: lleva al menos 8 números.",
  }
  const error = revisar ? errores : { nombre: undefined, documento: undefined, iva: undefined, telefono: undefined }

  const escribir = (campo: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setFalla(null)
    setD((previo) => ({ ...previo, [campo]: e.target.value }))
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    if (guardando) return
    setRevisar(true)
    if (Object.values(errores).some(Boolean)) return
    id.current ||= crypto.randomUUID()
    setGuardando(true)
    setFalla(null)
    const r = await crearCliente(sucursal, { id: id.current, ...d, ...(conCuit && { iva }) })
    setGuardando(false)
    if (r.ok) return onListo(r.cliente)
    setFalla(r)
  }

  const existente = falla?.existente
  return (
    <section id={ID_SUBVISTA} aria-labelledby="nuevo-titulo" className="flex w-full max-w-2xl flex-col gap-4">
      <Button variant="ghost" onClick={onVolver} className="-ml-3 min-h-11 self-start"><ArrowLeft size={18} aria-hidden /> Volver a buscar</Button>
      <h2 id="nuevo-titulo" className="text-xl font-semibold leading-snug">Cliente nuevo</h2>
      <form ref={formulario} onSubmit={guardar} noValidate className="flex flex-col gap-4">
        <Field label="Nombre o razón social" error={error.nombre}>
          <Input value={d.nombre} onChange={escribir("nombre")} maxLength={MAX_NOMBRE_CLIENTE} autoComplete="off" autoCapitalize="words" enterKeyHint="next" className="h-12 text-base" />
        </Field>
        <Field label="CUIT o DNI (opcional)" hint="Para factura A hace falta el CUIT." error={error.documento}>
          <Input value={d.documento} onChange={escribir("documento")} maxLength={20} inputMode="numeric" autoComplete="off" className="h-12 text-base" />
        </Field>
        {conCuit && (
          <div className="flex flex-col gap-1">
            <RadioGroup legend="Condición frente al IVA" options={OPCIONES_IVA} value={iva ?? ""} onValueChange={(v) => { setFalla(null); setIva(v) }} />
            {error.iva && <p role="alert" className="text-sm" style={{ color: "var(--red)" }}>{error.iva}</p>}
          </div>
        )}
        <Field label="Teléfono (opcional)" error={error.telefono}>
          <Input value={d.telefono} onChange={escribir("telefono")} maxLength={30} type="tel" autoComplete="off" className="h-12 text-base" />
        </Field>
        <div ref={aviso} className="scroll-mb-24 empty:hidden">
          {existente ? (
            <Alert tone="warning">
              <span className="flex flex-col items-start gap-3">
                Ya hay un cliente con ese documento:
                <DatosCliente c={existente} />
                <Button onClick={() => onListo(existente)} className="h-11">Usar este cliente</Button>
              </span>
            </Alert>
          ) : falla && <Alert tone="danger">{falla.error}</Alert>}
        </div>
        {!existente && <Button type="submit" loading={guardando} className="h-12 text-base">Guardar y usar en el pedido</Button>}
      </form>
    </section>
  )
}
