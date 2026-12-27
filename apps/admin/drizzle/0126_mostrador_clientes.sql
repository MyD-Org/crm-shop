-- Cliente del pedido del Mostrador: los que se crean ahí y cuál lleva cada pedido.
--
-- Orden: aplicar ANTES de desplegar el código que la usa (`db:migrate` NO corre en el deploy): a
-- mano en staging y en producción.
--
-- - `mostrador_clientes`: sólo los creados desde el Mostrador. Los que ya están en Alegra se leen del
--   espejo `alegra_contacts`. `alegra_*`: cómo salió crearlo en la cuenta de la sucursal.
-- - `mostrador_pedidos.cliente`: foto (id, nombre, documento, IVA y teléfono); NULL = sin cliente.
-- - SIN GRANT a `shop_app` (y REVOKE por si algún DEFAULT PRIVILEGES le diera algo).
--
-- Compatible con el código anterior (sólo agrega).
-- Rollback (después de sacar el código): DROP TABLE "mostrador_clientes"; ALTER TABLE "mostrador_pedidos" DROP COLUMN "cliente";
CREATE TABLE IF NOT EXISTS "mostrador_clientes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"cuenta_id" uuid NOT NULL,
	"nombre" text NOT NULL,
	"documento" text,
	"iva" text NOT NULL,
	"telefono" text,
	"alegra_estado" text DEFAULT 'pendiente' NOT NULL,
	"alegra_id" text,
	"alegra_intento_at" timestamp with time zone,
	"creado_por" uuid,
	"creado_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mostrador_clientes_cuenta_fk" FOREIGN KEY ("tenant_id","cuenta_id") REFERENCES "public"."alegra_cuentas"("tenant_id","id") ON DELETE cascade,
	CONSTRAINT "mostrador_clientes_creado_por_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."admin_users"("id") ON DELETE set null,
	CONSTRAINT "mostrador_clientes_estado_chk" CHECK ("alegra_estado" IN ('pendiente', 'ok', 'omitido', 'error'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mostrador_clientes_estado_idx" ON "mostrador_clientes" USING btree ("tenant_id","cuenta_id","alegra_estado");
--> statement-breakpoint
ALTER TABLE "mostrador_pedidos" ADD COLUMN IF NOT EXISTS "cliente" jsonb;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    REVOKE ALL ON "public"."mostrador_clientes" FROM shop_app;
  END IF;
END $$;
