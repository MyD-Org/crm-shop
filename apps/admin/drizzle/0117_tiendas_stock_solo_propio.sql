-- Interruptor de stock propio por tienda (change `tiendas-separadas`, S1). Con
-- `stock_solo_propio` encendido, el Shop de esa cuenta de Alegra sólo usa las sucursales de SU
-- cuenta (vista 0115 `sucursales_cuenta_shop`): las demás quedan inactivas para esa tienda (sin
-- stock, retiro, respaldo ni cobro por otra cuenta). Default false = comportamiento previo.
--
-- La fila de la tienda es `precios_fuente_cuenta` (PK tenant + cuenta). Sin fila equivale a
-- `modo = 'calculo'` y `stock_solo_propio = false`: encender en la principal hace upsert de su fila
-- en `calculo` (no cambia precios). Columnas de auditoría como las de `modo`.
--
-- `precios_fuente_cuenta` sigue cerrada para `shop_app` (0111, test 42501). La vista nueva
-- `tiendas_shop` expone SÓLO el par cuenta -> booleano, con el mismo criterio de slug que 0112/0115:
-- 'principal' para la cuenta principal del tenant (aunque no tenga fila: false), el slug de cada
-- secundaria activa. Vista con los permisos de su dueño (sin security_invoker), como las demás
-- vistas del Shop. La vista es drift que vive SOLO en SQL (como 0095/0108/0112/0115); las columnas
-- nuevas sí están en src/db/schema.ts.
--
-- Se aplica antes que el Shop que la lee: el Shop la lee de forma tolerante (sin la vista o sin
-- permiso, sin recorte: como hoy).
--
-- Reversa (en una migración nueva; nunca editar ésta):
--   DROP VIEW "public"."tiendas_shop";
--   ALTER TABLE "public"."precios_fuente_cuenta" DROP COLUMN "stock_solo_propio",
--     DROP COLUMN "stock_solo_propio_cambiado_at", DROP COLUMN "stock_solo_propio_cambiado_por";
ALTER TABLE "public"."precios_fuente_cuenta"
  ADD COLUMN "stock_solo_propio" boolean NOT NULL DEFAULT false,
  ADD COLUMN "stock_solo_propio_cambiado_at" timestamp with time zone,
  ADD COLUMN "stock_solo_propio_cambiado_por" text;
--> statement-breakpoint
CREATE VIEW "public"."tiendas_shop" AS
SELECT a.tenant_id,
       CASE WHEN a.principal THEN 'principal' ELSE a.slug END AS cuenta,
       COALESCE(p.stock_solo_propio, false) AS stock_solo_propio
FROM "public"."alegra_cuentas" a
LEFT JOIN "public"."precios_fuente_cuenta" p ON p.tenant_id = a.tenant_id AND p.cuenta_id = a.id
WHERE a.principal OR (a.activa AND a.slug <> 'principal');
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    GRANT USAGE ON SCHEMA public TO shop_app;
    GRANT SELECT ON "public"."tiendas_shop" TO shop_app;
  END IF;
END $$;
