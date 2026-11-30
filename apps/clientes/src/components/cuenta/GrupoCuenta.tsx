import type { ReactNode } from "react";
import Link from "next/link";
import type { EnlaceCuenta } from "@/lib/cuenta-hub";

function Chevron() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="ml-auto shrink-0 text-muted">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

const CLASES_FILA =
  "flex min-h-13 items-center gap-3 px-4 py-2 text-[15px] font-semibold text-text transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";

/**
 * Un grupo de filas del hub de la cuenta («Mis cosas», «Ayuda y contacto»):
 * rótulo arriba y filas de al menos 52 px (área táctil) en una tarjeta. Los
 * enlaces de afuera abren en otra pestaña. `pie`: una fila más que no es un
 * enlace (Cerrar sesión).
 */
export function GrupoCuenta({
  id,
  titulo,
  enlaces,
  pie,
}: {
  id: string;
  titulo: string;
  enlaces: readonly EnlaceCuenta[];
  pie?: ReactNode;
}) {
  if (enlaces.length === 0 && !pie) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="px-1 text-xs font-extrabold tracking-wider text-muted uppercase">
        {titulo}
      </h2>
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
        {enlaces.map((e) => (
          <li key={e.id}>
            {e.externo ? (
              <a href={e.href} target="_blank" rel="noopener noreferrer" className={CLASES_FILA}>
                <span className="min-w-0">{e.label}</span>
                <span className="sr-only"> (se abre en otra pestaña)</span>
                <Chevron />
              </a>
            ) : (
              <Link href={e.href} className={CLASES_FILA}>
                <span className="min-w-0">{e.label}</span>
                <Chevron />
              </Link>
            )}
          </li>
        ))}
        {pie ? <li>{pie}</li> : null}
      </ul>
    </section>
  );
}
