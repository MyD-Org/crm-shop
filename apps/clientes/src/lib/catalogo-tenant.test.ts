import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dbGrabadora,
  esLecturaDelArbol,
  sinLecturaDelArbol,
  type ConsultaGrabada,
} from "@/db/__fixtures__/db-grabadora";

/**
 * Guarda de tenant del catálogo (D8 de `catalogo-shop-desde-crm`).
 *
 * Las vistas del CRM (`catalog_products_shop_cuenta`, `catalog_categories_shop`) son de
 * TODOS los tenants y son la base de cada consulta del catálogo: una consulta
 * que se olvide del tenant muestra, cotiza o vende productos de otra empresa.
 * Este test corre cada función pública que lee el catálogo y exige, en CADA
 * consulta que nombra la vista de productos:
 *  - que la tenga de base (`from "public"."catalog_products_shop_cuenta"`) o que sea la
 *    rama de categorías de Alegra (base = vista de categorías);
 *  - `"catalog_products_shop_cuenta"."tenant_id" = $n` en el WHERE, con el tenant;
 *  - si joinea la vista de categorías, el tenant EN el ON del join.
 * Y que ninguna consulta lea las tablas viejas del Shop.
 *
 * Precios por cuenta (0112 del CRM, change `precios-desde-listas-alegra`): la vista tiene una fila
 * por producto Y cuenta de precios. Cada consulta exige además
 * `"catalog_products_shop_cuenta"."cuenta" = $n` con la cuenta del despliegue: sin eso un mismo
 * producto llega dos veces, con los precios de las dos tiendas. El test corre con una cuenta que
 * no es `principal` (la cuenta por defecto) para que un valor fijo no pase por casualidad.
 */

const TENANT = "tenant-guarda";
const CUENTA = "mdp";

let arbol: unknown[][] = [];
let grabadora = dbGrabadora();
vi.mock("@/db", () => ({ getDb: () => grabadora.db }));

import {
  getCatalogo,
  getCategorias,
  getCandidatosCategoria,
  getCandidatosHermanas,
  getCategoriaExacta,
  getIdAlternativoDeVariante,
  getMarcasDelCatalogo,
  getProductosPorSkus,
  getValoresMarca,
  getVariantesDeGrupo,
  contarCatalogo,
  representantesDePadres,
  getFacetas,
  getPaginaCatalogo,
  getProducto,
  getProductosPorIds,
} from "./catalog";
import { cotizar } from "./cotizacion";
import { disponiblesEnTx } from "./stock-disponible";
import { idListaGeneral } from "./contactos-espejo";
import { noVisiblesEnTx } from "./stock-disponible";
import { leerDisponibilidadBruta } from "./stock-sucursal";
import { elegibleParaAviso } from "./aviso-reingreso-elegibilidad";
import { productosAvisables } from "./aviso-reingreso-disponibilidad";
import { preciosCuentaPorIds, preciosPrivados } from "./precios-privados-repo";
import { validarUnidadesEnTx } from "./campanias/unidades";

