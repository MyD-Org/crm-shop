"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card } from "@myd-org/ui";
import { FacturacionForm, type PerfilFacturacionUI } from "@/components/FacturacionForm";
import { CompletarFacturacionDialog } from "@/components/checkout/CompletarFacturacionDialog";
import { useRegistro } from "@/components/MarcaProvider";
import type { DatosDelContactoPublico } from "@/lib/datos-del-contacto";
import { useAlOcultar } from "@/lib/use-al-ocultar";
import { CuentaClienteCard } from "./CuentaClienteCard";
import { DatosPersonalesCard } from "./DatosPersonalesCard";

/**
 * "Mis datos" para quien tiene sesión de Clerk: datos personales (nombre y
 * correo, los administra Clerk), facturación (el formulario de siempre, bloqueado si la cuenta está
 * vinculada: Alegra es la fuente de verdad) y la cuenta de cliente.
 *
 * Sin vincular no se le ofrece vincular (ni se le pregunta si ya es cliente):
 * el cliente de la tienda sólo carga sus datos de facturación. El vínculo con
 * Alegra se hace solo, por email verificado, o por el enlace directo a
 * /mi-cuenta/vincular que le pasa un operador.
 *
 * Sin enlace al portal del CRM: la cuenta corriente del cliente de la tienda
 * vive en Mi cuenta (change `portal-al-shop`).
 */
export function DatosCuenta({
  nombre,
  email,
  perfilFacturacion,
  razonSocialVinculada,
  cuit,
  facturacionVinculada,
}: {
  nombre?: string;
  email?: string;
  perfilFacturacion: PerfilFacturacionUI | null;
  /** undefined = todavía no vinculó ninguna cuenta. */
  razonSocialVinculada?: string;
  cuit?: string;
  /**
   * Vinculado: los datos de facturación de la lectura única (espejo de Alegra,
   * o mezclado con su perfil del mismo documento). Se muestran en lugar del
   * perfil, que un vinculado puede no tener (#499).
   */
  facturacionVinculada?: DatosDelContactoPublico;
}) {
  const router = useRouter();
  const r = useRegistro();
  const vinculado = Boolean(razonSocialVinculada);
  const [completando, setCompletando] = useState(false);
  // Al salir de Mis datos el diálogo se cierra: al volver no reaparece abierto.
  useAlOcultar(() => setCompletando(false));

  // Vinculado: lo que se muestra sale del espejo; el teléfono también (y si
  // Alegra no tiene ninguno, el del perfil, editable).
  const fv = vinculado ? facturacionVinculada : undefined;
  const perfilMostrado: PerfilFacturacionUI | null = fv
    ? {
        pais: fv.datos.pais,
        tipoDoc: fv.datos.tipoDoc ?? null,
        nroDoc: fv.datos.nroDoc ?? null,
        razonSocial: fv.datos.razonSocial ?? null,
        condicionIva: fv.datos.condicionIva ?? fv.datos.condicionIvaAlegra ?? null,
        domicilioCalle: fv.datos.domicilioCalle ?? null,
        domicilioCiudad: fv.datos.domicilioCiudad ?? null,
        domicilioProvincia: fv.datos.domicilioProvincia ?? null,
        domicilioCp: fv.datos.domicilioCp ?? null,
        telefono: fv.telefonoAlegra ?? perfilFacturacion?.telefono ?? null,
      }
    : perfilFacturacion;
  const deSuCuenta = fv ? ["espejo", "mixto", "vivo"].includes(fv.fuente) : false;
  const puedeCompletar = Boolean(fv && fv.faltantes.length > 0 && fv.fuente !== "no_disponible");

  const paraFacturar = r(
    "Los necesitamos para emitirle la factura de sus compras.",
    "Los necesitamos para hacerte la factura de tus compras.",
  );

  function descripcionFacturacion(): string {
    if (!vinculado) return paraFacturar;
    if (fv?.fuente === "no_disponible") {
      return r(
        "No pudimos obtener sus datos de facturación. Inténtelo de nuevo en unos minutos.",
        "No pudimos obtener tus datos de facturación. Probá de nuevo en unos minutos.",
      );
    }
    if (deSuCuenta || !fv) {
      return r(
        "Estos datos provienen de su cuenta en nuestro sistema. Si algo no es correcto, escríbanos y lo corregimos.",
        "Estos datos vienen de tu cuenta en nuestro sistema. Si algo no está bien, escribinos y lo corregimos.",
      );
    }
    return paraFacturar;
  }

  return (
    <div className="flex flex-col gap-4">
      <DatosPersonalesCard nombre={nombre} email={email} />

      <Card title="Datos de facturación" description={descripcionFacturacion()}>
        {puedeCompletar && fv && (
          <div className="mb-4 flex flex-col items-start gap-2">
            <p className="text-sm text-muted">{r("Faltan datos para emitirle la factura.", "Faltan datos para hacerte la factura.")}</p>
            <Button size="sm" aria-haspopup="dialog" onClick={() => setCompletando(true)}>
              Completar datos
            </Button>
            <CompletarFacturacionDialog
              abierto={completando}
              onOpenChange={setCompletando}
              facturacion={fv}
              perfil={null}
              descripcion={`${paraFacturar} Se cargan una sola vez.`}
            />
          </div>
        )}
        <FacturacionForm
          // Remonta con los datos nuevos tras completar (router.refresh).
          key={vinculado ? JSON.stringify(perfilMostrado) : "perfil"}
          perfil={perfilMostrado}
          // Vinculado: la razón social la manda el sistema, no se sugiere nada.
          nombreSugerido={vinculado ? undefined : nombre}
          bloqueado={vinculado}
          telefonosCuenta={fv?.telefonos ?? null}
          onGuardado={() => router.refresh()}
        />
      </Card>

      {vinculado && razonSocialVinculada && (
        <CuentaClienteCard razonSocialVinculada={razonSocialVinculada} cuit={cuit} />
      )}
    </div>
  );
}
