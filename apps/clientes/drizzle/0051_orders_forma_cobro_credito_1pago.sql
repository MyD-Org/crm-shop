-- Forma de cobro "crédito en 1 pago" (change `credito-un-pago`, rebanada B): `shop.orders.forma_cobro`
-- admite `credito_1pago` además de credito, debito y cuenta_mp. Es la forma de PRECIO con la que se
-- congela un pedido de Mercado Pago cuando el medio tiene una lista propia para el crédito en 1 pago
-- (fila `credito_1pago` de `public.lista_precio_condiciones`, migración 0118 del CRM). `credito` pasa
-- a significar crédito en cuotas.
--
--   - Solo cambia el CHECK: misma columna, sin GRANT nuevo (el CRM ya lee `forma_cobro`).
--
-- ADITIVA: el código anterior sigue funcionando (nunca escribe el valor nuevo). Correr en staging y en
-- prod ANTES de desplegar el código.
--
-- Reversa (a mano, en una migración nueva, después de sacar el código):
--   UPDATE "shop"."orders" SET "forma_cobro" = 'credito' WHERE "forma_cobro" = 'credito_1pago';
--   ALTER TABLE "shop"."orders" DROP CONSTRAINT "orders_forma_cobro_check";
--   ALTER TABLE "shop"."orders" ADD CONSTRAINT "orders_forma_cobro_check" CHECK ("shop"."orders"."forma_cobro" is null or "shop"."orders"."forma_cobro" in ('credito','debito','cuenta_mp'));
ALTER TABLE "shop"."orders" DROP CONSTRAINT "orders_forma_cobro_check";--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD CONSTRAINT "orders_forma_cobro_check" CHECK ("shop"."orders"."forma_cobro" is null or "shop"."orders"."forma_cobro" in ('credito','credito_1pago','debito','cuenta_mp'));
