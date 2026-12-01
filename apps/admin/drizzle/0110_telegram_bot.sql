-- Bot de Telegram del tenant y alertas de venta (spec platform
-- docs/superpowers/specs/2026-11-30-bot-telegram-empresa-design.md). SÓLO tablas nuevas: aditiva,
-- sin tocar tablas existentes y sin datos.
--
-- - `telegram_bots`: un bot por fila (token de @BotFather + secreto del webhook). Secretos.
-- - `telegram_personas` / `telegram_codigos_alta`: quién puede hablarle (alta por código de un uso).
-- - `telegram_destinos`: chats que reciben avisos, con qué alertas y de qué cuentas/sucursales.
-- - `telegram_salida`: bandeja de salida (mensaje armado por destino, clave única; `tomada_at` es el
--   lease de la entrega: dos corridas a la vez no mandan el mismo mensaje).
-- - `alertas_factura_cola`: avisos de factura de Alegra por evaluar (se escriben antes del 200).
-- - `alertas_venta`: libro de ventas avisadas (dedupe, "Hoy", anulaciones).
--
-- SIN GRANT a `shop_app`: el Shop no lee nada de esto (avisa por HTTP al CRM).
-- Drift que vive SOLO en SQL (schema.ts no declara los CHECK): rol, estado y tipo.
--
-- Despliegue: aplicar ANTES de mergear el código que la usa.
-- Reversa (sólo si nada las usa): DROP TABLE telegram_salida, telegram_destinos,
-- telegram_codigos_alta, telegram_personas, telegram_bots, alertas_factura_cola, alertas_venta;
CREATE TABLE "telegram_bots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"nombre" text NOT NULL,
	"username" text NOT NULL,
	"token" text NOT NULL,
	"secreto_webhook" text NOT NULL,
	"email_avisos" text DEFAULT '' NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "telegram_bots" ADD CONSTRAINT "telegram_bots_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_bots_tenant_username_uniq" ON "telegram_bots" USING btree ("tenant_id","username");
--> statement-breakpoint
CREATE TABLE "telegram_personas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bot_id" uuid NOT NULL,
	"telegram_user_id" bigint NOT NULL,
	"nombre" text NOT NULL,
	"rol" text NOT NULL,
	"chat_id_privado" bigint NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_personas_rol_chk" CHECK ("rol" IN ('socio', 'vendedor'))
);
--> statement-breakpoint
ALTER TABLE "telegram_personas" ADD CONSTRAINT "telegram_personas_bot_id_telegram_bots_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."telegram_bots"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_personas_bot_usuario_uniq" ON "telegram_personas" USING btree ("bot_id","telegram_user_id");
--> statement-breakpoint
CREATE TABLE "telegram_codigos_alta" (
	"codigo" text PRIMARY KEY NOT NULL,
	"bot_id" uuid NOT NULL,
	"rol" text NOT NULL,
	"nombre" text NOT NULL,
	"vence_at" timestamp with time zone NOT NULL,
	"usado_at" timestamp with time zone,
	CONSTRAINT "telegram_codigos_alta_rol_chk" CHECK ("rol" IN ('socio', 'vendedor'))
);
--> statement-breakpoint
ALTER TABLE "telegram_codigos_alta" ADD CONSTRAINT "telegram_codigos_alta_bot_id_telegram_bots_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."telegram_bots"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "telegram_destinos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bot_id" uuid NOT NULL,
	"chat_id" bigint NOT NULL,
	"nombre" text NOT NULL,
	"alertas" text[] DEFAULT '{venta}'::text[] NOT NULL,
	"cuentas" text[] DEFAULT '{}'::text[] NOT NULL,
	"sucursales" text[] DEFAULT '{}'::text[] NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "telegram_destinos" ADD CONSTRAINT "telegram_destinos_bot_id_telegram_bots_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."telegram_bots"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_destinos_bot_chat_uniq" ON "telegram_destinos" USING btree ("bot_id","chat_id");
--> statement-breakpoint
CREATE TABLE "telegram_salida" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"destino_id" uuid NOT NULL,
	"clave" text NOT NULL,
	"texto" text NOT NULL,
	"estado" text DEFAULT 'pendiente' NOT NULL,
	"intentos" integer DEFAULT 0 NOT NULL,
	"ultimo_error" text,
	"escalada_at" timestamp with time zone,
	"tomada_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"enviada_at" timestamp with time zone,
	CONSTRAINT "telegram_salida_estado_chk" CHECK ("estado" IN ('pendiente', 'enviada', 'fallida'))
);
--> statement-breakpoint
ALTER TABLE "telegram_salida" ADD CONSTRAINT "telegram_salida_destino_id_telegram_destinos_id_fk" FOREIGN KEY ("destino_id") REFERENCES "public"."telegram_destinos"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_salida_destino_clave_uniq" ON "telegram_salida" USING btree ("destino_id","clave");
--> statement-breakpoint
CREATE INDEX "telegram_salida_estado_idx" ON "telegram_salida" USING btree ("estado","created_at");
--> statement-breakpoint
CREATE TABLE "alertas_factura_cola" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"cuenta" text NOT NULL,
	"alegra_id" text NOT NULL,
	"evento" text NOT NULL,
	"tomada_at" timestamp with time zone,
	"intentos" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "alertas_factura_cola_tenant_idx" ON "alertas_factura_cola" USING btree ("tenant_id","created_at");
--> statement-breakpoint
CREATE TABLE "alertas_venta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"clave" text NOT NULL,
	"tipo" text NOT NULL,
	"cuenta" text,
	"sucursal" text,
	"pedido_id" uuid,
	"numero" text,
	"total" numeric(14, 2) NOT NULL,
	"cliente" text,
	"fecha" date NOT NULL,
	"anulada_at" timestamp with time zone,
	"facturado_avisado_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alertas_venta_tipo_chk" CHECK ("tipo" IN ('factura', 'pedido'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "alertas_venta_tenant_clave_uniq" ON "alertas_venta" USING btree ("tenant_id","clave");
--> statement-breakpoint
CREATE INDEX "alertas_venta_tenant_fecha_idx" ON "alertas_venta" USING btree ("tenant_id","fecha");
