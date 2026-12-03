import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guardas estáticas de las cachés (Cache Components). Lo que rompen se ve
 * recién en producción: un precio viejo en el carrito, datos de un visitante
 * en una caché compartida o un aviso del CRM que no invalida nada.
 */
const SRC = __dirname;

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) return nombre === "__fixtures__" ? [] : archivos(ruta);
    return /\.(ts|tsx)$/.test(nombre) && !/\.test\.tsx?$/.test(nombre) ? [ruta] : [];
  });
}

const CODIGO = archivos(SRC).map((ruta) => ({
  ruta: relative(SRC, ruta),
  src: readFileSync(ruta, "utf8"),
}));

/** Sólo directivas reales (una línea que es la directiva), no menciones en comentarios. */
const DIRECTIVA = /^\s*["']use cache(?::\s*(?:remote|private))?["'];?\s*$/m;

/**
 * Los únicos módulos con scopes cacheados. Todo lo que se sirve a cualquier
 * visitante y nada del visitante: contenido de la home, año del footer, el
 * catálogo público y los archivos de la
 * imagen OG del sitio. También las búsquedas frecuentes de la guía del
 * buscador (iguales para todos; salen de la caché de interpretaciones). Y la lista
 * de tarjetas que acepta Mercado Pago (footer y checkout): igual para todos, no cotiza. Y la marca
 * de la tienda (nombre, textos, logos) y `lib/tema-tenant-datos.ts` su tema (paleta): una por
 * proyecto, no dependen del visitante. Y las modalidades de venta sin stock activas
 * (`lib/venta-sin-stock-repo.ts`, tag `catalogo`): configuración del CRM, no precio ni stock; la
 * cotización las usa para decidir qué líneas van a pedido y `crearPedido` las relee sin caché en
 * la transacción (si difieren, no crea el pedido y vence la caché).
 */
const CON_CACHE = [
  "app/imagen-para-compartir/route.tsx",
  "lib/home-datos.ts",
  "lib/home-guardar.ts",
  "lib/institucional/datos.ts",
  "lib/marcas/marcas-datos.ts",
  "lib/marca.ts",
  "lib/tema-tenant-datos.ts",
  "components/SiteFooter.tsx",
  "lib/catalogo-publico.ts",
  "lib/sucursales-datos.ts",
  "lib/busqueda-inteligente/frecuentes.ts",
  "lib/medios-pago-datos.ts",
  "lib/cuentas-bancarias-datos.ts",
  "lib/pagos/tarjetas-aceptadas-mp.ts",
  // Cuotas sin interés de la cuenta de Mercado Pago (iguales para todos los visitantes).
  "lib/pagos/cuotas-sin-interes-mp.ts",
  "lib/venta-sin-stock-repo.ts",
  // Las VENTANAS de las campañas de precios (iguales para todos). Qué campaña rige se decide afuera,
  // con el reloj del request; el checkout las lee sin caché (`campaniasActivasEn`).
  "lib/campanias/vigentes.ts",
];

/** Lo que cotiza o cobra: siempre del espejo en vivo (FRS-4). */
const SIN_CACHE = /^(app\/carrito\/|app\/mi-cuenta\/|app\/api\/carrito\/|app\/api\/pedidos\/|app\/checkout\/|app\/api\/pagos\/|lib\/cotizacion\.ts$|lib\/carrito-precios\.ts$|lib\/pedidos\.ts$|components\/CheckoutClient\.tsx$)/;

describe("guardas de caché", () => {
  it("no queda ningún `force-dynamic` (con Cache Components se usa Suspense/connection)", () => {
    const con = CODIGO.filter((a) => a.src.includes("force-dynamic")).map((a) => a.ruta);
    expect(con).toEqual([]);
  });

  it("`'use cache'` sólo en los módulos permitidos", () => {
    const con = CODIGO.filter((a) => DIRECTIVA.test(a.src)).map((a) => a.ruta).sort();
    expect(con).toEqual([...CON_CACHE].sort());
  });

  it("revalidateTag siempre con perfil (el de un argumento está deprecado)", () => {
    for (const { ruta, src } of CODIGO) {
      for (const m of src.matchAll(/\brevalidateTag\(([^()]*)\)/g)) {
        expect(m[1], `${ruta}: revalidateTag(${m[1]})`).toContain(",");
      }
    }
  });

  it("carrito, cotización, checkout y pedidos no leen de las cachés compartidas", () => {
    const cotizan = CODIGO.filter((a) => SIN_CACHE.test(a.ruta));
    expect(cotizan.length).toBeGreaterThan(5);
    for (const { ruta, src } of cotizan) {
      expect(src, ruta).not.toMatch(/catalogo-publico/);
    }
  });

  it("las funciones cacheadas no evalúan flags ni leen el request (van como argumento)", () => {
    for (const ruta of ["lib/catalogo-publico.ts", "lib/catalog.ts", "lib/busqueda-inteligente/frecuentes.ts"]) {
      const src = CODIGO.find((a) => a.ruta === ruta)!.src;
      expect(src, ruta).not.toMatch(/from "@\/flags"|-flag"|flags-publicos|next\/headers|identidadActual|esAdmin/);
    }
  });

  it("toda función cacheada del catálogo recibe la cuenta de precios como primer argumento (clave)", () => {
    // Precios por cuenta (change `precios-desde-listas-alegra`, D3): la cuenta sale del entorno y se
    // resuelve AFUERA de la caché; entra como argumento para que la clave cambie con ella. Leerla
    // adentro haría que dos despliegues con cuentas distintas compartan la misma entrada.
    const src = CODIGO.find((a) => a.ruta === "lib/catalogo-publico.ts")!.src;
    const funciones = [...src.matchAll(/(?:async\s+)?function\s+(\w+)\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*([\w$]+)\s*:\s*(\w+)/g)];
    const directivas = [...src.matchAll(new RegExp(DIRECTIVA.source, "gm"))];
    expect(directivas.length).toBeGreaterThan(10);
    // Sólo lee el árbol de categorías del Shop (sin productos ni precios).
    const SIN_PRODUCTOS = new Set(["rutaCategoriaCacheada"]);
    for (const d of directivas) {
      const f = funciones.filter((m) => m.index! < d.index!).at(-1);
      expect(f, `directiva sin función en el índice ${d.index}`).toBeDefined();
      const [, nombre, param, tipo] = f!;
      if (SIN_PRODUCTOS.has(nombre)) continue;
      expect(`${nombre}(${param}: ${tipo}`, nombre).toBe(`${nombre}(cuenta: string`);
    }
  });

  it("la cuenta de precios no se lee adentro de la caché ni en la capa de consultas", () => {
    // `catalog.ts` recibe la cuenta: nunca la lee del entorno. En `catalogo-publico.ts` se lee sólo
    // en las funciones públicas (afuera de cada scope cacheado).
    expect(CODIGO.find((a) => a.ruta === "lib/catalog.ts")!.src).not.toMatch(/shopCuentaPrecios|shopCuentaAlegra|SHOP_CUENTA_ALEGRA/);
    const src = CODIGO.find((a) => a.ruta === "lib/catalogo-publico.ts")!.src;
    for (const d of src.matchAll(new RegExp(DIRECTIVA.source, "gm"))) {
      // El cuerpo del scope cacheado: desde la directiva hasta la próxima función de nivel superior.
      const resto = src.slice(d.index!);
      const fin = resto.search(/\n(?:export\s+)?(?:async\s+)?function\s/);
      const cuerpo = fin === -1 ? resto : resto.slice(0, fin);
      expect(cuerpo).not.toMatch(/shopCuentaPrecios|shopCuentaAlegra|process\.env/);
    }
  });

  it("toda lectura del catálogo pasa la cuenta al filtro de tenant (`enTenantCatalogo(cuenta)`)", () => {
    const sinCuenta = CODIGO.filter((a) => /enTenantCatalogo\(\s*\)/.test(a.src)).map((a) => a.ruta);
    expect(sinCuenta).toEqual([]);
    // Las vistas viejas (una fila por producto, sin cuenta) no se leen más.
    const viejas = CODIGO.filter((a) =>
      /["']catalog_products_shop(?:_privados)?["']|public\.catalog_products_shop(?:_privados)?\s/.test(a.src),
    ).map((a) => a.ruta);
    expect(viejas).toEqual([]);
  });
});
