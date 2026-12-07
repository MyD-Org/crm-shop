"use client";

import { SignInButton, SignUpButton, useClerk } from "@clerk/nextjs";
import { Button } from "@myd-org/ui";
import { useRegistro } from "@/components/MarcaProvider";
import { prepararCierreDeSesion } from "@/context/CartContext";
import { cerrarSesion } from "@/lib/cerrar-sesion";
import { HREF_CUENTA } from "@/lib/menu-inferior";

/**
 * Tarjeta de ingreso del hub de la cuenta, para quien no tiene sesión. Ingresar
 * y Crear cuenta abren el modal de Clerk (como el header): no se sale de la
 * página, y al terminar se vuelve a `/cuenta`, que ya se pinta con la sesión.
 */
export function IngresoCuenta() {
  const r = useRegistro();
  return (
    <section aria-labelledby="ingreso-cuenta" className="flex flex-col gap-3 rounded-lg bg-primary p-5 text-on-primary">
      <h2 id="ingreso-cuenta" className="text-[15px] leading-snug font-normal">
        {r(
          "Ingrese para ver sus pedidos, guardar favoritos y comprar más rápido.",
          "Ingresá para ver tus pedidos, guardar favoritos y comprar más rápido.",
        )}
      </h2>
      <div className="flex gap-2">
        <SignInButton mode="modal" fallbackRedirectUrl={HREF_CUENTA} signUpFallbackRedirectUrl={HREF_CUENTA}>
          <Button size="lg" shape="round" className="flex-1 bg-surface text-text hover:bg-elevated">
            Ingresar
          </Button>
        </SignInButton>
        <SignUpButton mode="modal" fallbackRedirectUrl={HREF_CUENTA} signInFallbackRedirectUrl={HREF_CUENTA}>
          <Button
            size="lg"
            shape="round"
            variant="ghost"
            className="flex-1 border border-on-primary/50 text-on-primary hover:bg-on-primary/10"
          >
            Crear cuenta
          </Button>
        </SignUpButton>
      </div>
    </section>
  );
}

/**
 * Cerrar sesión desde el hub: el mismo cierre que el menú del header y Mi
 * cuenta (vacía el carrito local y la cookie del CRM) y, como ellos, vuelve al
 * inicio.
 */
export function CerrarSesionCuenta() {
  const clerk = useClerk();
  return (
    <button
      type="button"
      onClick={() =>
        void cerrarSesion({
          vaciarCarrito: prepararCierreDeSesion,
          signOut: () => clerk.signOut({ redirectUrl: "/" }),
        })
      }
      className="flex min-h-13 w-full items-center px-4 text-left text-[15px] font-semibold text-danger transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      Cerrar sesión
    </button>
  );
}
