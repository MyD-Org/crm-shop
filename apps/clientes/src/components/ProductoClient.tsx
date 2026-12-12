"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { textoConsultaProducto } from "@/lib/contacto-pedido";
import { Badge, Button, QuantityStepper, Skeleton, VariantSelector, type PaymentLogo } from "@myd-org/ui";
import { PrecioConImpuestos } from "@/components/PrecioConImpuestos";
import { PromoFicha } from "@/components/promociones/PromoFicha";
import { PorCantidadFicha } from "@/components/promociones/PorCantidadFicha";
import { CampaniaFicha, PestaniaOferta } from "@/components/promociones/CampaniaFicha";
import { CuotasLinea } from "@/components/CuotasLinea";
import { CuotasConCarrito, useProgresoCuotasCarrito } from "@/components/producto/CuotasConCarrito";
import { cuotasFichaConCarrito, cuotasHastaFicha, metaCuotasFicha } from "@/lib/ficha-cuotas-carrito";
import { TEXTOS_CUOTAS } from "@/lib/cuotas-textos";
import { MediosDePagoModal } from "@/components/MediosDePagoModal";
import { FichaTecnicaModal } from "@/components/FichaTecnicaModal";
import { hayCuotasParaModal, mejorCuotaProducto } from "@/lib/cuotas-sin-interes";
import { usePreciosCuenta } from "@/hooks/usePreciosCuenta";
import { aplicarEstadoPrecio } from "@/lib/precios-cuenta-estado";
import { esPrecioDeCliente, porcentajeAhorro } from "@/lib/precio-cliente";
import { TEXTOS_PRECIOS_CLIENTE } from "@/lib/precios-cliente-textos";
import { fmtPrecio } from "@/lib/format";
import { formatDescripcionProducto, nombreConMarca } from "@/lib/formato-nombre";
import { formatMarca, formatRubro } from "@/lib/formato-rubro";
import { estadoFicha, type TonoFicha } from "@/lib/ficha-venta-sin-stock";
import { agotadoSinModalidad, esAPedido, TEXTO_SE_CONFIRMA_POR_CONTACTO } from "@/lib/venta-sin-stock";
import { maxCantidad, textoUnidadesDisponibles } from "@/lib/catalogo-vista";
import { useCart } from "@/context/CartContext";
import { useHidratado } from "@/lib/hidratado";
import { abrirHojaCarrito } from "@/components/BarraCarritoMobile";
import { AvisoReingresoForm } from "@/components/AvisoReingresoForm";
import { mostrarAvisoReingreso } from "@/lib/aviso-reingreso-visibilidad";
import { BotonComprarAhora } from "@/components/carrito/BotonComprarAhora";
import { BotonFavorito } from "@/components/BotonFavorito";
import { BotonCompartir } from "@/components/BotonCompartir";
import { GaleriaProducto } from "@/components/GaleriaProducto";
import { EntregaProducto } from "@/components/producto/EntregaProducto";
import { CONFIG_ENVIO_DEFAULT, type ConfigEnvio } from "@/lib/envio";
import type { DisponibilidadVista, LocalDisponibilidad } from "@/lib/disponibilidad-textos";
import { desdeParaCantidad, stockPorLocal, vistaParaCantidad } from "@/lib/disponibilidad-cantidad";
import { EspecificacionesProducto } from "@/components/producto/EspecificacionesProducto";
import { DudasProducto } from "@/components/producto/DudasProducto";
import type { Product } from "@/data/products";
import { CartIcon } from "@/components/catalogo/iconos";
import { itemDe } from "@/lib/tracking/eventos";
import { nombreDeLinea } from "@/lib/nombre-linea";
import { track } from "@/lib/tracking/track";
import { TEXTOS_VARIANTES, etiquetaDeOpcion, rutaFichaVariante } from "@/lib/variantes-ficha";
import { TEXTO_FUERA_DE_CUENTA } from "@/components/TarjetasPrecioCuenta";
import { useRegistro } from "@/components/MarcaProvider";

function CheckIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/**
 * Las dos caras del botón de agregar ("Agregar al carrito" / "Agregado")
 * apiladas en la misma celda: el botón no cambia de ancho y el cambio es una
 * transición (no keyframes), así que un segundo clic a mitad del cambio lo
 * retoma sin saltos. Misma curva que el resto de las altas; el blur de 2px
 * funde las dos caras para que no se lean superpuestas. Con reduced motion
 * queda sólo el fundido.
 */
const CARA_BOTON =
  "col-start-1 row-start-1 flex items-center justify-center gap-2 transition-[opacity,translate,filter] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:translate-y-0";
const CARA_VISIBLE = "translate-y-0 opacity-100 blur-0";
const CARA_ARRIBA = "-translate-y-2 opacity-0 blur-[2px]";
const CARA_ABAJO = "translate-y-2 opacity-0 blur-[2px]";
/** Cuánto queda "Agregado" antes de volver al texto de siempre. */
const MS_AGREGADO = 1600;

const CLASE_TONO_PILL: Record<TonoFicha, string> = {
  ok: "bg-success-soft text-success",
  demora: "bg-warning-soft text-warning",
  no: "bg-danger-soft text-danger",
};

/** Nombres de Alegra largos ("1 int y 1 toma 10 A (BI) stik superficie"): un escalón menos. */
const LARGO_NOMBRE_EXTENSO = 32;

/**
 * Ficha de producto. Los datos llegan resueltos desde el espejo del catálogo
 * (con el overlay del CRM) via el Server Component `producto/[id]/page.tsx`.
 *
 * Desktop: foto (7/12) con la descripción, la ficha técnica y las
 * especificaciones debajo; a la derecha (5/12) la columna de compra, fija
 * mientras se scrollea (top-24: debajo del header compacto, que aparece fijo al bajar). Mobile: foto 4:3, compra, detalle, y una barra fija
 * abajo con la cantidad y "Agregar al carrito" para que el botón esté siempre
 * a mano. Los bloques sin datos (descripción, ficha técnica,
 * especificaciones, relacionados) no se dibujan: un bloque que siempre dice
 * "no hay" no le sirve a nadie.
 */
