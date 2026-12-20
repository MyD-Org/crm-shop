"use client"

import { useEffect, useState } from "react"
import { Button, Card, Switch, useToast } from "@myd-org/ui"
import type { ConfigEnvio } from "@/lib/envios-validacion"
import { ReglasEnvioGratis } from "@/components/admin/envios/ReglasEnvioGratis"

// Envíos: el interruptor "Envío a domicilio" (se ofrece, con costo a coordinar) y, debajo, las reglas
// de envío gratis por zona (change `envio-gratis-por-zona`: localidades, provincias o todo el país,
// cada una con su mínimo). Rige para los pedidos NUEVOS. Cada guardado avisa al Shop (best-effort):
// si el aviso no llegó, el cambio igual quedó guardado y la tienda lo toma en su próximo ciclo.

const TITULO_SECCION = "text-xs font-semibold uppercase tracking-wider"

export function EnviosCard() {
  const [guardado, setGuardado] = useState<ConfigEnvio | null>(null)
  const [domicilioActivo, setDomicilioActivo] = useState(true)
  const [error, setError] = useState("")
  const [guardando, setGuardando] = useState(false)
  const [errorCarga, setErrorCarga] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    let vivo = true
    fetch("/api/admin/envios", { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as { envio?: ConfigEnvio } | null
        if (!vivo) return
        if (!res.ok || !json?.envio) setErrorCarga(true)
        else {
          setGuardado(json.envio)
          setDomicilioActivo(json.envio.domicilioActivo)
        }
      })
      .catch(() => vivo && setErrorCarga(true))
    return () => {
      vivo = false
    }
  }, [])

  async function guardar() {
    setGuardando(true)
    setError("")
    try {
      const res = await fetch("/api/admin/envios", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ domicilioActivo }),
      })
      const json = (await res.json().catch(() => null)) as { error?: string; propagado?: boolean; envio?: ConfigEnvio } | null
      if (!res.ok || !json?.envio) {
        setError(json?.error ?? "No pudimos guardar. Inténtelo nuevamente.")
        return
      }
      setGuardado(json.envio)
      setDomicilioActivo(json.envio.domicilioActivo)
      if (json.propagado === true) toast({ title: "Envío a domicilio guardado", tone: "success" })
      else toast({ title: "Envío a domicilio guardado", description: "El Shop se actualizará en el próximo ciclo.", tone: "warning" })
    } catch {
      setError("Error de conexión. Inténtelo nuevamente.")
    } finally {
      setGuardando(false)
    }
  }

  const sinCambios = guardado !== null && guardado.domicilioActivo === domicilioActivo

  return (
    <Card
      title="Envíos"
      description="Defina si la tienda ofrece envío a domicilio y dónde es gratis. Rige para los pedidos nuevos; los pedidos ya creados conservan la regla con la que se tomaron."
    >
      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-3">
          <h3 className={TITULO_SECCION} style={{ color: "var(--ink-faint)" }}>
            Envío a domicilio
          </h3>
          {errorCarga && (
            <p className="text-sm" role="alert" style={{ color: "var(--red)" }}>
              No pudimos cargar la configuración de envíos. Recargue la página.
            </p>
          )}
          {!guardado && !errorCarga && (
            <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
              Cargando…
            </p>
          )}
          {guardado && (
            <>
              <Switch
                id="envio-domicilio"
                checked={domicilioActivo}
                onCheckedChange={(v) => {
                  setDomicilioActivo(v)
                  setError("")
                }}
                label={domicilioActivo ? "Sí, la tienda ofrece envío a domicilio" : "No, solo retiro en el local"}
              />
              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                Con envío a domicilio activo, el cliente puede pedirlo y el costo se coordina con usted, salvo donde una regla de envío gratis
                lo haga gratis. Si lo desactiva, la tienda solo ofrece el retiro en el local.
              </p>
              {error && (
                <p className="text-sm" role="alert" style={{ color: "var(--red)" }}>
                  {error}
                </p>
              )}
              <div>
                <Button onClick={() => void guardar()} disabled={guardando || sinCambios}>
                  {guardando ? "Guardando…" : "Guardar"}
                </Button>
              </div>
            </>
          )}
        </section>

        <ReglasEnvioGratis />
      </div>
    </Card>
  )
}
