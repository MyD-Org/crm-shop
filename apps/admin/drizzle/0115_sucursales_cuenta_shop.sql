-- Cuenta de Alegra de cada sucursal, legible por el Shop (change `orden-stock-propio`). El Shop
-- ordena el catálogo poniendo primero lo que tiene stock en las sucursales de SU cuenta
-- (`SHOP_CUENTA_ALEGRA`), y para eso necesita saber qué sucursal es de qué cuenta.
--
-- `sucursales.cuenta_alegra_id` y `alegra_cuentas` siguen cerradas para `shop_app` (0042: la tabla
-- guarda credenciales). La vista expone SÓLO el par sucursal -> slug de cuenta, con el mismo
-- criterio de slug que `catalog_products_shop_cuenta` (0112): 'principal' para la cuenta principal
-- del tenant, el slug de la secundaria si está activa. Sucursal sin cuenta asignada o con una
-- secundaria inactiva: sin fila (el Shop no la cuenta como propia de ninguna cuenta).
--
-- Vista con los permisos de su dueño (sin security_invoker), como las demás vistas del Shop: el
-- SELECT a la vista no abre las tablas de abajo.
--
-- Sin datos ni columnas nuevas: no hay cambio en src/db/schema.ts (las vistas del Shop son drift
-- que vive SOLO en SQL, como 0095/0108/0112). Se puede aplicar antes o después del Shop que la lee:
-- el Shop la lee de forma tolerante (sin la vista, el orden queda como antes).
--
-- Reversa (en una migración nueva; nunca editar ésta): DROP VIEW "public"."sucursales_cuenta_shop";
CREATE VIEW "public"."sucursales_cuenta_shop" AS
SELECT s.tenant_id,
       s.slug,
       CASE WHEN a.principal THEN 'principal' ELSE a.slug END AS cuenta
FROM "public"."sucursales" s
JOIN "public"."alegra_cuentas" a ON a.tenant_id = s.tenant_id AND a.id = s.cuenta_alegra_id
WHERE a.principal OR (a.activa AND a.slug <> 'principal');
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    GRANT USAGE ON SCHEMA public TO shop_app;
    GRANT SELECT ON "public"."sucursales_cuenta_shop" TO shop_app;
  END IF;
END $$;
