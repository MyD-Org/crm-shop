import { redirect } from "next/navigation";
import { Alert, EmptyState } from "@myd-org/ui";
import { BotonEnlace } from "@/components/mi-cuenta/BotonEnlace";
import { DireccionesEnvio } from "@/components/mi-cuenta/DireccionesEnvio";
import { identidadActual } from "@/lib/auth";
import { direccionDesdeFacturacion } from "@/lib/direccion-envio";
import { listarDirecciones } from "@/lib/direcciones-envio-db";
import { CONFIG_ENVIO_DEFAULT } from "@/lib/envio";
import { reglasVentaCacheadas } from "@/lib/sucursales-datos";
import { getPerfilFacturacion } from "@/lib/facturacion-db";
import { rutaIngreso } from "@/lib/ingreso";
import { RUTAS_MI_CUENTA } from "@/lib/mi-cuenta-nav";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";

/**
 * Direcciones y envíos. Con Clerk: las direcciones de envío guardadas (alta y
 * edición acá mismo, `DireccionesEnvio`), con el atajo de copiar el domicilio
 * de facturación. El domicilio fiscal en sí vive en Mis datos. Con la cookie
 * del CRM sin Clerk no hay dónde guardarlas: se invita a iniciar sesión.
 */
export default async function DireccionesPage() {
  const { clerkUserId, cliente } = await identidadActual();
  if (!clerkUserId && !cliente) redirect(rutaIngreso(RUTAS_MI_CUENTA.direcciones));
  // Con el envío a domicilio desactivado en el CRM la sección no figura en la
  // navegación: un link viejo o guardado vuelve a Pedidos.
  const configEnvio = (await reglasVentaCacheadas()).envio ?? CONFIG_ENVIO_DEFAULT;
  if (!configEnvio.domicilioActivo) redirect(RUTAS_MI_CUENTA.pedidos);

  const r = textosDe((await getMarca()).registro);
  const [direcciones, perfil] = clerkUserId
    ? await Promise.all([listarDirecciones(clerkUserId), getPerfilFacturacion(clerkUserId)])
    : [[], null];

  return (
    <section className="flex flex-col gap-4">
      {clerkUserId ? (
        <DireccionesEnvio
          iniciales={direcciones}
          facturacion={direccionDesdeFacturacion(perfil)}
        />
      ) : (
        <EmptyState
          title={r(
            "Inicie sesión con su usuario para guardar direcciones de envío.",
            "Iniciá sesión con tu usuario para guardar direcciones de envío.",
          )}
          action={
            <BotonEnlace href={rutaIngreso(RUTAS_MI_CUENTA.direcciones)}>Iniciar sesión</BotonEnlace>
          }
        />
      )}
      {/* El DS 0.13 no tiene Alert tone="info": neutral hasta que exista. */}
      <Alert tone="neutral">
        {clerkUserId
          ? r(
              "Al finalizar cada compra puede elegir una de sus direcciones o indicar otra.",
              "Al finalizar cada compra podés elegir una de tus direcciones o indicar otra.",
            )
          : "La dirección de entrega se indica en cada compra."}
      </Alert>
    </section>
  );
}
