-- Tienda donde se pidió cada aviso de reingreso (`shop.avisos_reingreso.sitio_origen`).
--
-- El barrido corre en todas las tiendas del tenant (el ping del CRM llega a cada una) y el mail lleva la
-- marca y los enlaces de la que lo manda. Sin este dato, la primera que corría se llevaba también los
-- avisos pedidos en la otra. Formato = `orders.sitio_origen` (0044).
--
-- ADITIVA: una columna nullable, sin default y sin backfill. NULL = aviso anterior: lo manda la tienda de
-- la cuenta `principal`. Si se sabe que un pendiente se pidió en otra tienda, cargarle su sitio a mano.
--
-- Correr en staging y en prod ANTES de desplegar el código (db:migrate no corre en el deploy).
--
-- Reversa (a mano, en una migración nueva, append-only; nunca editar ésta), después de sacar el código:
--   ALTER TABLE "shop"."avisos_reingreso" DROP CONSTRAINT "avisos_sitio_origen";
--   ALTER TABLE "shop"."avisos_reingreso" DROP COLUMN "sitio_origen";
ALTER TABLE "shop"."avisos_reingreso" ADD COLUMN "sitio_origen" text;--> statement-breakpoint
ALTER TABLE "shop"."avisos_reingreso" ADD CONSTRAINT "avisos_sitio_origen" CHECK ("shop"."avisos_reingreso"."sitio_origen" is null or "shop"."avisos_reingreso"."sitio_origen" ~ '^https?://[^/[:space:]]+$');
