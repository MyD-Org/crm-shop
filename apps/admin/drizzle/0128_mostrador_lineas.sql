-- Catálogo de una línea de productos (Led Premium, Skyline…) para mostrarle al cliente en la tablet.
--
-- Orden: aplicar ANTES de desplegar el código que la usa (`db:migrate` NO corre en el deploy): a
-- mano en staging y en producción. Los datos los carga `scripts/cargar-linea.ts`.
--
-- - `contenido`: textos, fotos (claves del bucket público), escenas con sus luces y a qué productos
--   lleva cada cosa. La forma está en `src/lib/mostrador/lineas.ts`. Sin precios ni stock: se leen
--   del catálogo en el momento.
-- - SIN GRANT a `shop_app` (y REVOKE por si algún DEFAULT PRIVILEGES le diera algo).
--
-- Compatible con el código anterior (sólo agrega).
-- Rollback (después de sacar el código): DROP TABLE "mostrador_lineas";
CREATE TABLE IF NOT EXISTS "mostrador_lineas" (
	"tenant_id" text NOT NULL,
	"slug" text NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"activa" boolean DEFAULT false NOT NULL,
	"contenido" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mostrador_lineas_pk" PRIMARY KEY("tenant_id","slug"),
	CONSTRAINT "mostrador_lineas_tenant_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade
);
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    REVOKE ALL ON "public"."mostrador_lineas" FROM shop_app;
  END IF;
END $$;