beforeEach(() => {
  vi.stubEnv("SHOP_TENANT_ID", TENANT);
  vi.stubEnv("SHOP_CUENTA_ALEGRA", CUENTA);
  arbol = [];
  // count(*) = 1 para que la página también dispare la consulta de filas.
  grabadora = dbGrabadora((c) => (esLecturaDelArbol(c) ? arbol : c.sql.includes("count(*)") ? [[1]] : []));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const TENANT_PRODUCTOS = /"catalog_products_shop_cuenta"\."tenant_id" = \$(\d+)/g;
const CUENTA_PRODUCTOS = /"catalog_products_shop_cuenta"\."cuenta" = \$(\d+)/g;
const JOIN_CATEGORIAS =
  /left join "public"\."catalog_categories_shop" on \("catalog_categories_shop"\."alegra_id" = "catalog_products_shop_cuenta"\."category_alegra_id" and "catalog_categories_shop"\."tenant_id" = \$(\d+)\)/;

/** Parte de la consulta desde el primer WHERE de nivel superior (sin subconsultas previas). */
function desdeWhere(sql: string): string {
  const i = sql.indexOf(" where ");
  return i === -1 ? "" : sql.slice(i);
}

function exigeTenant(c: ConsultaGrabada) {
  expect(c.sql, "lee las tablas viejas del Shop").not.toMatch(/"shop"\."catalog_(products|categories)"/);
  if (!c.sql.includes('"catalog_products_shop_cuenta"')) return false;

  const baseCategorias = /from "public"\."catalog_categories_shop" inner join "public"\."catalog_products_shop_cuenta"/.test(c.sql);
  if (!baseCategorias) expect(c.sql, c.sql).toMatch(/from "public"\."catalog_products_shop_cuenta"/);

  // El tenant de la vista de productos, en el WHERE y con el valor del Shop.
  const enWhere = [...desdeWhere(c.sql).matchAll(TENANT_PRODUCTOS)];
  expect(enWhere.length, `sin tenant en el WHERE: ${c.sql}`).toBeGreaterThan(0);
  for (const m of enWhere) expect(c.params[Number(m[1]) - 1]).toBe(TENANT);

  // La cuenta de precios, en el WHERE y con la del despliegue (toda mención, también en subconsultas).
  const cuentaEnWhere = [...desdeWhere(c.sql).matchAll(CUENTA_PRODUCTOS)];
  expect(cuentaEnWhere.length, `sin cuenta en el WHERE: ${c.sql}`).toBeGreaterThan(0);
  for (const m of c.sql.matchAll(CUENTA_PRODUCTOS)) expect(c.params[Number(m[1]) - 1]).toBe(CUENTA);

  if (c.sql.includes('"catalog_categories_shop"')) {
    if (baseCategorias) {
      const m = desdeWhere(c.sql).match(/"catalog_categories_shop"\."tenant_id" = \$(\d+)/);
      expect(m, c.sql).not.toBeNull();
      expect(c.params[Number(m![1]) - 1]).toBe(TENANT);
      expect(c.sql).toContain('"catalog_products_shop_cuenta"."tenant_id" = "catalog_categories_shop"."tenant_id"');
    } else {
      const m = c.sql.match(JOIN_CATEGORIAS);
      expect(m, `join a categorías sin tenant: ${c.sql}`).not.toBeNull();
      expect(c.params[Number(m![1]) - 1]).toBe(TENANT);
    }
  }
  return true;
}

/** Corre `fn` y exige la guarda en todas las consultas al catálogo (al menos `minimo`). */
async function conGuarda(fn: () => Promise<unknown>, minimo = 1) {
  grabadora.consultas.length = 0;
  await fn();
  const alCatalogo = sinLecturaDelArbol(grabadora.consultas).filter(exigeTenant);
  expect(alCatalogo.length).toBeGreaterThanOrEqual(minimo);
}

describe("toda consulta del catálogo filtra por el tenant del Shop", () => {
  it("getCatalogo y la lectura de texto sin conteo (autocompletar, chat)", async () => {
    await conGuarda(() => getCatalogo(CUENTA, { soloVisibles: false, limit: 5 }));
    await conGuarda(() => getPaginaCatalogo(CUENTA, { soloVisibles: false, filtros: { texto: { q: "lampara" } }, orden: "relevancia", porPagina: 5, sinConteo: true }));
  });

  it("getProductosPorIds y getProducto", async () => {
    await conGuarda(() => getProductosPorIds(CUENTA, ["5", "7"]));
    await conGuarda(() => getProductosPorIds(CUENTA, ["5"], { soloActivos: true }));
    await conGuarda(() => getProducto(CUENTA, "5", { soloVisibles: false }));
  });

  it("getPaginaCatalogo: conteo y filas", async () => {
    await conGuarda(
      () =>
        getPaginaCatalogo(CUENTA, {
          soloVisibles: false,
          filtros: { texto: { q: "x" }, categorias: ["A"], marcas: ["M"], precioMin: 1, precioMax: 9, soloStock: true },
          orden: "precio-desc",
        }),
      2,
    );
  });

  it("getFacetas sin árbol propio (categorías de Alegra) y con árbol", async () => {
    await conGuarda(() => getFacetas(CUENTA, { marcas: ["M"] }, false), 3);
    arbol = [["c1", null, "ILUMINACION", 1]];
    await conGuarda(() => getFacetas(CUENTA, { categorias: ["ILUMINACION"] }, false), 3);
  });

  it("getCategorias sin árbol propio y con árbol", async () => {
    await conGuarda(() => getCategorias(CUENTA, false), 1);
    arbol = [["c1", null, "ILUMINACION", 1]];
    await conGuarda(() => getCategorias(CUENTA, false), 1);
  });

  it("cotizar (leerEspejo)", async () => {
    await conGuarda(() => cotizar([{ id: "5", qty: 1 }]));
  });

  it("disponiblesEnTx (transacción del pedido)", async () => {
    await conGuarda(() => disponiblesEnTx(grabadora.db as never, ["5", "7"]));
  });

  it("idListaGeneral (lista de precios general)", async () => {
    await conGuarda(() => idListaGeneral());
  });

  it("el resto de las lecturas del catálogo (skus, variantes, marcas, conteo, categorías)", async () => {
    await conGuarda(() => getProductosPorSkus(CUENTA, ["SKU-1"], { soloVisibles: true }));
    await conGuarda(() => getVariantesDeGrupo(CUENTA, "g1", { soloVisibles: true }));
    await conGuarda(() => representantesDePadres(CUENTA, ["5"]));
    await conGuarda(() => getIdAlternativoDeVariante(CUENTA, "5", { soloVisibles: true }));
    await conGuarda(() => getValoresMarca(CUENTA, true));
    await conGuarda(() => getMarcasDelCatalogo(CUENTA, true));
    await conGuarda(() => contarCatalogo(CUENTA, { soloVisibles: true, filtros: { texto: { q: "x" } } }));
  });

  it("candidatos por categoría (productos relacionados y similares)", async () => {
    // Las lecturas de la tabla de categorías devuelven otra categoría ("c9"): si no, cortan antes
    // de leer productos.
    grabadora = dbGrabadora((c) => (c.sql.includes('from "public"."shop_categories"') ? [["c9"]] : []));
    await conGuarda(() => getCategoriaExacta(CUENTA, { categoriaId: "c1", limit: 5, soloVisibles: true }));
    await conGuarda(() => getCandidatosCategoria(CUENTA, { categoriaId: "c1", soloVisibles: true }));
    await conGuarda(() => getCandidatosHermanas(CUENTA, { categoriaId: "c1", soloVisibles: true }));
  });

  it("stock y aviso de reingreso (lecturas de la transacción y del cron)", async () => {
    await conGuarda(() => noVisiblesEnTx(grabadora.db as never, ["5"]));
    await conGuarda(() => leerDisponibilidadBruta(["5"], ["central"], "central"));
    await conGuarda(() => elegibleParaAviso("5", { sucursales: [], modalidades: [] }));
    await conGuarda(() => productosAvisables(["5"]));
  });

  it("precios de la lista privada: la vista de privados filtra por tenant y cuenta", async () => {
    grabadora.consultas.length = 0;
    await preciosPrivados("lista-1", ["5"]);
    const [c] = grabadora.consultas.filter((q) => q.sql.includes('"catalog_products_shop_privados_cuenta"'));
    expect(c, "no leyó la vista de privados por cuenta").toBeDefined();
    const t = c.sql.match(/"catalog_products_shop_privados_cuenta"\."tenant_id" = \$(\d+)/);
    const k = c.sql.match(/"catalog_products_shop_privados_cuenta"\."cuenta" = \$(\d+)/);
    expect(t && k, c.sql).toBeTruthy();
    expect(c.params[Number(t![1]) - 1]).toBe(TENANT);
    expect(c.params[Number(k![1]) - 1]).toBe(CUENTA);
    // El IVA del overlay de precios de cuenta sale de la vista pública, también por cuenta.
    await conGuarda(() => preciosCuentaPorIds("lista-1", ["5"]));
  });

  it("límite de unidades de campaña (SQL crudo en la transacción del pedido)", async () => {
    grabadora.consultas.length = 0;
    await validarUnidadesEnTx(grabadora.db as never, [{ id: "5", qty: 1, campaniaReglaId: "r1" }]);
    const c = grabadora.consultas.find((q) => q.sql.includes("catalog_products_shop_cuenta"));
    expect(c, "no releyó el límite de la vista por cuenta").toBeDefined();
    const t = c!.sql.match(/tenant_id = \$(\d+)/);
    const k = c!.sql.match(/cuenta = \$(\d+)/);
    expect(t && k, c!.sql).toBeTruthy();
    expect(c!.params[Number(t![1]) - 1]).toBe(TENANT);
    expect(c!.params[Number(k![1]) - 1]).toBe(CUENTA);
  });
});
