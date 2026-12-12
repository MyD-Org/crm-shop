"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Field, Input } from "@myd-org/ui";
import { documentoEnLinea } from "@/lib/facturacion";
import { RUTAS_MI_CUENTA } from "@/lib/mi-cuenta-nav";
import { useMarca, useRegistro } from "./MarcaProvider";

type Paso = "documento" | "codigo" | "confirmar";

export function VincularClient({
  volver,
  documentoSugerido = "",
  embebido = false,
  onVinculado,
  enviarAlAbrir = false,
}: {
  /** Ruta interna a la que volver al terminar (ej. "/checkout"). */
  volver?: string;
  /** Documento de facturación que ya coincide con un cliente: se precarga. */
  documentoSugerido?: string;
  /** Dentro de otra página (el checkout): sin card propia ni título. */
  embebido?: boolean;
  /** Vinculada: quien lo usa sigue en su página en vez de navegar a `volver`. */
  onVinculado?: () => void;
  /**
   * Embebido con el documento ya conocido: pide el código apenas se abre, sin
   * un segundo clic en "Enviarme el código" (quien abrió ya eligió vincular).
   */
  enviarAlAbrir?: boolean;
}) {
  const router = useRouter();
  const marca = useMarca();
  const r = useRegistro();
  const sinConexion = r("No pudimos conectarnos. Revise su conexión.", "No pudimos conectarnos. Revisá tu conexión.");
  /** Título y bajada de la card: todo el flujo vive en una sola card. */
  const titulo = r("Vincule su cuenta de cliente", "Vinculá tu cuenta de cliente");
  const bajada = r(
    `Compre con sus precios y condiciones de cliente de ${marca.nombre}.`,
    `Comprá con tus precios y condiciones de cliente de ${marca.nombre}.`,
  );
  const [paso, setPaso] = useState<Paso>("documento");
  const [documento, setDocumento] = useState(documentoSugerido);
  const [codigo, setCodigo] = useState("");
  const [cuenta, setCuenta] = useState<{ razonSocial?: string; documento?: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  // Guarda contra el doble montaje de StrictMode: un solo mail por apertura.
  const envioAutomatico = useRef(false);

  // Embebido con el documento ya conocido: no se lo vuelve a pedir.
  const documentoFijo = embebido && Boolean(documentoSugerido);

  useEffect(() => {
    if (!enviarAlAbrir || !documentoFijo || envioAutomatico.current) return;
    envioAutomatico.current = true;
    void solicitar();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo al abrir
  }, []);

  async function solicitar() {
    setCargando(true);
    setError(null);
    setAviso(null);
    try {
      const res = await fetch("/api/vinculacion/solicitar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documento }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? r("No pudimos enviarle el código.", "No pudimos enviarte el código."));
        return;
      }
      setPaso("codigo");
    } catch {
      setError(sinConexion);
    } finally {
      setCargando(false);
    }
  }

  /** Valida el código y muestra a qué cuenta se va a vincular, sin vincular todavía. */
  async function verificar() {
    setCargando(true);
    setError(null);
    try {
      const res = await fetch("/api/vinculacion/verificar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? "No pudimos validar el código.");
        return;
      }
      setCuenta({ razonSocial: json.razonSocial, documento: json.documento });
      setPaso("confirmar");
    } catch {
      setError(sinConexion);
    } finally {
      setCargando(false);
    }
  }

  async function confirmar() {
    setCargando(true);
    setError(null);
    try {
      const res = await fetch("/api/vinculacion/confirmar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? r("No pudimos vincular su cuenta.", "No pudimos vincular tu cuenta."));
        setCargando(false);
        return;
      }
      if (onVinculado) {
        onVinculado();
        return;
      }
      // Directo a donde tiene sentido seguir (el checkout si venía de ahí; si
      // no, el resumen de Mi cuenta: Facturación es sólo de cuenta corriente) y refresco de los Server Components: el header y los
      // precios pasan a resolverse con la lista del cliente recién vinculado.
      router.replace(volver ?? RUTAS_MI_CUENTA.resumen);
      router.refresh();
    } catch {
      setError(sinConexion);
      setCargando(false);
    }
  }

  /** La cuenta no es la suya: se anula el código y no se vincula nada. */
  async function cancelar() {
    setCargando(true);
    setError(null);
    try {
      await fetch("/api/vinculacion/cancelar", { method: "POST" });
    } catch {
      // Aunque falle, el código vence solo en 10 minutos y no se vinculó nada.
    }
    setCodigo("");
    setCuenta(null);
    setPaso("documento");
    setAviso(
      r(
        "No vinculamos ninguna cuenta. Si el documento es suyo pero los datos no coinciden, escríbanos.",
        "No vinculamos ninguna cuenta. Si el documento es tuyo pero los datos no coinciden, escribinos.",
      ),
    );
    setCargando(false);
  }

  const errorBox = error && (
    <p className="mt-4 rounded-lg bg-danger/5 p-3 text-sm text-danger">{error}</p>
  );

  /** Embebido, sin card: el título va como una línea en negrita. */
  const contenedor = (tituloCard: string, bajadaCard: string | null, hijos: ReactNode) =>
    embebido ? (
      <div>
        {bajadaCard && <p className="mb-4 text-sm text-muted">{bajadaCard}</p>}
        {hijos}
      </div>
    ) : (
      <Card title={tituloCard} description={bajadaCard ?? undefined}>
        {hijos}
      </Card>
    );

  if (paso === "confirmar") {
    return contenedor(
      r("¿Es su cuenta?", "¿Es tu cuenta?"),
      r("Confirme que es su cuenta de cliente antes de vincularla.", "Confirmá que es tu cuenta de cliente antes de vincularla."),
      <>
        <p className="text-sm text-muted">
          Encontramos la cuenta de{" "}
          <span className="font-medium text-text">{cuenta?.razonSocial ?? "cliente"}</span>
          {cuenta?.documento ? ` (${documentoEnLinea(cuenta.documento)})` : ""}.
        </p>

        {errorBox}

        <div className="mt-5 flex items-center gap-4">
          <Button onClick={confirmar} disabled={cargando}>
            {cargando ? "Vinculando…" : "Sí, vincular"}
          </Button>
          <Button variant="secondary" onClick={cancelar} disabled={cargando}>
            No es mi cuenta
          </Button>
        </div>
      </>,
    );
  }


  return contenedor(
    titulo,
    embebido ? null : bajada,
    <>
      {aviso && <p className="mb-4 rounded-lg bg-elevated p-3 text-sm text-text">{aviso}</p>}
      {paso === "documento" && documentoFijo ? (
        <>
          {/* Con envío automático el texto ya lo mostró quien lo abrió. */}
          {enviarAlAbrir ? (
            cargando && <p className="text-sm text-muted">Enviando el código…</p>
          ) : (
            <p className="text-sm text-muted">
              {r(
                "Le enviaremos un código al email registrado en su cuenta de cliente.",
                "Te mandamos un código al email registrado en tu cuenta de cliente.",
              )}
            </p>
          )}
          {errorBox}
          {(!enviarAlAbrir || (error && !cargando)) && (
            <Button className="mt-4" onClick={solicitar} disabled={cargando}>
              {cargando ? "Enviando…" : enviarAlAbrir ? "Reintentar" : "Enviarme el código"}
            </Button>
          )}
        </>
      ) : paso === "documento" ? (
        <>
          {/*
            Quien llega hasta acá es porque el match automático por email no
            encontró su cuenta. Se acepta cualquier documento (CUIT, DNI, CPF,
            CNPJ, CI, RUC): el servidor lo busca en Alegra en todas sus formas.
          */}
          <div className="max-w-xs">
            <Field
              label="Documento"
              hint={r(
                "Le enviaremos un código al email registrado en su cuenta.",
                "Te mandamos un código al email registrado en tu cuenta.",
              )}
            >
              <Input
                value={documento}
                onChange={(e) => setDocumento(e.target.value.slice(0, 20))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && documento.trim() && !cargando) solicitar();
                }}
                placeholder="CUIT, DNI, CPF, RUC…"
                autoComplete="off"
              />
            </Field>
          </div>

          {errorBox}

          <Button className="mt-5" onClick={solicitar} disabled={!documento.trim() || cargando}>
            {cargando ? "Buscando…" : "Enviarme el código"}
          </Button>
        </>
      ) : (
        <>
          {/*
            No se nombra la casilla a la que fue el código, ni siquiera
            enmascarada: decir "se lo mandamos a j***@empresa.com" confirma que
            ese documento es cliente nuestro, y un CUIT lo puede escribir
            cualquiera (es público). Ver el bloque de RESPUESTA UNIFORME en
            lib/vinculacion.ts.

            El costo es real: el cliente no sabe qué casilla abrir. Por eso la
            salida ("escríbanos") es parte del diseño, no un adorno — sin ella,
            quien tiene cargado un mail viejo queda sin camino.
          */}
          <p className="text-sm text-muted">
            {r(
              "Si el documento está registrado, le enviamos un código de 6 dígitos al email de su cuenta. Vence en 10 minutos. ¿No le llegó? Escríbanos.",
              "Si el documento está registrado, te mandamos un código de 6 dígitos al email de tu cuenta. Vence en 10 minutos. ¿No te llegó? Escribinos.",
            )}
          </p>

          <div className="mt-4 max-w-[12rem]">
            <Field label="Código">
              <Input
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && codigo.length === 6 && !cargando) verificar();
                }}
                placeholder="000000"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="text-center text-lg font-bold tracking-[0.3em]"
              />
            </Field>
          </div>

          {errorBox}

          <div className="mt-5 flex items-center gap-4">
            <Button onClick={verificar} disabled={codigo.length !== 6 || cargando}>
              {cargando ? "Validando…" : "Continuar"}
            </Button>
            {!documentoFijo && (
            <Button
              variant="link"
              onClick={() => {
                setPaso("documento");
                setCodigo("");
                setError(null);
              }}
            >
              Usar otro documento
            </Button>
            )}
          </div>
        </>
      )}
    </>,
  );
}
