-- Códigos de barras asociados desde el Mostrador: de qué producto es un código que no estaba cargado
-- o que estaba en el producto equivocado.
--
-- Orden: aplicar ANTES de desplegar el código que la usa (`db:migrate` NO corre en el deploy): a
-- mano en staging y en producción.
--
-- - La fila vigente de un código (`reemplazado_at IS NULL`, una sola) manda sobre lo que diga Alegra.
--   `item_id` NULL: el código no es de ningún producto.
-- - `item_id` es el id del ítem EN la cuenta (no `catalog_products.alegra_id`, que puede cambiar).
-- - Nunca se borra: corregir agrega otra fila, y las anteriores dicen quién y cuándo.
-- - `quitar_de` y `alegra_*`: lo que hay que cambiar en Alegra y cómo salió.
-- - SIN GRANT a `shop_app` (y REVOKE por si algún DEFAULT PRIVILEGES le diera algo).
--
-- Compatible con el código anterior (sólo agrega).
-- Rollback (después de sacar el código): DROP TABLE "mostrador_codigos";
CREATE TABLE IF NOT EXISTS "mostrador_codigos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"cuenta_id" uuid NOT NULL,
	"codigo" text NOT NULL,
	"item_id" text,
	"quitar_de" text[] DEFAULT '{}'::text[] NOT NULL,
	"alegra_estado" text DEFAULT 'pendiente' NOT NULL,
	"alegra_motivo" text,
	"alegra_intento_at" timestamp with time zone,
	"creado_por" uuid,
	"creado_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reemplazado_at" timestamp with time zone,
	CONSTRAINT "mostrador_codigos_cuenta_fk" FOREIGN KEY ("tenant_id","cuenta_id") REFERENCES "public"."alegra_cuentas"("tenant_id","id") ON DELETE cascade,
	CONSTRAINT "mostrador_codigos_creado_por_fk" FOREIGN KEY ("creado_por") REFERENCES "public"."admin_users"("id") ON DELETE set null,
	CONSTRAINT "mostrador_codigos_estado_chk" CHECK ("alegra_estado" IN ('pendiente', 'ok', 'omitido', 'error'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "mostrador_codigos_vigente_uniq" ON "mostrador_codigos" USING btree ("tenant_id","cuenta_id","codigo") WHERE "reemplazado_at" is null;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mostrador_codigos_item_idx" ON "mostrador_codigos" USING btree ("tenant_id","cuenta_id","item_id");
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    REVOKE ALL ON "public"."mostrador_codigos" FROM shop_app;
  END IF;
END $$;
