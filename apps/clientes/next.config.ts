import type { NextConfig } from "next";
import { hostsDeMedios } from "./src/lib/catalogo-medios";
import { REDIRECTS_MI_CUENTA } from "./src/lib/mi-cuenta-redirects";
import { normalizarUrlAiApi } from "./src/lib/ai-api-config";
import { headersCheckout, headersDeSeguridad, headersPagar, headersPagoNave } from "./src/lib/headers-seguridad";
import { rewritesPosthog } from "./src/lib/tracking/config";

const nextConfig: NextConfig = {
  // Shell estático + huecos por request (Partial Prerendering). Lo que depende
  // del visitante (identidad, favoritos, carrito, chat, flags) se resuelve
  // dentro de <Suspense>; el contenido de la home (home_content) sale de
  // `'use cache'` con el tag `home` (src/lib/cache-tags.ts) y se invalida con
  // `updateTag` desde el editor. Ver src/lib/home-datos.ts. Los datos públicos
  // del catálogo y la oferta de cuotas que leen los huecos salen de
  // `'use cache: remote'` (src/lib/catalogo-publico.ts, src/lib/cuotas-datos.ts).
  cacheComponents: true,
  cacheLife: {
    // Contenido de la home: sólo cambia por el editor (updateTag), así que la
    // vida es larga; revalidate diario por si algo se escapa.
    home: { stale: 300, revalidate: 86400, expire: 2592000 },
    // Rama de error (defaults o vacío): nunca guardar un fallback por horas.
    // expire no baja de 300: una caché que vence en menos de 5 minutos queda
    // fuera del prerender (hueco dinámico) y el shell que la lee sin Suspense
    // (anuncio, footer) rompería el build o la revalidación si la base falla.
    degradado: { stale: 30, revalidate: 60, expire: 300 },
    // Catálogo (listado, facetas, ficha, nav y destacados): lo renueva el
    // aviso del CRM al terminar la sync o un drenaje de stock con cambios
    // (revalidateTag del tag `catalogo`). expire 900 = TTL de seguridad de
    // 15 minutos por si ese aviso se pierde; revalidate 600 lo refresca en
    // segundo plano con tráfico.
    catalogo: { stale: 60, revalidate: 600, expire: 900 },
    // Sucursales y zonas (para mostrar el selector de zona): las renueva el ping del CRM al
    // guardar (tag `sucursales`); si se pierde, vencen solas a los 5 minutos. expire no baja de
    // 300 (ver `degradado`).
    sucursales: { stale: 60, revalidate: 300, expire: 300 },
    // Marca de la tienda (nombre, textos, logos): cambia casi nunca; la renueva el ping del CRM al
    // guardar (tag `marca`) y, si se pierde, vence a la hora. Con el perfil `degradado` si la
    // lectura falla (ver src/lib/marca.ts).
    marca: { stale: 60, revalidate: 600, expire: 3600 },
    // Búsquedas frecuentes de la guía del buscador (flag `busqueda-ia`): salen
    // de la caché de interpretaciones y cambian despacio. Una hora.
    busquedas: { stale: 300, revalidate: 3600, expire: 3600 },
  },
  experimental: {
    // El caché de filesystem de Turbopack (beta, on por defecto en Next 16.1+)
    // se corrompe y rompe el dev con errores "SST file" / build-manifest ENOENT.
    // Lo desactivamos hasta que sea estable.
    turbopackFileSystemCacheForDev: false,
    // Con el manejador viejo, al tocar un producto desde abajo del catálogo la
    // ficha abría con el scroll al fondo (footer): en prod Next no llegaba a
    // subir y solo quedaba el recorte del navegador al achicarse la página.
    appNewScrollHandler: true,
  },
  // Comprobantes de pago: HEIC/HEIF → JPEG con heic-decode (WASM de
  // libheif-js) y sharp (binario nativo). Se cargan desde node_modules en
  // runtime en vez de empaquetarse (sharp ya está en la lista automática de
  // Next; se nombra igual para que quede explícito).
  serverExternalPackages: ["sharp", "heic-decode", "libheif-js"],
  images: {
    // Sin optimizador de Vercel: en el plan Hobby la cuota mensual se agota y
    // toda imagen sin caché responde 402 (card rota). El loader pide a R2 el
    // ancho que ya generó el admin (320/800/1600) y deja el resto de las URLs
    // tal cual. Ver src/lib/imagen-loader.ts.
    loader: "custom",
    loaderFile: "./src/lib/imagen-loader.ts",
    // Anchos del srcset = las variantes que existen en R2 (320/800/1600). Con anchos
    // intermedios (828, 1080) el loader saltaba a la de 1600 en casi todos los
    // celulares: 800 quedaba apenas corta. Los de imageSizes, todos menores que 320.
    deviceSizes: [320, 800, 1600],
    imageSizes: [16, 32, 64, 128, 256],
    // Fotos del overlay del CRM: sólo los hosts de SHOP_MEDIA_HOSTS (separados
    // por coma). Sin la variable la lista queda vacía y las cards muestran el
    // placeholder (mapFilaToProduct descarta las fotos de hosts no listados).
    // Ningún host literal acá: el repo es público.
    remotePatterns: hostsDeMedios().map((hostname) => ({
      protocol: "https" as const,
      hostname,
      pathname: "/**",
    })),
  },
  // La misma lista de hosts, inlineada en el bundle del cliente para
  // `imagenNext` (src/components/catalogo/imagen-next.tsx): decide si una URL
  // va por el optimizador o por un <img> común. Se evalúa en build, igual que
  // remotePatterns: cambiar SHOP_MEDIA_HOSTS exige redeploy.
  env: { HOSTS_IMAGENES: hostsDeMedios().join(",") },
  // URLs viejas de Mi cuenta (pestañas y detalle en singular) a las rutas por
  // sección. Se resuelven antes que el filesystem: no se renderiza nada.
  redirects: async () => [
    ...REDIRECTS_MI_CUENTA,
    // Link corto de la bio de Instagram: la visita queda atribuida por las UTM.
    // Temporal (307) para poder cambiar el destino sin que los navegadores lo cacheen.
    {
      source: "/ig",
      destination: "/?utm_source=instagram&utm_medium=social&utm_campaign=bio",
      permanent: false,
    },
  ],
  // Headers de seguridad en todas las respuestas. La CSP va aplicada en staging
  // (Preview) y en Report-Only en producción salvo CSP_APLICAR (ver
  // src/lib/headers-seguridad.ts). Se evalúa en build: cambiar las variables
  // que la alimentan exige redeploy.
  // El checkout lleva además el host de Payway en connect-src (tokenización de la tarjeta en el
  // navegador); si dos reglas fijan el mismo header gana la última, por eso va después.
  headers: async () => [
    { source: "/:path*", headers: headersDeSeguridad() },
    { source: "/checkout", headers: headersCheckout() },
    { source: "/checkout/nave", headers: headersPagoNave() },
    // Enlace «Pagar su pedido» (compra de invitado): sin referrer, sin caché, sin indexar.
    { source: "/pagar/:path*", headers: headersPagar() },
  ],
  // Chat con el agente: el widget habla con ai-api por el mismo origen (sin
  // CORS). Sólo existe si AI_API_URL está definida; que el chat se muestre lo
  // decide el flag `chat-ia` (src/lib/chat-ia-flag.ts), no esta regla.
  //
  // PostHog: la ingesta va por `/ingest` en el mismo origen (sin hosts nuevos en
  // la CSP y menos cortes de bloqueadores). Sólo con POSTHOG_KEY; que se cargue
  // lo decide el flag `tracking` (src/lib/tracking-flag.ts).
  rewrites: async () => {
    const aiApi = normalizarUrlAiApi(process.env.AI_API_URL);
    return [
      ...(aiApi ? [{ source: "/ai-api/:path*", destination: `${aiApi}/:path*` }] : []),
      ...rewritesPosthog(),
    ];
  },
  // El SDK de PostHog manda a rutas con barra final (`/ingest/e/`): sin esto
  // Next las redirige (308) y el proxy de arriba pierde los eventos. Las
  // páginas con y sin barra quedan iguales; el canonical (metadataBase) marca
  // la buena.
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
