"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { useHidratado } from "@/lib/hidratado";
import { useVolverArribaPedido } from "@/lib/volver-arriba";
import { TEXTOS_INFINITO } from "@/lib/catalogo-infinito";
import { indiceBajoDedo } from "@/lib/gestos";
import { alFinal, decidirIsla, estadoInicialIsla, type EstadoIsla } from "@/lib/isla-minimizada";
import { useGesto, vibrarApenas } from "@/lib/use-gesto";
import {
  CRECE_ENCENDIDA,
  HREF_CARRITO,
  HREF_CATALOGO,
  HREF_CUENTA,
  etiquetaCarrito,
  geometriaPastillas,
  itemActivo,
  izquierdaBajoDedo,
  ocultaMenuInferior,
  textoContadorCarrito,
  type IdItemMenuInferior,
} from "@/lib/menu-inferior";

/** Íconos de trazo fino (1.75) a 24 px: el activo engrosa el trazo, no cambia de dibujo. */
function Icono({ activo, rebota, children }: { activo: boolean; rebota: boolean; children: ReactNode }) {
  return (
    <svg
      className={rebota ? "motion-safe:animate-rebote-icono" : undefined}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={activo ? 2.1 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

const ICONOS: Record<IdItemMenuInferior, ReactNode> = {
  inicio: <path d="M3.5 10.5 12 4l8.5 6.5V19a1 1 0 0 1-1 1H15v-5.5h-6V20H4.5a1 1 0 0 1-1-1z" />,
  catalogo: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.75" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.75" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.75" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.75" />
    </>
  ),
  carrito: (
    <>
      <path d="M3 4h2.2l2.3 10.6a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.1" />
      <circle cx="9.5" cy="19.5" r="1.3" />
      <circle cx="17" cy="19.5" r="1.3" />
    </>
  ),
  cuenta: (
    <>
      <circle cx="12" cy="8.5" r="3.75" />
      <path d="M5 20c1.3-3.4 3.9-5.2 7-5.2s5.7 1.8 7 5.2" />
    </>
  ),
};

/**
 * Menú inferior del celular (debajo de `lg`): Inicio, Catálogo, Carrito (con el contador de
 * unidades) y Cuenta (`/cuenta`). Reemplaza a la píldora «Ver carrito» y a la cuenta y el carrito
 * del header en el celular.
 *
 * Diseño «isla flotante» (elegido el 30/11): una cápsula carbón (`primary`) separada de los bordes
 * y del pie, que flota sobre los productos. La sección activa se enciende en dorado sodio
 * (`--color-encendido`) con su nombre; las demás van sólo con el ícono en claro. 60 px de alto,
 * pastillas de 48 px (área táctil holgada). Un filo claro (`ring-on-primary/15`) la separa del
 * footer, que es del mismo carbón, cuando flota sobre él al final de la página.
 *
 * Movimiento (tipo iOS, 30/11): un solo dorado que viaja de una pastilla a otra con resorte
 * (`ease-resorte`, globals.css) mientras las pastillas cambian de ancho con la misma curva; el nombre
 * nuevo entra 60 ms después (fundido, 4 px y desenfoque que se aclara) y el viejo se va en 100 ms;
 * el ícono elegido hace un rebote mínimo y el contador del carrito hace «pop» al cambiar. Al tocar,
 * el dorado sale enseguida (no espera a la navegación). Con «reducir movimiento», todo quieto.
 *
 * Minimizada (como la barra de pestañas de iOS 26): al bajar la página la isla se contrae con el
 * resorte a una cápsula chica con la sección actual y el carrito, y «Volver arriba» baja a su
 * misma línea. Vuelve al subir un poco, al tocar la sección o al llegar al final de la página
 * (`lib/isla-minimizada.ts`). Debajo, un desvanecido con desenfoque hace que los productos pasen
 * por detrás en vez de cortarse contra la isla (fuera al final de la página, donde está el footer).
 *
 * Gesto: deslizar el dedo sobre la isla lleva el dorado pegado al dedo (un poco levantado, con
 * resistencia en los extremos) y al soltar se asienta en la pastilla más cercana y entra a esa
 * sección; un toque sigue siendo un toque. La isla deja el eje vertical al
 * navegador (`touch-pan-y`): un scroll que empieza encima del menú sigue siendo scroll.
 *
 * No se pinta en la ficha, el carrito y el checkout (`ocultaMenuInferior`): ahí la página tiene su
 * barra fija abajo. De respaldo, globals.css lo oculta en cualquier página marcada con
 * `data-barra-compra` o `data-sin-footer-mobile`. El espaciador del final reserva su alto para que
 * el footer y el contenido no queden tapados, y la barra minimizada del chat se apoya encima
 * (regla de `[data-menu-inferior]` en globals.css).
 */
/** Algo tiene el scroll tomado (diálogo o hoja del DS, buscador a pantalla completa, chat): la isla no cambia. */
function scrollTomado(): boolean {
  if (document.body.hasAttribute("data-scroll-locked")) return true;
  if (document.documentElement.style.overflow === "hidden" || document.body.style.overflow === "hidden") return true;
  return document.querySelector('[aria-modal="true"]') !== null;
}

/** Medidas de la isla minimizada: 48 px de alto, pastillas de 48 × 36 px. */
const PASTILLA_MINI = 48;

export function MenuInferior() {
  const pathname = usePathname();
  const router = useRouter();
  const { count } = useCart();
  const hidratado = useHidratado();
  const volverArriba = useVolverArribaPedido();
  const listaRef = useRef<HTMLUListElement>(null);
  // La pastilla que el dedo está señalando mientras desliza (o la elegida, hasta que llega la
  // navegación); `null` = la de la ruta.
  const [apuntada, setApuntada] = useState<number | null>(null);
  const [rutaPrevia, setRutaPrevia] = useState(pathname);
  if (rutaPrevia !== pathname) {
    setRutaPrevia(pathname);
    setApuntada(null);
  }

  // Isla minimizada al bajar (y si la página está en su final, para el desvanecido de abajo).
  const [minimizada, setMinimizada] = useState(false);
  const [enElFinal, setEnElFinal] = useState(false);
  const estadoIsla = useRef<EstadoIsla | null>(null);
  if (rutaPrevia !== pathname && minimizada) setMinimizada(false);

  useEffect(() => {
    // Página nueva: arranca abierta, con el ancla en la posición actual.
    estadoIsla.current = estadoInicialIsla(window.scrollY);
    let cuadro = 0;
    // Una lectura por cuadro; React no vuelve a pintar si el valor no cambió.
    const leer = () => {
      cuadro = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const y = window.scrollY;
      const siguiente = decidirIsla(estadoIsla.current ?? estadoInicialIsla(y), { y, max, bloqueada: scrollTomado() });
      estadoIsla.current = siguiente;
      setMinimizada(siguiente.minimizada);
      setEnElFinal(alFinal(y, max));
    };
    const alScroll = () => {
      if (!cuadro) cuadro = requestAnimationFrame(leer);
    };
    window.addEventListener("scroll", alScroll, { passive: true });
    alScroll();
    return () => {
      window.removeEventListener("scroll", alScroll);
      if (cuadro) cancelAnimationFrame(cuadro);
    };
  }, [pathname]);

  /** Tocar la isla minimizada la abre; desde ahí hay que volver a bajar 24 px para minimizarla. */
  function abrirIsla() {
    estadoIsla.current = estadoInicialIsla(window.scrollY);
    setMinimizada(false);
  }

  // Mientras el dedo arrastra: dónde está (px desde el borde de la isla) y el ancho de la isla.
  const [dedo, setDedo] = useState<{ x: number; ancho: number } | null>(null);
  // El rebote del ícono sólo después de que la persona usó el menú (no al cargar la página).
  const [uso, setUso] = useState(false);

  // El carrito vive en el navegador: hasta hidratar, sin contador (igual que el HTML del servidor).
  const unidades = hidratado ? count : 0;
  const contador = textoContadorCarrito(unidades);
  // «Pop» del contador cuando cambia de verdad (no al hidratar): cada cambio remonta el circulito.
  const [contadorPrevio, setContadorPrevio] = useState({ contador, hidratado });
  const [pops, setPops] = useState(0);
  if (contadorPrevio.contador !== contador || contadorPrevio.hidratado !== hidratado) {
    if (contadorPrevio.hidratado && contador) setPops((n) => n + 1);
    setContadorPrevio({ contador, hidratado });
  }

  const items: { id: IdItemMenuInferior; href: string; label: string; ariaLabel?: string }[] = [
    { id: "inicio", href: "/", label: "Inicio" },
    { id: "catalogo", href: HREF_CATALOGO, label: "Catálogo" },
    { id: "carrito", href: HREF_CARRITO, label: "Carrito" },
    { id: "cuenta", href: HREF_CUENTA, label: "Cuenta" },
  ];

  function bajoDedo(x: number): number {
    const lis = listaRef.current ? Array.from(listaRef.current.querySelectorAll(":scope > [data-item]")) : [];
    return indiceBajoDedo(
      x,
      lis.map((li) => li.getBoundingClientRect()),
    );
  }

  function apuntar(i: number) {
    if (i < 0 || i === apuntada) return;
    setApuntada(i);
    vibrarApenas();
  }

  function seguirDedo(x: number) {
    const isla = listaRef.current?.getBoundingClientRect();
    if (isla) setDedo({ x: x - isla.left, ancho: isla.width });
    apuntar(bajoDedo(x));
  }

  const gesto = useGesto({
    eje: "x",
    alEmpezar: ({ x }) => {
      setUso(true);
      seguirDedo(x);
    },
    alMover: ({ x }) => seguirDedo(x),
    alSoltar: ({ x }) => {
      setDedo(null);
      const i = bajoDedo(x);
      const destino = items[i];
      // La pastilla queda encendida en el destino hasta que cambia la ruta (sin volver a la vieja).
      if (destino && destino.id !== itemActivo(pathname)) {
        setApuntada(i);
        router.push(destino.href);
      } else setApuntada(null);
    },
    alCancelar: () => {
      setDedo(null);
      setApuntada(null);
    },
  });

  // En el carrito, hasta saber si tiene productos (el carrito vive en el navegador) no se muestra:
  // con productos va su barra de compra; vacío, el menú.
  if (ocultaMenuInferior(pathname, !hidratado || count > 0)) return null;

  const activo = itemActivo(pathname);
  const encendido = apuntada != null ? items[apuntada]?.id : activo;
  const iEncendido = items.findIndex((it) => it.id === encendido);
  const geometria = geometriaPastillas(items.length, iEncendido);

  // El dorado: una sola pastilla debajo de los íconos. Quieto, se ubica con `calc` sobre el ancho
  // útil de la isla (6 px de relleno a cada lado y 4 px entre pastillas) y viaja con resorte; bajo
  // el dedo va en px, sin transición en `left` (lo mueve el dedo) y apenas levantado.
  // Minimizada quedan la sección encendida y el carrito (en su orden); las demás se pliegan.
  const RELLENO = 6;
  const HUECO = 4;
  const huecos = RELLENO * 2 + HUECO * items.length;
  const quedan = items
    .map((it, i) => ({ id: it.id, i }))
    .filter(({ id, i }) => id === "carrito" || i === iEncendido)
    .map(({ i }) => i);
  const anchoMini = RELLENO * 2 + quedan.length * (PASTILLA_MINI + HUECO);
  let dorado: { left: string; width: string } | null = null;
  if (minimizada) {
    const k = quedan.indexOf(iEncendido);
    if (k >= 0) dorado = { left: `${RELLENO + HUECO / 2 + k * (PASTILLA_MINI + HUECO)}px`, width: `${PASTILLA_MINI}px` };
  } else if (dedo) {
    const ancho = ((dedo.ancho - huecos) * CRECE_ENCENDIDA) / (items.length - 1 + CRECE_ENCENDIDA);
    dorado = { left: `${izquierdaBajoDedo(dedo.x, dedo.ancho, ancho, RELLENO + HUECO / 2)}px`, width: `${ancho}px` };
  } else if (iEncendido >= 0) {
    const { inicio, ancho } = geometria[iEncendido];
    dorado = {
      left: `calc(${RELLENO + HUECO / 2}px + (100% - ${huecos}px) * ${inicio} + ${HUECO * iEncendido}px)`,
      width: `calc((100% - ${huecos}px) * ${ancho})`,
    };
  }

  // Cada ítem es una pastilla dentro de la isla, sobre el dorado. La encendida muestra su nombre y
  // el ícono en carbón; las demás, sólo el ícono en claro (el nombre va en `aria-label`). El ancho
  // de cada pastilla sale de `flex-grow` con `flex-basis: 0` (igual que `geometriaPastillas`) y
  // cambia con el mismo resorte que el dorado.
  const item = ({ id, href, label, ariaLabel }: (typeof items)[number], i: number) => {
    // `encendido` es lo que se ve (sigue al dedo); `aria-current` sigue siendo la página real.
    const esActivo = encendido === id;
    const plegado = minimizada && !quedan.includes(i);
    const conNombre = esActivo && !minimizada;
    const badge =
      id === "carrito" && contador ? (
        <span
          key={pops}
          aria-hidden
          className={`absolute -top-1 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center overflow-hidden rounded-full px-1 text-[10px] font-bold tabular-nums ring-2 motion-safe:transition-colors motion-safe:duration-200 ${
            esActivo ? "bg-primary text-encendido ring-encendido" : "bg-encendido text-primary ring-primary"
          } ${pops > 0 ? "motion-safe:animate-pop-contador" : ""}`}
        >
          <span className={pops > 0 ? "motion-safe:animate-sube-digito" : undefined}>{contador}</span>
        </span>
      ) : null;
    return (
      <li
        key={id}
        data-item=""
        // Plegado: sin ancho, sin margen y transparente (fuera del orden del teclado con `inert`).
        inert={plegado || undefined}
        style={
          minimizada
            ? { flexGrow: 0, flexBasis: plegado ? 0 : PASTILLA_MINI, marginInline: plegado ? 0 : HUECO / 2, opacity: plegado ? 0 : 1 }
            : { flexGrow: esActivo ? CRECE_ENCENDIDA : 1, flexBasis: 0, marginInline: HUECO / 2 }
        }
        className="relative flex h-full min-w-0 shrink-0 motion-safe:transition-[flex-grow,flex-basis,margin,opacity] motion-safe:duration-[600ms] motion-safe:ease-resorte"
      >
        <Link
          href={href}
          aria-current={activo === id ? "page" : undefined}
          aria-label={ariaLabel ?? label}
          onClick={(e) => {
            // Un toque enciende enseguida (el dorado sale ya, sin esperar a la página).
            if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            // Minimizada, tocar la sección la abre (el carrito sí lleva al carrito).
            if (minimizada && id !== "carrito") {
              e.preventDefault();
              abrirIsla();
              return;
            }
            setUso(true);
            setApuntada(i);
          }}
          className={`group flex h-full w-full items-center justify-center rounded-full text-[13px] font-semibold leading-none motion-safe:transition-colors motion-safe:duration-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-encendido ${
            esActivo ? "text-primary" : "text-on-primary/70 active:text-on-primary"
          }`}
        >
          {/* Al apoyar el dedo el ícono se achica un poco: responde antes de soltar. */}
          <span className="relative flex shrink-0 motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out group-active:scale-[0.92]">
            <Icono activo={esActivo} rebota={esActivo && uso && !dedo}>
              {ICONOS[id]}
            </Icono>
            {badge}
          </span>
          {/* El nombre: una columna que se abre con el resorte (el ícono se corre a la par) y un
              texto que entra con retraso; al apagarse se va en 100 ms mientras la columna se cierra. */}
          <span
            className={`grid motion-safe:transition-[grid-template-columns] motion-safe:duration-[600ms] motion-safe:ease-resorte ${
              conNombre ? "grid-cols-[1fr]" : "grid-cols-[0fr]"
            }`}
          >
            <span className="min-w-0 overflow-hidden">
              <span
                aria-hidden
                className={`block whitespace-nowrap pl-2 ${
                  conNombre ? "motion-safe:animate-nombre-entra" : "opacity-0 motion-safe:transition-opacity motion-safe:duration-100"
                }`}
              >
                {label}
              </span>
            </span>
          </span>
        </Link>
      </li>
    );
  };

  return (
    <div data-menu-inferior className="lg:hidden">
      {/* Reserva el lugar de la isla (5,25rem = --alto-menu-inferior de globals.css) al final de la
          página: sin esto tapaba el final del footer. Alto literal y no la variable: si el CSS global
          llegara sin ella, el menú no se achica. Va del color del footer (siempre está justo antes:
          las páginas sin footer en el celular tampoco tienen menú), así el footer sigue hasta el
          borde de la pantalla y la isla flota sobre él, sin una franja clara abajo. */}
      <div aria-hidden className="h-[calc(5.25rem+env(safe-area-inset-bottom))] bg-primary" />

      {/* Borde de abajo como iOS 26: lo que pasa por detrás de la isla se desenfoca y se desvanece en
          vez de cortarse. Al final de la página no va (ahí está el footer, oscuro). */}
      <div
        aria-hidden
        className={`pointer-events-none fixed inset-x-0 bottom-0 z-30 h-[calc(6.5rem+env(safe-area-inset-bottom))] bg-linear-to-t from-bg/80 to-transparent backdrop-blur-[3px] [mask-image:linear-gradient(to_top,#000_45%,transparent)] motion-safe:transition-opacity motion-safe:duration-300 ${
          enElFinal ? "opacity-0" : "opacity-100"
        }`}
      />

      {/* Isla flotante: cápsula carbón separada de los bordes, sobre el contenido. */}
      <nav
        aria-label="Menú principal"
        className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]"
      >
        {volverArriba ? (
          // Pegado encima del menú, a la derecha: un círculo chico con la flecha (el texto va en el
          // nombre accesible). Lo pide el catálogo infinito (lib/volver-arriba.ts).
          <button
            type="button"
            data-volver-arriba=""
            aria-label={TEXTOS_INFINITO.volverArriba}
            onClick={() => {
              const reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              window.scrollTo({ top: 0, behavior: reducir ? "auto" : "smooth" });
            }}
            // Con la isla minimizada baja a su misma línea (centrado en sus 48 px), como el
            // reproductor de Música junto a la barra de pestañas de iOS 26.
            className={`absolute right-1 ${minimizada ? "bottom-0.5 mb-0" : "bottom-full mb-3"} flex size-11 items-center justify-center rounded-full border border-border bg-bg/95 text-text shadow-2 backdrop-blur-md transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-[bottom,margin,scale] motion-safe:duration-[600ms] motion-safe:ease-resorte`}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 19V5M6 11l6-6 6 6" />
            </svg>
          </button>
        ) : null}
        <ul
          ref={listaRef}
          {...(minimizada ? {} : gesto)}
          style={{ width: minimizada ? anchoMini : "100%", height: minimizada ? PASTILLA_MINI : 60 }}
          className="relative flex touch-pan-y rounded-full bg-primary p-1.5 ring-1 ring-on-primary/15 shadow-[0_10px_30px_-8px_rgba(8,9,11,0.45),0_2px_6px_rgba(8,9,11,0.2)] select-none [-webkit-touch-callout:none] motion-safe:transition-[width,height] motion-safe:duration-[600ms] motion-safe:ease-resorte"
        >
          {dorado ? (
            <li
              aria-hidden
              role="presentation"
              style={dorado}
              className={`pointer-events-none absolute top-1.5 bottom-1.5 rounded-full bg-encendido ${
                dedo
                  ? "scale-[1.04] shadow-[0_4px_14px_-4px_rgba(255,181,71,0.55)] motion-safe:transition-[width,transform,box-shadow] motion-safe:duration-200"
                  : "motion-safe:transition-[left,width,transform,box-shadow] motion-safe:duration-[600ms] motion-safe:ease-resorte"
              }`}
            />
          ) : null}
          {items.map((it, i) => item(it.id === "carrito" ? { ...it, ariaLabel: etiquetaCarrito(unidades) } : it, i))}
        </ul>
      </nav>
    </div>
  );
}
