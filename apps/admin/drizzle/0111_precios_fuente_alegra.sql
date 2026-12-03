-- Precios web desde las listas de Alegra, por cuenta (change `precios-desde-listas-alegra`, E1).
-- Sólo tablas: nadie las lee para vender todavía (todo arranca en modo `calculo`; las funciones y
-- vistas por cuenta llegan en la 0112).
--
--  - `precios_fuente_cuenta`: modo de precios de cada cuenta de Alegra con tienda (sin fila =
--    `calculo`), sitio de la tienda (origen normalizado; NULL = sitio principal del tenant), alerta
--    de configuración y aprobación del informe. La crea el admin al guardar el primer vínculo.
--  - `lista_precio_fuente_alegra`: lista web × cuenta -> lista de precios de Alegra de ESA cuenta.
--  - `catalog_alegra_precios_cuenta`: espejo de precios por ítem de las cuentas SECUNDARIAS (la
--    principal ya los tiene en `catalog_products.precios_alegra`). Lo escriben la sync de la cuenta
--    (todos los ítems leídos) y el webhook (un ítem). 404 o no visto en una corrida completa =>
--    `estado = 'inactive'` (no se borra). Sin costo. `leido_at` = guarda de frescura por fila.
--  - `catalog_precios_web_alegra`: precios web tomados de Alegra por cuenta y producto (la "sombra").
--    La llena `aplicar_precios_alegra` (0112).
--  - `listas_precio_online_tenant_id_uniq`: destino de la FK compuesta del vínculo.
--  - CHECK de tipos de `precios_online_cambios`: se reescribe completo sobre el vigente (0103) y
--    suma 'fuente_modo', 'fuente_vinculo' y 'fuente_informe_aprobado'.
--
-- Seguridad: sólo el CRM. SIN GRANT a `shop_app` en ninguna de estas tablas (un test verifica 42501).
-- Drift que vive SOLO en SQL: los CHECK de `modo`, `estado` y `motivo`, y el CHECK del historial.
--
-- Orden de aplicación: a mano en staging y prod ANTES de mergear el código que la usa. Aditiva.
--
-- Reversa (en una migración nueva, sólo después de sacar el código que la usa):
--   DROP TABLE catalog_precios_web_alegra, lista_precio_fuente_alegra, catalog_alegra_precios_cuenta,
--     precios_fuente_cuenta; DROP INDEX listas_precio_online_tenant_id_uniq;
--   DELETE FROM precios_online_cambios WHERE tipo LIKE 'fuente_%'; y el CHECK de la 0103.
CREATE UNIQUE INDEX IF NOT EXISTS "listas_precio_online_tenant_id_uniq" ON "listas_precio_online" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "precios_fuente_cuenta" (
	"tenant_id" text NOT NULL,
	"cuenta_id" uuid NOT NULL,
	"modo" text DEFAULT 'calculo' NOT NULL,
	"sitio_origen" text,
	"alerta" text,
	"alerta_at" timestamp with time zone,
	"informe_aprobado_at" timestamp with time zone,
	"informe_aprobado_por" text,
	"informe_huella" text,
	"modo_cambiado_at" timestamp with time zone,
	"modo_cambiado_por" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "precios_fuente_cuenta_pk" PRIMARY KEY("tenant_id","cuenta_id"),
	CONSTRAINT "precios_fuente_cuenta_cuenta_fk" FOREIGN KEY ("tenant_id","cuenta_id") REFERENCES "public"."alegra_cuentas"("tenant_id","id"),
	CONSTRAINT "precios_fuente_cuenta_modo_chk" CHECK ("modo" IN ('calculo','alegra'))
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "lista_precio_fuente_alegra" (
	"tenant_id" text NOT NULL,
	"lista_id" uuid NOT NULL,
	"cuenta_id" uuid NOT NULL,
	"alegra_price_list_id" text NOT NULL,
	"alegra_price_list_nombre" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_por" text NOT NULL,
	CONSTRAINT "lista_precio_fuente_alegra_pk" PRIMARY KEY("tenant_id","lista_id","cuenta_id"),
	CONSTRAINT "lista_precio_fuente_alegra_lista_fk" FOREIGN KEY ("tenant_id","lista_id") REFERENCES "public"."listas_precio_online"("tenant_id","id") ON DELETE cascade,
	CONSTRAINT "lista_precio_fuente_alegra_cuenta_fk" FOREIGN KEY ("tenant_id","cuenta_id") REFERENCES "public"."precios_fuente_cuenta"("tenant_id","cuenta_id") ON DELETE cascade
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "catalog_alegra_precios_cuenta" (
	"tenant_id" text NOT NULL,
	"cuenta_id" uuid NOT NULL,
	"item_id" text NOT NULL,
	"tipo" text,
	"estado" text NOT NULL,
	"precios" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"leido_at" timestamp with time zone NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_alegra_precios_cuenta_pk" PRIMARY KEY("tenant_id","cuenta_id","item_id"),
	CONSTRAINT "catalog_alegra_precios_cuenta_cuenta_fk" FOREIGN KEY ("tenant_id","cuenta_id") REFERENCES "public"."alegra_cuentas"("tenant_id","id") ON DELETE cascade,
	CONSTRAINT "catalog_alegra_precios_cuenta_estado_chk" CHECK ("estado" IN ('active','inactive'))
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "catalog_precios_web_alegra" (
	"tenant_id" text NOT NULL,
	"cuenta_id" uuid NOT NULL,
	"alegra_id" text NOT NULL,
	"en_cuenta" boolean NOT NULL,
	"item_id_cuenta" text,
	"precios_online" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"precios_online_privados" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"precio_online_ref" numeric(14, 2),
	"campanias_online" jsonb,
	"es_representante" boolean DEFAULT true NOT NULL,
	"motivo" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_precios_web_alegra_pk" PRIMARY KEY("tenant_id","cuenta_id","alegra_id"),
	CONSTRAINT "catalog_precios_web_alegra_cuenta_fk" FOREIGN KEY ("tenant_id","cuenta_id") REFERENCES "public"."precios_fuente_cuenta"("tenant_id","cuenta_id") ON DELETE cascade,
	CONSTRAINT "catalog_precios_web_alegra_motivo_chk" CHECK ("motivo" IS NULL OR "motivo" IN ('ok','fuera_de_cuenta','sin_referencia','par_ambiguo','item_inactivo'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cpwa_ref_idx" ON "catalog_precios_web_alegra" USING btree ("tenant_id","cuenta_id","precio_online_ref");--> statement-breakpoint
ALTER TABLE "precios_online_cambios" DROP CONSTRAINT IF EXISTS "precios_online_cambios_tipo_chk";--> statement-breakpoint
ALTER TABLE "precios_online_cambios" ADD CONSTRAINT "precios_online_cambios_tipo_chk" CHECK ("tipo" IN ('lista_alta','lista_edicion','lista_baja','referencia','override_alta','override_edicion','override_baja','umbral','condicion','revertir','costo_aprobado','costo_rechazado','mapeo','campania','cupon','ajuste_lote','fuente_modo','fuente_vinculo','fuente_informe_aprobado'));
