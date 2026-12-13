-- Forma de precio "crédito en 1 pago" (change `credito-un-pago`, rebanada A): Mercado Pago puede tener
-- una lista de precios para la tarjeta de crédito en 1 pago distinta de la de crédito en cuotas.
--
-- Qué cambia: el CHECK `lista_precio_condiciones_forma_chk` admite `credito_1pago` además de
-- credito | debito | cuenta_mp. `credito` pasa a leerse como "crédito en cuotas" (y sigue siendo la base
-- del medio); sin fila `credito_1pago`, el 1 pago usa la lista de `credito` (como antes).
-- Que `credito_1pago` sólo exista en mercadopago y con crédito habilitado se valida en la aplicación
-- (igual que en la 0076: el CHECK no se acopla a slugs).
--
-- Drift que vive SOLO en SQL (no está en src/db/schema.ts): el CHECK `lista_precio_condiciones_forma_chk`.
--
-- El SELECT de `shop_app` sobre la tabla ya es de tabla entera (0065): sin GRANT nuevo.
--
-- Aditiva: el Shop viejo ignora una forma desconocida. Igual: aplicar en staging y prod ANTES de abrir
-- el PR. Sin filas `credito_1pago`, nada cambia.
--
-- Reversa (en una migración nueva, SOLO después de sacar del Shop la lectura; nunca editar ésta):
--   DELETE FROM "lista_precio_condiciones" WHERE "forma" = 'credito_1pago';
--   ALTER TABLE "lista_precio_condiciones" DROP CONSTRAINT "lista_precio_condiciones_forma_chk";
--   ALTER TABLE "lista_precio_condiciones" ADD CONSTRAINT "lista_precio_condiciones_forma_chk" CHECK ("forma" IS NULL OR ("cuotas" IS NULL AND "forma" IN ('credito','debito','cuenta_mp')));

ALTER TABLE "lista_precio_condiciones" DROP CONSTRAINT "lista_precio_condiciones_forma_chk";
--> statement-breakpoint
ALTER TABLE "lista_precio_condiciones" ADD CONSTRAINT "lista_precio_condiciones_forma_chk" CHECK ("forma" IS NULL OR ("cuotas" IS NULL AND "forma" IN ('credito','credito_1pago','debito','cuenta_mp')));
