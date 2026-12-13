-- Pedidos abandonados (change `pedidos-abandonados`, rebanada R1): base aditiva para que un pedido con
-- pago en línea (Mercado Pago, Payway) deje de reservar stock cuando el comprador no lo paga.
--
--   orders.pago_iniciado_en        cuándo se inició el último cobro en línea (abrir un intento de
--                                  Brick/Payway o crear la preferencia de Checkout Pro). null = nunca;
--                                  la gracia de pago se cuenta desde `created_at`. La regla de reserva
--                                  que la lee entra recién con la 0053 (R2).
--   orders.cancelacion_automatica  el pedido lo canceló el sistema (pago en línea sin completar en
--                                  24 h, R3). El CRM filtra los «cancelados por el sistema» con esto.
--   orders_pago_revision_check     admite `sin_stock`: se aprobó el pago de un pedido que ya no
--                                  reservaba y el stock no alcanza. Lo limpia el CRM al confirmar.
--
-- ADITIVA y segura con datos: columna nullable y DEFAULT constante (metadata-only en PG >= 11), sin
-- backfill. El CHECK nuevo es más amplio que el anterior: valida sobre las filas existentes. Sin GRANT
-- nuevo: los roles del Shop y del CRM tienen permisos por tabla. El código anterior sigue funcionando
-- (no nombra las columnas ni escribe el valor nuevo).
--
-- Correr en staging y en prod ANTES de desplegar el código (db:migrate no corre en el deploy).
--
-- Reversa (a mano, en una migración nueva, append-only; nunca editar ésta), después de sacar el código
-- de ambas apps:
--   UPDATE "shop"."orders" SET "pago_revision" = NULL WHERE "pago_revision" = 'sin_stock';
--   ALTER TABLE "shop"."orders" DROP CONSTRAINT "orders_pago_revision_check";
--   ALTER TABLE "shop"."orders" ADD CONSTRAINT "orders_pago_revision_check" CHECK ("shop"."orders"."pago_revision" is null or "shop"."orders"."pago_revision" in ('cobro_duplicado','pagado_cancelado','cuotas_distintas','monto_distinto','forma_distinta'));
--   ALTER TABLE "shop"."orders" DROP COLUMN "cancelacion_automatica";
--   ALTER TABLE "shop"."orders" DROP COLUMN "pago_iniciado_en";
ALTER TABLE "shop"."orders" ADD COLUMN "pago_iniciado_en" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "cancelacion_automatica" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shop"."orders" DROP CONSTRAINT "orders_pago_revision_check";--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD CONSTRAINT "orders_pago_revision_check" CHECK ("shop"."orders"."pago_revision" is null or "shop"."orders"."pago_revision" in ('cobro_duplicado','pagado_cancelado','cuotas_distintas','monto_distinto','forma_distinta','sin_stock'));
