-- Pedidos del Mostrador: el vendedor arma el pedido en el local y la caja lo ve con sus códigos.
--
-- Orden: aplicar ANTES de desplegar el código que la usa (`db:migrate` NO corre en el deploy): a
-- mano en staging y en producción.
--
-- - `renglones` es una foto (producto, códigos, cantidad y los precios de cada lista al enviarlo):
--   un cambio de precio posterior no modifica un pedido que ya está en la caja.
-- - `medio` es el papel de la lista con la que se cobra (`mostrador_config.listas`).
-- - `version` evita que la caja cobre un pedido que el vendedor acaba de modificar.
-- - No tiene relación con los pedidos de la tienda ni con los comprobantes de Alegra.
-- - SIN GRANT a `shop_app` (y REVOKE por si algún DEFAULT PRIVILEGES le diera algo).
--
-- Compatible con el código anterior (sólo agrega).
-- Rollback (después de sacar el código): DROP TABLE "mostrador_pedidos";
CREATE TABLE IF NOT EXISTS "mostrador_pedidos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"sucursal" text NOT NULL,
	"numero" integer NOT NULL,
	"nombre" text,
	"estado" text DEFAULT 'en_caja' NOT NULL,
	"medio" text DEFAULT 'lista' NOT NULL,
	"renglones" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"creado_por" uuid,
	"cerrado_por" uuid,
	"cerrado_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mostrador_pedidos_sucursal_fk" FOREIGN KEY ("tenant_id","sucursal") REFERENCES "public"."sucursales"("tenant_id","slug") ON DELETE cascade,
	CONSTRAINT "mostrador_pedidos_creado_por_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."admin_users"("id") ON DELETE set null,
	CONSTRAINT "mostrador_pedidos_cerrado_por_fk" FOREIGN KEY ("cerrado_por") REFERENCES "public"."admin_users"("id") ON DELETE set null,
	CONSTRAINT "mostrador_pedidos_estado_chk" CHECK ("estado" IN ('en_caja', 'cobrado', 'anulado')),
	CONSTRAINT "mostrador_pedidos_medio_chk" CHECK ("medio" IN ('lista', 'transferencia_debito', 'efectivo', 'mayorista')),
	CONSTRAINT "mostrador_pedidos_renglones_chk" CHECK (CASE WHEN jsonb_typeof("renglones") = 'array' THEN jsonb_array_length("renglones") > 0 ELSE false END)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "mostrador_pedidos_numero_uniq" ON "mostrador_pedidos" USING btree ("tenant_id","sucursal","numero");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mostrador_pedidos_estado_idx" ON "mostrador_pedidos" USING btree ("tenant_id","sucursal","estado","updated_at");
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    REVOKE ALL ON "public"."mostrador_pedidos" FROM shop_app;
  END IF;
END $$;
