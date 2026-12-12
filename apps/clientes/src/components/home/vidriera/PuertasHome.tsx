import Image from "next/image";
import Link from "next/link";
import { clasesVisibilidad, type PuertasContent } from "@/data/home-defaults";
import { TituloSeccion } from "@/components/home/TituloSeccion";

/**
 * Entradas por tipo de cliente («Para tu casa», «Para el gremio»): quien entra a curiosear elige
 * su camino en un toque, en vez de enfrentar el catálogo entero. La oscura (color de marca) es la
 * de profesionales. Sin entradas, no se dibuja.
 */
export function PuertasHome({ contenido }: { contenido: PuertasContent }) {
  const items = contenido.items.filter((i) => i.visibilidad !== "nunca");
  if (items.length === 0) return null;
  const columnas = items.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2";
  return (
    <section className="pt-[clamp(56px,7vw,96px)]">
      <TituloSeccion textos={contenido} />
      <ul className={`grid grid-cols-2 gap-3 md:gap-5 ${columnas}`}>
        {items.map((it) => (
          <li key={it.titulo} className={clasesVisibilidad(it.visibilidad)}>
            <Link
              href={it.href}
              className={`group flex h-full flex-col overflow-hidden rounded-[24px] ring-1 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:-translate-y-1 motion-reduce:hover:translate-y-0 ${
                it.oscura ? "bg-primary text-on-primary ring-primary" : "bg-surface text-text ring-black/5"
              }`}
            >
              <span className="relative block aspect-[4/3] overflow-hidden md:aspect-[16/9]">
                <Image
                  src={it.imagen}
                  alt={it.imagenAlt ?? ""}
                  fill
                  sizes="(max-width: 768px) 50vw, 33vw"
                  className="object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:group-hover:scale-100"
                />
              </span>
              <span className="flex flex-1 flex-col gap-1 p-3.5 md:p-5">
                <span className="font-display text-[17px] font-bold leading-tight md:text-[22px]">{it.titulo}</span>
                {it.bajada ? (
                  <span className={`text-[12.5px] leading-snug md:text-sm ${it.oscura ? "text-on-primary/75" : "text-muted"}`}>{it.bajada}</span>
                ) : null}
                <span className={`mt-auto pt-2 text-[13.5px] font-extrabold md:text-[15px] ${it.oscura ? "text-encendido" : "text-primary"}`}>
                  Entrar <span aria-hidden>→</span>
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
