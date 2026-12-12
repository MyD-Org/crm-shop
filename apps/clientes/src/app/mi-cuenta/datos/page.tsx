import { redirect } from "next/navigation";
import { EmptyState } from "@myd-org/ui";
import { BotonEnlace } from "@/components/mi-cuenta/BotonEnlace";
import { DatosCuenta } from "@/components/mi-cuenta/DatosCuenta";
import { identidadActual } from "@/lib/auth";
import { datosDelContacto, paraElCliente } from "@/lib/datos-del-contacto";
import { rutaIngreso } from "@/lib/ingreso";
import { RUTAS_MI_CUENTA } from "@/lib/mi-cuenta-nav";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";

/**
 * Mis datos: datos personales (Clerk, en lectura) y de facturación. Con la cookie heredada del CRM y sin sesión de Clerk no hay
 * perfil posible (el perfil se ata al usuario de Clerk): no se muestran
 * formularios, se invita a iniciar sesión.
 */
export default async function DatosPage() {
  const { clerkUserId, cliente, email, nombre } = await identidadActual();
  if (!clerkUserId && !cliente) redirect(rutaIngreso(RUTAS_MI_CUENTA.datos));

  if (!clerkUserId) {
    const r = textosDe((await getMarca()).registro);
    return (
      <section>
        <EmptyState
          title={r(
            "Inicie sesión con su usuario para administrar sus datos.",
            "Iniciá sesión con tu usuario para administrar tus datos.",
          )}
          action={<BotonEnlace href={rutaIngreso(RUTAS_MI_CUENTA.datos)}>Iniciar sesión</BotonEnlace>}
        />
      </section>
    );
  }

  // La misma lectura que el checkout y los pedidos: vinculado ⇒ espejo de
  // Alegra (con el perfil del mismo documento), no vinculado ⇒ su perfil.
  const dc = await datosDelContacto({ clerkUserId, cliente });
  const perfil = dc.perfil;

  return (
    <section>
      <DatosCuenta
        nombre={nombre}
        // Datos personales = los de Clerk (el correo con el que ingresa).
        email={email}
        perfilFacturacion={perfil}
        // Hay razón social vinculada sólo si vino de una vinculación propia o
        // del CRM: sin cliente, compra a lista general y se le ofrece vincular.
        razonSocialVinculada={cliente ? (cliente.razonsocial ?? cliente.codigocliente) : undefined}
        cuit={cliente?.cuit}
        facturacionVinculada={cliente ? paraElCliente(dc) : undefined}
      />
    </section>
  );
}