export function ProductoClient({
  producto: productoLista,
  configEnvio = CONFIG_ENVIO_DEFAULT,
  envioUbicacion,
  envioUbicacionPorId,
  envioUbicacionPorTramo,
  localElegido,
  localDeZona = null,
  envioElegido,
  relacionados = null,
  rutaCategorias = [],
  disponibilidad,
  disponibilidadPorId,
  localesDisponibilidad,
  logosTarjetas = [],
  quedanPromo,
  slugDestacadoPromo,
  avisoReingreso = false,
}: {
  producto: Product;
  /** Promo de la home: unidades a precio de apertura que quedan si es la estrella (ver PromoFicha). */
  quedanPromo?: number | null;
  /**
   * Flag `aviso-reingreso`, resuelto en el server component de la ficha. Con él, un producto agotado
   * (la variante elegida) ofrece "Avisarme cuando ingrese". Apagado = solo "Sin stock", como siempre.
   */
  avisoReingreso?: boolean;
  /** Slug del medio destacado de las cards: el % de ahorro de la promo usa su precio, como la home. */
  slugDestacadoPromo?: string;
  /**
   * Con selector de variantes (`producto.grupo`): la disponibilidad de cada opción y los locales, para
   * cambiar de opción sin volver al servidor. Ausentes = ficha de un producto suelto.
   */
  disponibilidadPorId?: Record<string, DisponibilidadVista>;
  localesDisponibilidad?: LocalDisponibilidad[];
  /** Con selector: el texto del envío de cada opción (su plazo puede diferir). */
  envioUbicacionPorId?: Record<string, ReactNode>;
  /**
   * El texto del envío para más unidades de las que hay en la sucursal de origen, por id y por el
   * `desde` del tramo (`DisponibilidadVista.tramos`): el origen y el método por zona pueden cambiar.
   */
  envioUbicacionPorTramo?: Record<string, Record<number, ReactNode>>;
  /**
   * Flag `disponibilidad-sucursal`: disponibilidad del producto por modalidad, armada en el server.
   * Ausente = flag apagado (la ficha se ve como siempre).
   */
  disponibilidad?: { producto: DisponibilidadVista; locales: LocalDisponibilidad[] };
  /** Configuración de envío del CRM (reglas de venta): qué se anuncia del envío a domicilio. */
  configEnvio?: ConfigEnvio;
  /** Texto del envío según la ubicación del visitante (componente de servidor en su propio Suspense). */
  envioUbicacion?: ReactNode;
  /** Local de retiro elegido en "Enviar a" (slug): la ficha lo muestra primero. */
  localElegido?: string | null;
  /** Sucursal de la zona del visitante (slug, flag `disponibilidad-sucursal`): su local en el retiro resumido. */
  localDeZona?: string | null;
  /** Destino del envío elegido en "Enviar a" (calle o localidad): la ficha lo muestra primero. */
  envioElegido?: string | null;
  /** "Más de <categoría>", armado en el server (va en su propio Suspense). */
  relacionados?: ReactNode;
  /** Categoría del admin con sus padres (raíz → hoja), para las migas. Vacío = la de Alegra. */
  rutaCategorias?: string[];
  /** Logos de las tarjetas que acepta Mercado Pago: van al pie de "Ver medios de pago". */
  logosTarjetas?: PaymentLogo[];
}) {
  // Trato de la marca para los textos que le hablan al cliente (CLAUDE.md, «Registro por marca»).
  const r = useRegistro();
  // La ficha viene cacheada con el precio público; si el visitante tiene una lista privada, se pisa
  // acá (precio, sin "con medio" ni cuotas). Con sesión, hasta que llega se muestra un marcador.
  //
  // Con selector de variantes (flag `variantes-selector`) el producto que se ve es el de la opción
  // elegida: precio, stock, fotos y botón de agregar son los de ESA variante (un ítem real de Alegra).
  // Arranca en la opción de la URL; elegir otra cambia la dirección con `replaceState`, sin navegar.
  const opciones = productoLista.grupo?.opciones;
  const [opcionId, setOpcionId] = useState(productoLista.id);
  const elegida = opciones?.find((o) => o.id === opcionId)?.producto ?? productoLista;
  const productoElegido: Product = elegida;
  const producto = aplicarEstadoPrecio(
    productoElegido,
    usePreciosCuenta(opciones ? opciones.map((o) => o.id) : [productoLista.id]).get(productoElegido.id),
  );
  const precioPendiente = producto.precioCuenta === "pendiente";
  // Sus precios de cliente (lista privada), sólo en la ficha de un producto simple: el general con
  // transferencia tachado arriba (si el suyo es menor) y la etiqueta debajo. Sin lista, nada.
  const precioDeCliente = !opciones && esPrecioDeCliente(producto);
  const ahorroCliente = precioDeCliente
    ? porcentajeAhorro(producto.precioFinal ?? producto.price, producto.oldPrice)
    : null;
  const [qty, setQty] = useState(1);
  const { addItem, items: itemsCarrito, count: cantidadCarrito, updateQty, removeItem } = useCart();
  // Mientras hidrata, "no está en el carrito", como en el servidor (ver useHidratado).
  const hidratado = useHidratado();
  // Una vista por producto (no por cada cambio de precio de cuenta).
  const idVisto = productoElegido.id;
  useEffect(() => {
    track({ tipo: "ver_producto", item: itemDe(productoElegido) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a propósito: sólo al cambiar de producto
  }, [idVisto]);

  function elegirOpcion(id: string) {
    const nueva = opciones?.find((o) => o.id === id);
    if (!nueva) return;
    setOpcionId(id);
    // La cantidad elegida no puede pasar de lo que hay de la nueva opción.
    setQty((q) => Math.max(1, Math.min(q, maxCantidad(nueva.producto))));
    // La dirección refleja la opción (se puede compartir); sin recargar ni volver al servidor.
    window.history.replaceState(null, "", rutaFichaVariante(id));
  }
  // Confirmación en el mismo botón: agregar ya no abre el preview del header.
  const [agregado, setAgregado] = useState(false);
  const timerAgregado = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timerAgregado.current) clearTimeout(timerAgregado.current);
    },
    [],
  );

  // Una variante entra al carrito como "Modelo / Opción" (flag `variantes-selector`).
  const lineaCarrito = () => ({
    ...producto,
    name: nombreDeLinea(producto),
    image: producto.images?.[0]?.url,
    ...(producto.campania ? { precioHasta: producto.campania.fin } : {}),
  });

  function agregar() {
    addItem(lineaCarrito(), qty);
    setAgregado(true);
    if (timerAgregado.current) clearTimeout(timerAgregado.current);
    timerAgregado.current = setTimeout(() => setAgregado(false), MS_AGREGADO);
  }

  // Cuotas sobre el precio final unitario: sin IVA conocido no se calcula nada.
  const cuotas = producto.cuotasSinInteres;

  const { texto: textoEstado, tono: tonoEstado, agotado, aConfirmar } = estadoFicha(producto);
  // Sin cantidad si es 0 o menos (pasa con la simulación de stock): nada de
  // "En stock: 0 disponibles".
  const disponibles = textoUnidadesDisponibles(producto);
  // Disponibilidad por sucursal (flag `disponibilidad-sucursal`): la de la opción elegida y, de sus
  // tramos, la que vale para la cantidad elegida (una línea sale entera de una sola sucursal).
  const vistaBase = disponibilidadPorId?.[producto.id] ?? disponibilidad?.producto;
  const locales = (disponibilidadPorId?.[producto.id] && localesDisponibilidad) || disponibilidad?.locales || [];
  // La etiqueta dice de qué local son las unidades: el de retiro elegido o, con envío elegido, la
  // sucursal de su zona. Sin ubicación, cuántas hay en cada local. A pedido o agotado, la de siempre.
  const stockLocal =
    esAPedido(producto) || agotado
      ? null
      : stockPorLocal(
          vistaBase,
          locales,
          localElegido
            ? { local: localElegido, modalidad: "retiro" }
            : localDeZona
              ? { local: localDeZona, modalidad: "envio" }
              : null,
        );
  // Un ítem sin precio en Alegra llega a 0: nunca se ofrece a la venta (ver
  // `conPrecioSql` en src/lib/catalog.ts). La ficha se lee en vivo, así que el
  // filtro de los listados no la cubre y hay que cortar acá también.
  const sinPrecio = !(producto.price > 0);
  // Fuera de la cuenta de precios de esta tienda (E5): sin precio, pero se presenta como agotado
  // («Sin stock»), no como "Consulte el precio". `agotado` ya es true (stock `out`).
  const fueraDeCuenta = producto.fueraDeCuenta === true;
  const consultePrecio = sinPrecio && !fueraDeCuenta;
  // Mientras llega el precio de su cuenta no se puede agregar (el precio real todavía no se conoce).
  const noComprable = sinPrecio || precioPendiente;
  // Aviso de reingreso: sobre la variante ELEGIDA (un ítem real de Alegra); al elegir otra con stock
  // desaparece solo.
  const ofreceAviso = mostrarAvisoReingreso({ habilitado: avisoReingreso, producto, noComprable });
  // La línea verde es la del producto solo. Debajo, el nivel mayor que da una compra más grande
  // ("Hasta 8 cuotas… desde $X", datos públicos: sirve en la ficha cacheada). Con carrito, el
  // recuadro de abajo lo reemplaza (ya tiene / cuánto falta), para no decir lo mismo dos veces.
  const mejorCuota = mejorCuotaProducto(cuotas);
  const progresoCarrito = useProgresoCuotasCarrito(producto.id, qty, !noComprable && !agotado);
  // Con el carrito la compra puede alcanzar un nivel mayor que el del producto solo: la línea verde
  // pasa a ese nivel (con el monto de ESTE producto) y el recuadro sólo habla de lo que falta.
  const cuotasConCarrito = cuotasFichaConCarrito(progresoCarrito, producto.id, qty, mejorCuota);
  const metaCarrito = metaCuotasFicha(progresoCarrito, r, cuotasConCarrito !== null);
  const cuotasHasta = metaCarrito || cuotasConCarrito ? null : cuotasHastaFicha(cuotas);
  // Sólo para mostrar: el nombre real (para buscar, ordenar, SEO/JSON-LD)
  // sigue siendo `producto.name` tal como lo resolvió el servidor.
  const { nombre: nombreParaMostrar } = nombreConMarca(
    producto.name,
    producto.brand ? formatMarca(producto.brand) : undefined
  );
  const nombreExtenso = nombreParaMostrar.length > LARGO_NOMBRE_EXTENSO;

  const selector = (
    // El mismo contador que las cards y el carrito, en su tamaño grande. Sin
    // tacho: acá se elige la cantidad antes de agregar (mínimo 1).
    <QuantityStepper name="cantidad" aria-label="Cantidad" value={qty} onValueChange={setQty} min={1} max={maxCantidad(producto)} tone="soft" size="lg" />
  );
  // El mismo botón en la fila de desktop y en la barra de mobile: una sola
  // cantidad y un solo "Agregado" para los dos.
  const botonAgregar = (
    <Button
      size="lg"
      onClick={agregar}
      disabled={agotado || noComprable}
      className="flex min-w-0 flex-1 items-center justify-center gap-2 whitespace-nowrap"
    >
      <span className="grid">
        <span aria-hidden={agregado} className={`${CARA_BOTON} ${agregado ? CARA_ARRIBA : CARA_VISIBLE}`}>
          <CartIcon />
          {consultePrecio ? r("Consulte el precio", "Consultá el precio") : agotado ? "Sin stock" : "Agregar al carrito"}
        </span>
        <span aria-hidden={!agregado} className={`${CARA_BOTON} ${agregado ? CARA_VISIBLE : CARA_ABAJO}`}>
          <CheckIcon />
          Agregado
        </span>
      </span>
    </Button>
  );

  // Barra de mobile: igual que la card del catálogo. Sin cantidad previa: un
  // toque agrega 1 y el botón pasa a ser el contador del carrito (cada + o −
  // cambia el carrito al momento; con 1, el − es un tacho). Al lado, «Ver
  // carrito» abre la hoja del carrito (BarraCarritoMobile).
  const enCarrito = hidratado ? itemsCarrito.find((i) => i.id === producto.id) : undefined;
  // Cantidad para el plazo: la del selector o, en mobile (donde la barra cambia el carrito y el
  // selector queda en 1), la que ya está en el carrito. La mayor, sin sumar: sumarlas daría una
  // demora falsa en mobile.
  const cantidadPlazo = Math.max(qty, enCarrito?.qty ?? 0);
  const vistaCantidad = vistaBase ? vistaParaCantidad(vistaBase, cantidadPlazo) : undefined;
  const barraMobile = enCarrito ? (
    <div className="flex items-center gap-3">
      <QuantityStepper
        name="cantidad-carrito"
        aria-label="Cantidad en el carrito"
        value={enCarrito.qty}
        min={0}
        // Sin stock o sin precio no se suma más, pero se puede bajar.
        max={agotado || noComprable ? enCarrito.qty : Math.max(maxCantidad(producto), enCarrito.qty)}
        onValueChange={(n) => (n <= 0 ? removeItem(producto.id) : updateQty(producto.id, n))}
        decrementLabel="Quitar uno"
        incrementLabel="Agregar uno más"
        removeLabel="Quitar del carrito"
        tone="soft"
        size="lg"
      />
      <Button
        size="lg"
        onClick={abrirHojaCarrito}
        aria-haspopup="dialog"
        className="flex min-w-0 flex-1 items-center justify-center gap-2 whitespace-nowrap"
      >
        <CartIcon />
        Ver carrito ({cantidadCarrito})
      </Button>
    </div>
  ) : agotado || noComprable ? (
    <Button size="lg" disabled className="flex w-full items-center justify-center gap-2 whitespace-nowrap">
      <CartIcon />
      {consultePrecio ? r("Consulte el precio", "Consultá el precio") : agotado ? "Sin stock" : "Agregar al carrito"}
    </Button>
  ) : (
    // Las dos decisiones a la vista: sumar y seguir mirando, o comprar ya (va directo al checkout).
    <div className="flex items-center gap-2">
      <Button
        size="lg"
        variant="secondary"
        onClick={() => addItem(lineaCarrito(), 1)}
        aria-label="Agregar al carrito"
        className="flex shrink-0 items-center justify-center gap-2 whitespace-nowrap"
      >
        <CartIcon />
        Agregar
      </Button>
      <BotonComprarAhora producto={lineaCarrito()} className="min-w-0 flex-1" />
    </div>
  );

  const detalle = (
    <>
      {producto.description && (
        <section aria-labelledby="descripcion-titulo">
          <h2 id="descripcion-titulo" className="mb-3 font-display text-lg font-semibold text-text">
            Descripción
          </h2>
          <p className="max-w-prose whitespace-pre-line text-[15px] leading-relaxed text-text">
            {formatDescripcionProducto(
              producto.description,
              producto.brand ? formatMarca(producto.brand) : undefined
            )}
          </p>
        </section>
      )}
      <EspecificacionesProducto filas={producto.especificaciones} />
    </>
  );

  return (
    <>
      <main className="mx-auto w-full max-w-contenido flex-1 px-4 pt-6 lg:pb-16 lg:pt-8">
        {/* Breadcrumb */}
        <nav className="mb-5 truncate text-sm text-muted lg:mb-6">
          <Link href="/" className="text-muted transition-colors hover:text-accent">Inicio</Link>
          {(rutaCategorias.length ? rutaCategorias : producto.category ? [producto.category] : []).map((c) => (
            <Fragment key={c}>
              {" / "}
              <Link
                href={`/catalogo?categoria=${encodeURIComponent(c)}`}
                className="text-muted transition-colors hover:text-accent"
              >
                {formatRubro(c)}
              </Link>
            </Fragment>
          ))}
          {" / "}
          <span className="text-text">{nombreParaMostrar}</span>
        </nav>

        {/* Grilla con áreas: en mobile galería → compra → detalle; desde lg el
            detalle sube debajo de la galería y la compra ocupa la columna
            derecha entera (así puede quedar fija con sticky). La segunda fila
            es 1fr: la compra es más alta que la foto y, con dos filas auto, el
            sobrante se repartía también en la primera y alejaba el detalle. */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-12 lg:gap-y-10">
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
            <GaleriaProducto
              // Cada opción tiene sus fotos: la galería arranca de cero al cambiar.
              key={producto.id}
              fotos={producto.images}
              videos={producto.videos}
              nombre={nombreParaMostrar}
              etiqueta={!sinPrecio && producto.campania ? <PestaniaOferta pct={producto.campania.pct} /> : undefined}
              acciones={
                <>
                  <BotonCompartir />
                  {/* En desktop el favorito va junto al botón de compra. */}
                  <span className="lg:hidden">
                    <BotonFavorito productId={producto.id} />
                  </span>
                </>
              }
            />
          </div>

          <aside className="min-w-0 space-y-6 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
            <div>
              {producto.brand && (
                <Link
                  href={`/catalogo?marca=${encodeURIComponent(producto.brand)}`}
                  className="text-sm font-bold text-accent transition-colors hover:text-primary"
                >
                  {formatMarca(producto.brand)}
                </Link>
              )}
              <h1
                className={`mt-1 text-balance font-display font-semibold leading-[1.08] tracking-tight text-text ${
                  nombreExtenso ? "text-2xl lg:text-[30px]" : "text-[30px] lg:text-[40px]"
                }`}
              >
                {nombreParaMostrar}
              </h1>
              {producto.sku && (
                <p className="mt-3 flex items-center gap-2 text-[13px] text-muted">
                  Código
                  <span className="rounded-md bg-elevated px-2 py-0.5 font-bold tracking-wide text-text">
                    {producto.sku}
                  </span>
                </p>
              )}
            </div>

            {/* Modelo con variantes (flag `variantes-selector`): cada opción es un producto real, con
                su precio y su stock. Sin stock se ve y se puede elegir, pero no se compra. */}
            {opciones && (
              <VariantSelector
                label={TEXTOS_VARIANTES.etiquetaSelector}
                options={opciones.map((o) => ({
                  id: o.id,
                  label: etiquetaDeOpcion(o.etiqueta, agotadoSinModalidad(o.producto)),
                }))}
                value={producto.id}
                onChange={elegirOpcion}
                soldOutLabel={TEXTOS_VARIANTES.sinStock}
                unavailableLabel={TEXTOS_VARIANTES.noDisponible}
              />
            )}

            <div>
              {precioPendiente ? (
                <div aria-busy="true" aria-label="Cargando el precio" className="space-y-2">
                  <Skeleton className="h-10 w-44" />
                  <Skeleton className="h-4 w-56" />
                </div>
              ) : fueraDeCuenta ? (
                <p className="text-lg font-semibold text-muted">{TEXTO_FUERA_DE_CUENTA}</p>
              ) : sinPrecio ? (
                <p className="text-lg font-semibold text-muted">
                  {r(
                    "Precio no disponible. Consulte por WhatsApp o por teléfono.",
                    "Precio no disponible. Consultanos por WhatsApp o por teléfono.",
                  )}
                </p>
              ) : precioDeCliente ? (
                <>
                  <Badge tone="success" className="mb-2">
                    {TEXTOS_PRECIOS_CLIENTE.etiqueta}
                  </Badge>
                  <PrecioConImpuestos
                    price={producto.price}
                    precioFinal={producto.precioFinal}
                    preciosMedios={producto.preciosMedios}
                  />
                  {producto.oldPrice != null && (
                    <p className="mt-1.5 text-sm text-muted tabular-nums">
                      {TEXTOS_PRECIOS_CLIENTE.precioGeneral} <s>{fmtPrecio(producto.oldPrice)}</s>
                      {ahorroCliente != null ? (
                        <span className="font-semibold text-success"> · {TEXTOS_PRECIOS_CLIENTE.ahorro(ahorroCliente)}</span>
                      ) : null}
                    </p>
                  )}
                </>
              ) : (
                <PrecioConImpuestos
                  price={producto.price}
                  precioFinal={producto.precioFinal}
                  preciosMedios={producto.preciosMedios}
                />
              )}
              {!sinPrecio ? (
                producto.campania ? (
                  <CampaniaFicha producto={producto} />
                ) : (
                  <PromoFicha producto={producto} quedan={quedanPromo} slugDestacado={slugDestacadoPromo} />
                )
              ) : null}
              {!sinPrecio ? <PorCantidadFicha producto={producto} /> : null}
              {!sinPrecio && !aConfirmar && cuotas && producto.precioFinal != null && hayCuotasParaModal(cuotas) && (
                <div className="mt-3">
                  {cuotasConCarrito ? (
                    <CuotasLinea
                      opcion={{ ...cuotasConCarrito, sinInteres: true }}
                      tono="claro"
                      tamano="lg"
                      className="block"
                    />
                  ) : (
                    mejorCuota && <CuotasLinea opcion={mejorCuota} tono="claro" tamano="lg" className="block" />
                  )}
                  {cuotasHasta && (
                    <span className="block text-sm text-muted" data-testid="cuotas-hasta">
                      {TEXTOS_CUOTAS.hastaCuotasDesde(cuotasHasta.cuotas, cuotasHasta.minimo)}
                    </span>
                  )}
                  <MediosDePagoModal
                    precioFinal={producto.precioFinal}
                    cuotas={cuotas}
                    conCarrito={cuotasConCarrito}
                    logos={logosTarjetas}
                    preciosMedios={producto.preciosFormaModal}
                    mediosOffline={producto.preciosOfflineModal}
                    className="mt-0.5 text-accent transition-colors hover:text-primary"
                  />
                </div>
              )}
              {!noComprable && !agotado && !aConfirmar && <CuotasConCarrito meta={metaCarrito} />}
            </div>

            {stockLocal ? (
              <div data-stock-local>
                <p className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${CLASE_TONO_PILL[stockLocal.tono]}`}>
                  <span className="h-2 w-2 rounded-full bg-current" aria-hidden />
                  {stockLocal.texto}
                </p>
                {stockLocal.detalle && <p className="mt-1.5 text-sm text-muted">{stockLocal.detalle}</p>}
              </div>
            ) : (
              <p className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${CLASE_TONO_PILL[tonoEstado]}`}>
                <span className="h-2 w-2 rounded-full bg-current" aria-hidden />
                {textoEstado}
                {disponibles && `: ${disponibles}`}
              </p>
            )}

            {/* Cantidad + agregar (desktop; en mobile va en la barra fija). */}
            <div className="hidden items-center gap-3 lg:flex">
              {selector}
              {botonAgregar}
              <BotonFavorito productId={producto.id} />
            </div>
            {/* «Comprar ahora»: la cantidad elegida al carrito y directo al checkout (desktop). */}
            {!agotado && !noComprable ? (
              <BotonComprarAhora producto={lineaCarrito()} cantidad={qty} className="hidden w-full lg:inline-flex" />
            ) : null}
            {aConfirmar && (
              <p className="hidden text-sm text-muted lg:block" data-testid="se-confirma-por-contacto">
                {TEXTO_SE_CONFIRMA_POR_CONTACTO}
              </p>
            )}
            {ofreceAviso && <AvisoReingresoForm key={producto.id} alegraId={producto.id} />}

            {/* Ficha técnica: sólo si el CRM cargó un PDF. En la columna de compra para que se vea sin bajar. */}
            {producto.fichaTecnicaUrl && (
              <FichaTecnicaModal url={producto.fichaTecnicaUrl} nombreProducto={nombreParaMostrar} />
            )}

            <EntregaProducto
              configEnvio={configEnvio}
              envioUbicacion={
                envioUbicacionPorTramo?.[producto.id]?.[desdeParaCantidad(vistaBase, cantidadPlazo)] ??
                envioUbicacionPorId?.[producto.id] ??
                envioUbicacion
              }
              disponibilidad={vistaCantidad ? { producto: vistaCantidad, locales } : undefined}
              localElegido={localElegido}
              localDeZona={localDeZona}
              envioElegido={envioElegido}
              consultaWhatsapp={textoConsultaProducto(nombreParaMostrar, producto.sku)}
              aPedido={esAPedido(producto) ? producto.ventaSinStock!.texto : undefined}
            />

            {/* Preguntas sugeridas al asesor: sólo con el chat montado. */}
            <DudasProducto producto={producto} />
          </aside>

          <div className="min-w-0 space-y-10 lg:col-start-1 lg:row-start-2">{detalle}</div>
        </div>

        {relacionados}

        {/* Barra de compra en mobile. Sticky (no fixed) y última del main:
            acompaña todo el scroll de la ficha y se detiene donde empieza el
            footer, así nunca lo tapa. `data-barra-compra`: el launcher del
            chat se corre arriba de ella (globals.css). */}
        <div data-sin-footer-mobile data-barra-compra className="sticky bottom-0 z-30 -mx-4 mt-10 border-t border-border bg-surface/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
          {barraMobile}
          {aConfirmar && (
            <p className="mt-2 text-center text-xs text-muted" data-testid="se-confirma-por-contacto-barra">
              {TEXTO_SE_CONFIRMA_POR_CONTACTO}
            </p>
          )}
        </div>
      </main>

      {/* El cambio de texto del botón no se anuncia solo. */}
      <span role="status" className="sr-only">
        {agregado ? "Producto agregado al carrito." : ""}
      </span>
    </>
  );
}
