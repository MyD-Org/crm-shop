/**
 * De dónde lee el Shop su catálogo: las vistas del CRM
 * (`public.catalog_products_shop_cuenta` y `public.catalog_categories_shop`, ver
 * `src/db/crm.ts`). Son de TODOS los tenants (y, la de productos, de todas las
 * cuentas de precios) del CRM, así que:
 *
 * - toda consulta con base en `crmCatalogo` lleva `enTenantCatalogo(cuenta)` en el
 *   WHERE: sin él se leerían los productos de otra empresa o los precios de otra tienda;
 * - el join a las categorías de Alegra lleva el tenant EN el ON
 *   (`joinCategoriasAlegra()`): es un left join, y un `alegra_id` de categoría
 *   puede repetirse entre tenants.
 *
 * `catalogo-tenant.test.ts` recorre cada función pública del catálogo y exige
 * las dos cosas. Funciones y no constantes: el tenant se lee del entorno en
 * cada consulta.
 *
 * SOLO servidor.
 */
import { and, eq, type SQL } from "drizzle-orm";
import { crmCatalogo, crmCategoriasAlegra } from "@/db/crm";
import { shopTenantId } from "./tenant";

/**
 * WHERE obligatorio de toda consulta con base en la vista de productos: el tenant Y la cuenta de
 * precios (change `precios-desde-listas-alegra`). La vista trae una fila por (tenant, cuenta,
 * producto); sin la cuenta un producto sale repetido y con el precio de otra tienda.
 *
 * La cuenta es un PARÁMETRO a propósito (D3): quien está en un `use cache` la recibe como argumento
 * (entra en la clave) y quien no, la resuelve con `shopCuentaPrecios()` afuera. Un call site sin
 * cuenta no compila.
 */
export const enTenantCatalogo = (cuenta: string) =>
  and(eq(crmCatalogo.tenantId, shopTenantId()), eq(crmCatalogo.cuenta, cuentaValida(cuenta)));

/** Defensa en profundidad: una cuenta vacía o con otra forma no llega al SQL (0 filas no avisa). */
function cuentaValida(cuenta: string): string {
  if (typeof cuenta !== "string" || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(cuenta)) {
    throw new Error("Cuenta de precios inválida para leer el catálogo.");
  }
  return cuenta;
}

/** Left join producto → categoría de Alegra, con el tenant en el join. */
export const joinCategoriasAlegra = () =>
  and(
    eq(crmCategoriasAlegra.alegraId, crmCatalogo.categoryAlegraId),
    eq(crmCategoriasAlegra.tenantId, shopTenantId()),
  );

/**
 * Con el flag `variantes-selector` (`agrupar`), el listado muestra una sola card por modelo: el
 * representante del grupo (`es_representante`; true también en los productos sueltos). Se suma
 * con AND junto a `activoSql` SOLO en listado, conteo, facetas y destacados. NO va en la ficha, el
 * carrito, los favoritos ni la cotización: la variante pedida tiene que salir aunque no sea la
 * representante. Apagado devuelve `undefined` (drizzle lo ignora dentro de `and()`): el SQL es el de
 * antes. Obligatorio a propósito: un call site que lo olvide no compila.
 */
export const enListado = (agrupar: boolean): SQL | undefined =>
  agrupar ? eq(crmCatalogo.esRepresentante, true) : undefined;
