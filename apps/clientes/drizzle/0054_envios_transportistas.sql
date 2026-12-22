-- Envíos con varios transportistas (change `envios-multiproveedor`).
--
--   orders.entrega_cp / entrega_provincia / entrega_piso / entrega_depto
--        A dónde va el pedido, en datos separados: el transportista los pide así. Se guardan en todo envío a
--        domicilio. NULL = retiro, dato no cargado o pedido anterior.
--   shop.envios
--        El envío cargado en el transportista. La fila se reserva ANTES de llamar a su API: el índice único
--        parcial `envios_vivo_uq` deja a lo sumo un envío vivo por pedido, así dos clics (o dos operadores) no
--        lo cargan dos veces. `referencia` es el id externo que se le manda. `datos` guarda lo enviado
--        (nombre, dirección y contacto del comprador) para poder repetirlo idéntico si no hubo respuesta.
--
-- ADITIVA y segura con datos: columnas nullable sin DEFAULT (metadata-only) y tabla nueva. El código anterior
-- sigue funcionando (no nombra nada de esto).
--
-- Correr en staging y en prod ANTES de desplegar el código (db:migrate no corre en el deploy).
--
-- Reversa (a mano, en una migración nueva, append-only; nunca editar ésta), después de sacar el código de
-- ambas apps:
--   DROP TABLE "shop"."envios";
--   ALTER TABLE "shop"."orders" DROP COLUMN "entrega_cp", DROP COLUMN "entrega_provincia",
--     DROP COLUMN "entrega_piso", DROP COLUMN "entrega_depto";
CREATE TABLE "shop"."envios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"order_id" uuid NOT NULL,
	"intento" integer NOT NULL,
	"proveedor" text NOT NULL,
	"cuenta" text NOT NULL,
	"referencia" text NOT NULL,
	"estado" text DEFAULT 'cargando' NOT NULL,
	"datos" jsonb NOT NULL,
	"tracking" text,
	"eventos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"cargado_por" text,
	"cargado_en" timestamp with time zone,
	"consultado_en" timestamp with time zone,
	"avisado_en" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "envios_estado_check" CHECK ("shop"."envios"."estado" in ('cargando','cargado','sin_confirmar','error','reemplazado')),
	CONSTRAINT "envios_intento_check" CHECK ("shop"."envios"."intento" >= 1)
);
--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "entrega_cp" text;--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "entrega_provincia" text;--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "entrega_piso" text;--> statement-breakpoint
ALTER TABLE "shop"."orders" ADD COLUMN "entrega_depto" text;--> statement-breakpoint
ALTER TABLE "shop"."envios" ADD CONSTRAINT "envios_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "shop"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "envios_vivo_uq" ON "shop"."envios" USING btree ("order_id") WHERE "shop"."envios"."estado" <> 'reemplazado';--> statement-breakpoint
CREATE UNIQUE INDEX "envios_referencia_uq" ON "shop"."envios" USING btree ("proveedor","cuenta","referencia");--> statement-breakpoint
CREATE INDEX "envios_seguimiento_idx" ON "shop"."envios" USING btree ("tenant_id","consultado_en") WHERE "shop"."envios"."estado" = 'cargado' and "shop"."envios"."tracking" is not null;
--> statement-breakpoint
-- Los DEFAULT PRIVILEGES del esquema `shop` ya le dan acceso a `shop_app` si la tabla la crea el rol dueño;
-- el GRANT explícito es cinturón (patrón 0043). Sin DELETE: un envío no se borra, se reemplaza.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "shop"."envios" TO shop_app;
  END IF;
END $$;
