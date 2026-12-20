-- Campañas por tienda: una campaña puede regir en todas las tiendas del tenant (como hasta ahora) o
-- sólo en una. `tienda` es el slug de la cuenta de Alegra de la tienda, con el mismo criterio que las
-- vistas por cuenta (0112 / 0115): 'principal' para la cuenta principal del tenant, el slug de la
-- secundaria para las demás ('mdp'). NULL = todas las tiendas (las campañas que ya existen quedan así).
--
-- El cálculo (`calcular_campanias_online` / `aplicar_campanias_online`) NO cambia: los productos
-- siguen llevando la entrada de la campaña en `campanias_online`. La tienda decide si la campaña está
-- ACTIVA para ella: el Shop lee `campanias_shop` filtrando `tienda IS NULL OR tienda = <su cuenta>`.
--
-- campanias_shop: el SELECT de 0108 + `tienda` AL FINAL (CREATE OR REPLACE VIEW sólo admite agregar
-- columnas al final). El GRANT sigue vigente; igual se repite por si la vista se recreó.
--
-- Drift que vive SOLO en SQL: el CHECK de formato de `tienda` y la vista.
--
-- Aditiva: el Shop viejo no lee la columna y sigue viendo todas las campañas en todas las tiendas.
-- Aplicar en staging y prod ANTES de abrir el PR.
--
-- Reversa (en una migración nueva, SOLO después de sacar del Shop la lectura; nunca editar ésta):
--   DROP VIEW "public"."campanias_shop"; CREATE VIEW con el SELECT de 0108 y su GRANT;
--   ALTER TABLE "campanias" DROP COLUMN "tienda";
ALTER TABLE "campanias" ADD COLUMN "tienda" text;
--> statement-breakpoint
ALTER TABLE "campanias" ADD CONSTRAINT "campanias_tienda_chk" CHECK ("tienda" IS NULL OR "tienda" ~ '^[a-z0-9][a-z0-9-]{0,39}$');
--> statement-breakpoint
CREATE OR REPLACE VIEW "public"."campanias_shop" AS
SELECT tenant_id, id, nombre, etiqueta, inicio, fin, hasta_agotar_stock, tienda
FROM "public"."campanias"
WHERE fin > now() - interval '24 hours';
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    GRANT SELECT ON "public"."campanias_shop" TO shop_app;
  END IF;
END $$;
