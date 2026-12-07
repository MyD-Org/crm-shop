import { campaniasVigentes } from "@/lib/campanias/vigentes";
import { redirect } from "next/navigation";
import { EmptyState } from "@myd-org/ui";
import { BotonEnlace } from "@/components/mi-cuenta/BotonEnlace";
import { FavoritosLista } from "@/components/mi-cuenta/FavoritosLista";
import { identidadActual } from "@/lib/auth";
import { flagsPublicos } from "@/lib/flags-publicos";
import { listarFavoritos } from "@/lib/favoritos";
import { rutaIngreso } from "@/lib/ingreso";
import { RUTAS_MI_CUENTA } from "@/lib/mi-cuenta-nav";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";

/**
 * Todos los favoritos del usuario (hasta el tope), del más nuevo al más viejo,
 * con el precio de su lista. Se guardan por usuario de Clerk: con la cookie del
 * CRM sin Clerk se invita a iniciar sesión, sin redirigir en bucle.
 */
export default async function FavoritosPage() {
  const { clerkUserId, cliente } = await identidadActual();
  if (!clerkUserId && !cliente) redirect(rutaIngreso(RUTAS_MI_CUENTA.favoritos));
  const r = textosDe((await getMarca()).registro);

  if (!clerkUserId) {
    return (
      <section>
        <EmptyState
          title={r(
            "Inicie sesión con su usuario para guardar favoritos.",
            "Iniciá sesión con tu usuario para guardar favoritos.",
          )}
          action={
            <BotonEnlace href={rutaIngreso(RUTAS_MI_CUENTA.favoritos)}>Iniciar sesión</BotonEnlace>
          }
        />
      </section>
    );
  }

  // "$X con <Medio>" sólo del destacado (las cards no muestran los de la ficha).
  const [{ mediosPrecio }, campanias] = await Promise.all([flagsPublicos(), campaniasVigentes()]);
  const productos = await listarFavoritos(clerkUserId, {
    mediosPrecio: {
      destacado: mediosPrecio.destacado,
      ficha: [],
      ...(mediosPrecio.cuotas ? { cuotas: mediosPrecio.cuotas } : {}),
      ...(campanias.length ? { campanias } : {}),
    },
  });

  return (
    <section>
      {productos.length === 0 ? (
        <EmptyState
          title={r("Todavía no guardó favoritos.", "Todavía no guardaste favoritos.")}
          action={<BotonEnlace href="/catalogo">Ir al catálogo</BotonEnlace>}
        />
      ) : (
        <FavoritosLista productos={productos} />
      )}
    </section>
  );
}
