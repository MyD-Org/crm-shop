-- Módulo Mostrador (consulta de productos desde el celular en el local), primera entrega.
--
-- Orden: aplicar ANTES de desplegar el código que la usa (`db:migrate` NO corre en el deploy): a
-- mano en staging y en producción.
--
-- - `mostrador_config`: por sucursal, la cuenta de Alegra secundaria que se consulta, qué lista
--   cumple cada papel (`listas.lista` obligatoria) y si el módulo está activo.
-- - Espejo por ítem de las cuentas secundarias (`catalog_alegra_precios_cuenta`, 0111): IVA, unidad
--   y código de barras normalizado. Las llenan la sync y el webhook; arrancan en NULL y se completan
--   con la próxima sync de la cuenta.
-- - SIN GRANT a `shop_app`: el Shop no las usa. El REVOKE es cinturón por si algún DEFAULT
--   PRIVILEGES del esquema public le diera algo al crear la tabla.
--
-- Compatible con el código anterior (sólo agrega).
-- Rollback (después de sacar el código): DROP TABLE "mostrador_config";
--   ALTER TABLE "catalog_alegra_precios_cuenta" DROP COLUMN "iva_porcentaje", DROP COLUMN "unidad",
--   DROP COLUMN "codigo_barras";
CREATE TABLE IF NOT EXISTS "mostrador_config" (
	"tenant_id" text NOT NULL,
	"sucursal" text NOT NULL,
	"cuenta_id" uuid NOT NULL,
	"activo" boolean DEFAULT false NOT NULL,
	"listas" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_por" text,
	CONSTRAINT "mostrador_config_pk" PRIMARY KEY("tenant_id","sucursal"),
	CONSTRAINT "mostrador_config_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id"),
	CONSTRAINT "mostrador_config_sucursal_fk" FOREIGN KEY ("tenant_id","sucursal") REFERENCES "public"."sucursales"("tenant_id","slug") ON DELETE cascade,
	CONSTRAINT "mostrador_config_cuenta_fk" FOREIGN KEY ("tenant_id","cuenta_id") REFERENCES "public"."alegra_cuentas"("tenant_id","id") ON DELETE cascade,
	CONSTRAINT "mostrador_config_lista_chk" CHECK (coalesce(jsonb_typeof("listas" -> 'lista' -> 'id') = 'string', false))
);
--> statement-breakpoint
ALTER TABLE "catalog_alegra_precios_cuenta" ADD COLUMN IF NOT EXISTS "iva_porcentaje" numeric(5, 2);
--> statement-breakpoint
ALTER TABLE "catalog_alegra_precios_cuenta" ADD COLUMN IF NOT EXISTS "unidad" text;
--> statement-breakpoint
ALTER TABLE "catalog_alegra_precios_cuenta" ADD COLUMN IF NOT EXISTS "codigo_barras" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "catalog_alegra_precios_cuenta_barras_idx" ON "catalog_alegra_precios_cuenta" USING btree ("tenant_id","cuenta_id","codigo_barras") WHERE "codigo_barras" is not null;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    REVOKE ALL ON "public"."mostrador_config" FROM shop_app;
  END IF;
END $$;
