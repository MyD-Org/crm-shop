import { campaniasVigentes } from "@/lib/campanias/vigentes";
import { cache, Suspense } from "react";
import { getTarjetasMercadoPago } from "@/lib/pagos/tarjetas-aceptadas-mp";
import { logosTarjetas } from "@/lib/pagos/tarjetas-aceptadas";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { idDeRuta } from "@/lib/id-producto";
import { alternativaDeVariantePublica, productoPublico, rutaCategoriaPublica } from "@/lib/catalogo-publico";
import { flagsPublicos } from "@/lib/flags-publicos";
import { avisoReingresoActivo } from "@/lib/aviso-reingreso-flag";
import { metadataProducto } from "@/lib/producto-metadata";
import { getMarca } from "@/lib/marca";
import { jsonLdProductoHtml } from "@/lib/producto-jsonld";
import { ProductoClient } from "@/components/ProductoClient";
import { getContenidoHome } from "@/lib/home-datos";
import { estadoPromo } from "@/lib/promociones/promo";
import { quedanEstrella } from "@/lib/promociones/stock";
import { CONFIG_ENVIO_DEFAULT, configEnvioPublica, textoEnvioFicha } from "@/lib/envio";
import { reglasVentaCacheadas } from "@/lib/sucursales-datos";
import { envioPorZonaHabilitado } from "@/lib/envio-zona-flag";
import { RelacionadosProducto } from "@/components/producto/RelacionadosProducto";
import { dispCatalogo, dispDelVisitante } from "@/lib/zona-servidor";
import { ubicacionDelVisitante } from "@/lib/ubicacion-servidor";
import { disponibilidadParaMostrar } from "@/lib/disponibilidad-vista";
import { usarAtributosEstructurados } from "@/lib/catalogo-atributos-uso";
import { estadoEnvio } from "@/lib/disponibilidad-textos";
import type { DisponibilidadEnvio } from "@/lib/sucursales-disponibilidad";
import { urlCanonicaDelSitio } from "@/lib/sitio-url";
import { EnvioProductoUbicacion } from "@/components/producto/EnvioProductoUbicacion";
import { origenDeEnvioProducto } from "@/lib/envio-plan";

type Props = { params: Promise<{ id: string }> };

/**
 * Una sola lectura por request: la comparten la metadata y la página. Sale de
 * la caché compartida del catálogo (tag `catalogo`); el flag
 * `catalogo-solo-visibles` se evalúa acá, por request, y viaja en la clave.
 * El precio y el stock que se cobran NO salen de acá: el carrito y el pedido
 * cotizan del espejo en vivo.
 */
const productoDe = cache(async (id: string) => {
  // Con el flag `disponibilidad-sucursal`, `disp` es el del catálogo: igual para todos (stock en
  // cualquier local, sin lo que ninguna sucursal ofrece). Sin flag: undefined.
  // Tabla "Características" (fichas estructuradas, fase 2): sólo con el flag `busqueda-ia` y con
  // `catalog_atributos` legible; si no, la ficha de siempre (sin la tabla).
  const [{ soloVisibles, variantes, mediosPrecio }, disp, estructurados, campanias] = await Promise.all([
    flagsPublicos(),
    dispCatalogo(),
    usarAtributosEstructurados(),
    // Campañas de precios activas AHORA (fuera de la caché: parte de su clave).
    campaniasVigentes(),
  ]);
  // `variantes` (flag `variantes-selector`): overlay del ancla del grupo; apagado, la llamada de siempre.
  return productoPublico(id, soloVisibles, disp, estructurados, mediosPrecio?.ficha, mediosPrecio?.cuotas, mediosPrecio?.modal, variantes, campanias);
});

