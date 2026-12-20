-- Envío gratis por zona (change `envio-gratis-por-zona`, rebanada R1). Reglas de envío gratis por
-- tenant, cada una con su mínimo (sin impuestos; NULL = sin mínimo) y sus destinos: todo el país,
-- provincias o localidades (Georef). Un destino pertenece a UNA sola regla del tenant (UNIQUE
-- parciales): el Shop resuelve "el más específico gana" sin ambigüedad.
--
-- `envio_gratis_regla_destinos.tenant_id` está denormalizado (para los UNIQUE por tenant): el repo
-- del CRM lo escribe SIEMPRE igual al de su regla (no hay FK compuesta; drift documentado).
-- Las localidades guardan `nombre_norm` y abreviaturas con `claveTexto`, más centro y rectángulo
-- (Georef + Nominatim, best-effort), igual que `metodos_envio_localidades`.
--
-- Copia: cada tenant con el envío gratis actual activo (`reglas_venta.envio_gratis_*`) recibe una
-- regla "Envío gratis" con el mismo mínimo y destino 'pais' o una fila 'provincia' por provincia.
-- Las columnas `envio_gratis_*` de `reglas_venta` NO se tocan: el Shop viejo las sigue leyendo y el
-- admin nuevo las mantiene por proyección (D9) hasta un change posterior que las borre.
--
-- Drift que vive SOLO en SQL: los CHECK, el GRANT a `shop_app` y la copia de datos.
-- Aplicar en staging y prod ANTES de abrir el PR.
--
-- Reversa (en una migración nueva, SOLO después de sacar del Shop la lectura; nunca editar ésta):
--   DROP TABLE "public"."envio_gratis_regla_destinos"; DROP TABLE "public"."envio_gratis_reglas";
--   (las columnas `envio_gratis_*` de `reglas_venta` siguen intactas y con la proyección vigente).
CREATE TABLE "envio_gratis_reglas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"nombre" text NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"minimo" numeric(12, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "envio_gratis_reglas_minimo_chk" CHECK ("minimo" IS NULL OR "minimo" > 0),
	CONSTRAINT "envio_gratis_reglas_nombre_chk" CHECK (char_length(btrim("nombre")) BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE TABLE "envio_gratis_regla_destinos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"regla_id" uuid NOT NULL,
	"tenant_id" text NOT NULL,
	"tipo" text NOT NULL,
	"provincia_clave" text,
	"georef_id" text,
	"etiqueta" text,
	"nombre_norm" text,
	"abreviaturas" text[] DEFAULT '{}'::text[] NOT NULL,
	"centro_lat" numeric(9, 6),
	"centro_lon" numeric(9, 6),
	"bbox_sur" numeric(9, 6),
	"bbox_oeste" numeric(9, 6),
	"bbox_norte" numeric(9, 6),
	"bbox_este" numeric(9, 6),
	CONSTRAINT "egrd_tipo_chk" CHECK (
		("tipo" = 'pais' AND "provincia_clave" IS NULL AND "georef_id" IS NULL) OR
		("tipo" = 'provincia' AND "provincia_clave" IS NOT NULL AND "georef_id" IS NULL) OR
		("tipo" = 'localidad' AND "provincia_clave" IS NOT NULL AND "georef_id" ~ '^\d{1,12}$' AND "etiqueta" IS NOT NULL AND "nombre_norm" IS NOT NULL)
	)
);
--> statement-breakpoint
ALTER TABLE "envio_gratis_reglas" ADD CONSTRAINT "envio_gratis_reglas_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "envio_gratis_regla_destinos" ADD CONSTRAINT "envio_gratis_regla_destinos_regla_id_envio_gratis_reglas_id_fk" FOREIGN KEY ("regla_id") REFERENCES "public"."envio_gratis_reglas"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "envio_gratis_reglas_tenant_idx" ON "envio_gratis_reglas" USING btree ("tenant_id");
--> statement-breakpoint
CREATE INDEX "egrd_regla_idx" ON "envio_gratis_regla_destinos" USING btree ("regla_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "egrd_pais_uniq" ON "envio_gratis_regla_destinos" USING btree ("tenant_id") WHERE "envio_gratis_regla_destinos"."tipo" = 'pais';
--> statement-breakpoint
CREATE UNIQUE INDEX "egrd_provincia_uniq" ON "envio_gratis_regla_destinos" USING btree ("tenant_id","provincia_clave") WHERE "envio_gratis_regla_destinos"."tipo" = 'provincia';
--> statement-breakpoint
CREATE UNIQUE INDEX "egrd_localidad_uniq" ON "envio_gratis_regla_destinos" USING btree ("tenant_id","georef_id") WHERE "envio_gratis_regla_destinos"."tipo" = 'localidad';
--> statement-breakpoint
-- copia: la regla vigente de `reglas_venta` pasa a ser la regla "Envío gratis" del tenant.
WITH origen AS (
	SELECT
		"tenant_id",
		"envio_gratis_alcance" AS alcance,
		"envio_gratis_provincias" AS provincias,
		CASE WHEN "envio_gratis_minimo_modo" = 'desde' THEN "envio_gratis_minimo" END AS minimo
	FROM "reglas_venta"
	WHERE "envio_gratis_activo" = true
		AND "envio_gratis_minimo_modo" IS NOT NULL
		AND ("envio_gratis_minimo_modo" = 'sin_minimo' OR "envio_gratis_minimo" IS NOT NULL)
		AND ("envio_gratis_alcance" = 'pais' OR ("envio_gratis_alcance" = 'provincias' AND cardinality("envio_gratis_provincias") > 0))
), nuevas AS (
	INSERT INTO "envio_gratis_reglas" ("tenant_id", "nombre", "activo", "orden", "minimo")
	SELECT "tenant_id", 'Envío gratis', true, 0, minimo FROM origen
	RETURNING "id", "tenant_id"
)
INSERT INTO "envio_gratis_regla_destinos" ("regla_id", "tenant_id", "tipo", "provincia_clave")
SELECT DISTINCT n."id", n."tenant_id", d.tipo, d.provincia_clave
FROM nuevas n
JOIN origen o ON o."tenant_id" = n."tenant_id"
CROSS JOIN LATERAL (
	SELECT 'pais'::text AS tipo, NULL::text AS provincia_clave WHERE o.alcance = 'pais'
	UNION ALL
	SELECT 'provincia'::text, p FROM unnest(o.provincias) AS p WHERE o.alcance = 'provincias' AND p <> ''
) d;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    GRANT USAGE ON SCHEMA public TO shop_app;
    GRANT SELECT ON "public"."envio_gratis_reglas", "public"."envio_gratis_regla_destinos" TO shop_app;
  END IF;
END $$;
