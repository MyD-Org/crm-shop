import { ClerkLoaded, ClerkLoading, SignIn } from "@clerk/nextjs";
import { FormularioClerkCargando } from "@/components/FormularioClerkCargando";
import { FondoPiedra } from "@/components/piedra/FondoPiedra";
import { EventoIngresoPantalla } from "@/components/tracking/EventoIngresoPantalla";
import { getDecoracion } from "@/lib/home-datos";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";

/**
 * Login del shop.
 *
 * Catch-all opcional (`[[...rest]]`) porque Clerk usa sub-rutas propias para los
 * pasos del flujo (verificación, SSO callback, factor-two). Con una `page.tsx`
 * plana, cualquiera de esos pasos daría 404 a mitad del login.
 *
 * La URL queda en castellano a propósito: es la que ve el cliente. El mapeo con
 * lo que Clerk espera se hace por env (NEXT_PUBLIC_CLERK_SIGN_IN_URL).
 */
export default async function IngresarPage() {
  const [{ piedra }, { registro }] = await Promise.all([getDecoracion(), getMarca()]);
  const r = textosDe(registro);
  return (
    <FondoPiedra piedra={piedra}>
      <EventoIngresoPantalla />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-4 py-16">
        <div className="text-center">
          <h1 className="text-2xl font-extrabold text-text">{r("Ingrese a su cuenta", "Ingresá a tu cuenta")}</h1>
          <p className="mt-2 text-sm text-muted">
            {r("Para seguir sus pedidos y guardar sus favoritos.", "Para seguir tus pedidos y guardar tus favoritos.")}
          </p>
        </div>
        {/*
          Sin `redirect_url` en la URL, Clerk caía en su destino por defecto y el
          comprador terminaba lejos de donde estaba. Las páginas protegidas ahora
          mandan el destino (ver src/lib/ingreso.ts), que Clerk respeta por
          encima de este fallback; esto cubre a quien entra directo a /ingresar.
        */}
        <ClerkLoading>
          <FormularioClerkCargando />
        </ClerkLoading>
        <ClerkLoaded>
          <SignIn fallbackRedirectUrl="/" signUpFallbackRedirectUrl="/" />
        </ClerkLoaded>
      </main>
    </FondoPiedra>
  );
}