/** Vista previa del link (WhatsApp, Google…). Ver src/lib/producto-metadata.ts. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [producto, marca] = await Promise.all([productoDe(idDeRuta((await params).id)), getMarca()]);
  if (!producto) return {};
  return metadataProducto(producto, Boolean(urlCanonicaDelSitio()), marca.nombre);
}

export default async function ProductoPage({ params }: Props) {
  const id = idDeRuta((await params).id);
  const [producto, reglas, { soloVisibles, variantes, mediosPrecio }, disp, dispEntrega, tarjetas, { promociones }, campanias, avisoReingreso] = await Promise.all([
    productoDe(id),
    // Flag `envio-por-zona`: prendido, la config de envío trae los métodos por zona (para estimar en la ficha).
    envioPorZonaHabilitado().then((envioZona) => reglasVentaCacheadas(envioZona)),
    flagsPublicos(),
    dispCatalogo(),
    dispDelVisitante(),
    getTarjetasMercadoPago(),
    getContenidoHome(),
    campaniasVigentes(),
    // Flag `aviso-reingreso`: se resuelve acá, por request, y baja como prop (nunca dentro de `use cache`).
    avisoReingresoActivo(),
  ]);
  // Local de retiro elegido en "Enviar a" (si la lectura falla, sin local elegido).
  const eleccion = (await ubicacionDelVisitante().catch(() => null))?.eleccion;
  const localElegido = eleccion?.tipo === "retiro" ? (eleccion.sucursal?.slug ?? null) : null;
  // Envío elegido: la dirección guardada (calle y altura) o, si es una localidad, su nombre.
  const envioElegido = eleccion?.tipo === "envio" ? (eleccion.direccion?.calle || eleccion.localidad || null) : null;

  if (!producto) {
    // Variante oculta por el admin o inactiva en Alegra (flag `variantes-selector`): no se muestra
    // como comprable. Si el modelo tiene otra opción disponible, la ficha de esa; si no, 404.
    const alternativa = variantes ? await alternativaDeVariantePublica(id, soloVisibles, disp) : null;
    if (alternativa) redirect(`/producto/${encodeURIComponent(alternativa)}`);
    notFound();
  }
  // "Retiro en <local>: ..." por cada local y "Envío a domicilio: ..." (sólo con el flag
  // `disponibilidad-sucursal`), sin que el visitante elija nada. El envío usa la zona del visitante
  // (perfil o predeterminada) sólo para el plazo; no cambia qué se ve.
  // Con selector de variantes (flag `variantes-selector`), la disponibilidad de TODAS las opciones:
  // elegir otra no vuelve al servidor.
  const idsDisponibilidad = producto.grupo ? producto.grupo.opciones.map((o) => o.id) : [producto.id];
  // Con tramos por cantidad: la ficha cambia el plazo si se piden más unidades de las que hay en un
  // local (la línea entera sale de otra sucursal), sin volver al servidor.
  const disponibilidad = await disponibilidadParaMostrar(idsDisponibilidad, dispEntrega, undefined, variantes, true);
  const configEnvio = reglas.envio ?? CONFIG_ENVIO_DEFAULT;
  const envioCon = (envio: DisponibilidadEnvio | null | undefined) => (
    <Suspense fallback={textoEnvioFicha(configEnvio)}>
      <EnvioProductoUbicacion
        configEnvio={configEnvio}
        plazo={envio ? estadoEnvio(envio) : null}
        // Misma condición de origen que el checkout: un producto que hay que traer de otra sucursal no
        // anticipa el método por zona («Llega hoy») que después no se cobra.
        origen={origenDeEnvioProducto(dispEntrega, envio)}
      />
    </Suspense>
  );
  const envioDe = (id: string) => envioCon(disponibilidad?.productos[id]?.envio);
  // Un slot por tramo cuyo envío difiere del de 1 unidad (origen o estado): son pocos (uno por
  // sucursal como mucho) y se resuelven en el servidor, como el de siempre.
  const envioPorTramo = Object.fromEntries(
    Object.entries(disponibilidad?.productos ?? {}).flatMap(([id, p]) => {
      const distintos = (p.tramos ?? []).filter(
        (t) => t.envio?.estado !== p.envio?.estado || t.envio?.origen !== p.envio?.origen,
      );
      return distintos.length ? [[id, Object.fromEntries(distintos.map((t) => [t.desde, envioCon(t.envio)]))]] : [];
    }),
  );
  // Migas: la categoría del admin con sus padres. Sin ella, la de Alegra.
  const rutaCategorias = producto.categoriaPropiaId ? await rutaCategoriaPublica(producto.categoriaPropiaId) : [];
  // Promo de la home: si este producto es la estrella con contador y la promo está vigente, las
  // unidades que quedan. La hora es la del request (la cookie de ubicación ya se leyó arriba).
  const estrella = promociones.estrella;
  const quedanPromo =
    estrella?.unidadesPromo &&
    producto.sku &&
    estrella.sku.trim().toUpperCase() === producto.sku.toUpperCase() &&
    estadoPromo(promociones, ahoraServidor()) === "vigente"
      ? await quedanEstrella(estrella, producto.id)
      : undefined;

  return (
    <>
      {/* Structured data (Rich Results de Google): ver src/lib/producto-jsonld.ts. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdProductoHtml(producto, urlCanonicaDelSitio()),
        }}
      />
      <ProductoClient
        producto={producto}
        configEnvio={configEnvioPublica(configEnvio)}
        localElegido={localElegido}
        // Sólo con envío elegido: sin ubicación la zona es la sucursal predeterminada, no la del visitante.
        localDeZona={eleccion?.tipo === "envio" ? (dispEntrega?.zona ?? null) : null}
        quedanPromo={quedanPromo}
        slugDestacadoPromo={mediosPrecio?.destacado?.slug}
        avisoReingreso={avisoReingreso}
        envioElegido={envioElegido}
        // La ubicación sale de la cookie: va en un hueco por request, con la regla general de
        // fallback, para que la ficha siga con su shell estático.
        envioUbicacion={envioDe(producto.id)}
        envioUbicacionPorTramo={Object.keys(envioPorTramo).length ? envioPorTramo : undefined}
        envioUbicacionPorId={
          producto.grupo ? Object.fromEntries(producto.grupo.opciones.map((o) => [o.id, envioDe(o.id)])) : undefined
        }
        disponibilidad={
          disponibilidad?.productos[producto.id]
            ? { producto: disponibilidad.productos[producto.id], locales: disponibilidad.locales }
            : undefined
        }
        disponibilidadPorId={producto.grupo ? disponibilidad?.productos : undefined}
        localesDisponibilidad={producto.grupo ? disponibilidad?.locales : undefined}
        rutaCategorias={rutaCategorias}
        logosTarjetas={logosTarjetas(tarjetas)}
        relacionados={
          producto.categoriaPropiaId || producto.category ? (
            <Suspense fallback={null}>
              <RelacionadosProducto
                categoriaPropiaId={producto.categoriaPropiaId}
                categoria={producto.category}
                productoId={producto.id}
                origen={{ name: producto.name, brand: producto.brand, price: producto.price }}
                soloVisibles={soloVisibles}
                agrupar={variantes}
                disp={disp}
                destacado={mediosPrecio?.destacado}
                cuotas={mediosPrecio?.cuotas}
                campanias={campanias}
              />
            </Suspense>
          ) : null
        }
      />
    </>
  );
}

/** Fuera del componente: la hora del request (la página ya leyó la cookie, nunca se cachea). */
function ahoraServidor(): number {
  return Date.now();
}
