-- Envíos con transportistas (change `envios-multiproveedor`; spec en
-- apps/clientes/docs/superpowers/specs/2026-12-21-envios-multiproveedor-design.md).
--
-- Orden: ESTA migración va PRIMERO (antes de la 0054 del Shop y de desplegar código que la lea).
-- `db:migrate` NO corre en el deploy: aplicarla a mano en staging y en producción.
--
-- - `metodos_envio` admite `tipo = 'transportista'`: un método por transportista y sucursal de origen
--   (cada sucursal tiene su cuenta en el transportista y su cuenta de Alegra). Sin provincia: es nacional.
-- - `sucursales.cp`: código postal de origen del despacho.
-- - `categoria_datos_envio`: peso y medidas típicos por categoría de la tienda, para los productos sin
--   dato propio en `catalog_datos_envio`.
-- - `shop_app` pasa a LEER (sólo SELECT, por columna) peso y medidas.
--
-- Compatible con el código anterior: el Shop descarta los tipos que no conoce.
--
-- Reversa (en una migración nueva, después de sacar el código que las usa y los métodos 'transportista'):
--   DROP TABLE "categoria_datos_envio"; ALTER TABLE "sucursales" DROP COLUMN "cp";
--   ALTER TABLE "metodos_envio" DROP COLUMN "proveedor"; y restaurar NOT NULL y el CHECK de `tipo`.
CREATE TABLE "categoria_datos_envio" (
	"tenant_id" text NOT NULL,
	"categoria_id" uuid NOT NULL,
	"peso_kg" numeric(10, 3) NOT NULL,
	"alto_cm" numeric(8, 2) NOT NULL,
	"ancho_cm" numeric(8, 2) NOT NULL,
	"largo_cm" numeric(8, 2) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categoria_datos_envio_pk" PRIMARY KEY("tenant_id","categoria_id")
);
--> statement-breakpoint
ALTER TABLE "metodos_envio" ALTER COLUMN "provincia_clave" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "metodos_envio" ADD COLUMN "proveedor" text;
--> statement-breakpoint
ALTER TABLE "sucursales" ADD COLUMN "cp" text;
--> statement-breakpoint
ALTER TABLE "categoria_datos_envio" ADD CONSTRAINT "categoria_datos_envio_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "categoria_datos_envio" ADD CONSTRAINT "categoria_datos_envio_categoria_id_shop_categories_id_fk" FOREIGN KEY ("categoria_id") REFERENCES "public"."shop_categories"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "metodos_envio_proveedor_origen_uniq" ON "metodos_envio" USING btree ("tenant_id","proveedor","sucursal_origen") WHERE "metodos_envio"."proveedor" is not null;
--> statement-breakpoint
ALTER TABLE "categoria_datos_envio" ADD CONSTRAINT "categoria_datos_envio_positivos" CHECK ("peso_kg" > 0 AND "alto_cm" > 0 AND "ancho_cm" > 0 AND "largo_cm" > 0);
--> statement-breakpoint
ALTER TABLE "sucursales" ADD CONSTRAINT "sucursales_cp_chk" CHECK ("cp" IS NULL OR "cp" ~ '^[0-9]{4}$');
--> statement-breakpoint
ALTER TABLE "metodos_envio" DROP CONSTRAINT "metodos_envio_tipo_chk";
--> statement-breakpoint
ALTER TABLE "metodos_envio" ADD CONSTRAINT "metodos_envio_tipo_chk" CHECK (
	("tipo" = 'tarifa_zona' AND "provincia_clave" IS NOT NULL AND "proveedor" IS NULL)
	OR ("tipo" = 'transportista' AND "proveedor" IS NOT NULL AND "proveedor" ~ '^[a-z0-9-]{1,30}$' AND "sucursal_origen" IS NOT NULL)
);
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    GRANT USAGE ON SCHEMA public TO shop_app;
    GRANT SELECT ON "public"."categoria_datos_envio" TO shop_app;
    GRANT SELECT ("cp") ON "public"."sucursales" TO shop_app;
    GRANT SELECT ("tenant_id", "alegra_id", "peso_kg", "alto_cm", "ancho_cm", "largo_cm", "peso_origen") ON "public"."catalog_datos_envio" TO shop_app;
  END IF;
END $$;
