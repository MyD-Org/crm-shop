import { after } from "next/server"
import { requireSeccion } from "@/lib/admin-route-guard"
import { validarEntradaCliente } from "@/lib/mostrador/clientes"
import { enviarClientesPendientes, traerDeAlegra } from "@/lib/mostrador/clientes-alegra"
import { buscarClientes, crearCliente } from "@/lib/mostrador/clientes-repo"
import { sucursalMostrador } from "@/lib/mostrador/contexto"
import { NO_STORE } from "@/lib/sucursales-respuestas"

// /api/admin/mostrador/clientes?sucursal= — GET ?q=: clientes de la cuenta de la sucursal (sin `q`, los
// últimos usados); con `alegra=1` antes los trae de Alegra. POST { id, nombre, documento?, iva?,
// telefono? }: lo crea. Queda guardado al responder; a Alegra se lleva después.

export const maxDuration = 60

const MAX_Q = 100

export async function GET(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response
  const { tenantId } = guard
  const params = new URL(req.url).searchParams
  const q = (params.get("q") ?? "").slice(0, MAX_Q)
  if (params.get("alegra") === "1" && !(await traerDeAlegra(tenantId, sucursal.config, q))) {
    return Response.json({ error: "Alegra no respondió.", code: "alegra" }, { status: 502, headers: NO_STORE })
  }
  after(() => enviarClientesPendientes(tenantId, sucursal.config.cuentaId))
  return Response.json(await buscarClientes(tenantId, sucursal.config, q), { headers: NO_STORE })
}

export async function POST(req: Request) {
  const guard = await requireSeccion(req, "mostrador")
  if (!guard.ok) return guard.response
  const sucursal = await sucursalMostrador(req, guard.tenantId)
  if (!sucursal.ok) return sucursal.response

  const entrada = validarEntradaCliente(await req.json().catch(() => null))
  if (!entrada) {
    return Response.json({ error: "Los datos del cliente no son válidos.", code: "invalid" }, { status: 400, headers: NO_STORE })
  }
  const { tenantId } = guard
  const r = await crearCliente(tenantId, sucursal.config, entrada, guard.user.id)
  if (r.kind === "existe") {
    return Response.json({ error: "Ya hay un cliente con ese documento.", code: "existe", cliente: r.cliente }, { status: 409, headers: NO_STORE })
  }
  after(() => enviarClientesPendientes(tenantId, sucursal.config.cuentaId))
  return Response.json({ cliente: r.cliente }, { status: 201, headers: NO_STORE })
}
