-- Pedidos del Mostrador compartidos entre vendedores: se guardan desde el primer producto, y otro
-- vendedor puede seguir uno que quedó empezado.
--
-- Orden: aplicar ANTES de desplegar el código que la usa (`db:migrate` NO corre en el deploy): a
-- mano en staging y en producción.
--
-- - Estados nuevos: 'abierto' (se está armando, la caja no lo ve) y 'descartado' (no llegó a la caja).
-- - `toma`: la genera el dispositivo que está armando el pedido; sólo ése puede guardarlo. Al seguirlo
--   en otro dispositivo cambia, y el anterior deja de poder pisarlo. NULL = nadie lo está armando.
-- - `tomado_por`: el usuario de esa toma.
-- - `enviado_at`: cuándo llegó a la caja. En los que ya existen, cuándo se crearon.
--
-- Compatible con el código anterior (agrega columnas opcionales y amplía el CHECK).
-- Rollback (después de sacar el código): borrar los 'abierto' y 'descartado', volver al CHECK de la
-- 0124 y DROP COLUMN "toma", "tomado_por", "enviado_at".
ALTER TABLE "mostrador_pedidos" ADD COLUMN IF NOT EXISTS "toma" uuid;
--> statement-breakpoint
ALTER TABLE "mostrador_pedidos" ADD COLUMN IF NOT EXISTS "tomado_por" uuid;
--> statement-breakpoint
ALTER TABLE "mostrador_pedidos" ADD COLUMN IF NOT EXISTS "enviado_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "mostrador_pedidos" SET "enviado_at" = "created_at" WHERE "enviado_at" IS NULL AND "estado" IN ('en_caja', 'cobrado', 'anulado');
--> statement-breakpoint
ALTER TABLE "mostrador_pedidos" DROP CONSTRAINT IF EXISTS "mostrador_pedidos_tomado_por_fk";
--> statement-breakpoint
ALTER TABLE "mostrador_pedidos" ADD CONSTRAINT "mostrador_pedidos_tomado_por_fk" FOREIGN KEY ("tomado_por") REFERENCES "public"."admin_users"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "mostrador_pedidos" DROP CONSTRAINT IF EXISTS "mostrador_pedidos_estado_chk";
--> statement-breakpoint
ALTER TABLE "mostrador_pedidos" ADD CONSTRAINT "mostrador_pedidos_estado_chk" CHECK ("estado" IN ('abierto', 'en_caja', 'cobrado', 'anulado', 'descartado'));
