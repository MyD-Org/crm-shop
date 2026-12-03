-- Historial de cambios del overlay del catálogo (nombre, fotos, categoría, visibilidad, etc.).
--
-- Por qué: `catalog_overlay` guarda sólo el valor vigente. Cuando un producto aparece con un nombre
-- o una foto equivocados no hay forma de saber cuál era el valor anterior, quién lo cambió ni desde
-- dónde. El registro lo hace un trigger EN LA BASE (no el repo del admin) para que quede anotado
-- cualquier escritura: el admin, una ruta nueva, un script o un UPDATE a mano.
--
--  - `catalog_overlay_historial`: una fila por campo cambiado (`antes` / `despues` en jsonb, con la
--    misma forma que `to_jsonb` de la fila). `operacion`:
--      'alta'   = se creó la fila del overlay: sólo los campos que no quedaron en su valor por
--                 defecto, con `antes` = ese default;
--      'cambio' = UPDATE de uno o más campos seguidos (el resto de las columnas no se registra:
--                 `updated_at` solo, por ejemplo, no deja fila);
--      'baja'   = se borró la fila: una fila con `campo = '*'` y `antes` = los campos seguidos.
--    `updated_by` = el `updated_by` que dejó la escritura (el id del usuario del admin). Sólo se
--    toma si la escritura también movió `updated_at` (todas las del repo lo hacen); si no, NULL.
--    OJO: una escritura que mueve `updated_at` SIN escribir `updated_by` (un script que quiere que
--    el Shop se entere) deja el del editor anterior. Es confiable sólo con `aplicacion = 'crm-admin'`.
--    `aplicacion` = `application_name` de la conexión (`crm-admin` en Vercel, `crm-actions` en la
--    sync de GitHub Actions, `crm-local` en una máquina; `psql` u otro cliente dicen el suyo).
--    `txid` agrupa las filas de una misma operación (por ejemplo, un movimiento masivo de categoría).
--  - `catalog_overlay_registrar_historial()` + trigger AFTER INSERT OR UPDATE OR DELETE por fila.
--
-- Seguridad: sólo el CRM. SIN GRANT a `shop_app`.
-- Drift que vive SOLO en SQL: el CHECK de `operacion`, la función y el trigger.
--
-- `when` del journal = 1795360000000: MAYOR que la 0112 (1795350000000) y MENOR que la 0110 del PR
-- #1038 (1795372800000, todavía sin aplicar): el migrador de drizzle sólo corre las migraciones con
-- `when` > max(created_at) de la base; un valor más alto haría que la 0110 se saltee para siempre.
--
-- Orden de aplicación: a mano en staging y prod ANTES de mergear. Aditiva: no cambia ni borra datos,
-- y el historial empieza vacío (lo anterior a la migración no se puede reconstruir).
--
-- Reversa (en una migración nueva):
--   DROP TRIGGER catalog_overlay_historial_trg ON catalog_overlay;
--   DROP FUNCTION catalog_overlay_registrar_historial(); DROP TABLE catalog_overlay_historial;
CREATE TABLE IF NOT EXISTS "catalog_overlay_historial" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "catalog_overlay_historial_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" text NOT NULL,
	"alegra_id" text NOT NULL,
	"operacion" text NOT NULL,
	"campo" text NOT NULL,
	"antes" jsonb,
	"despues" jsonb,
	"updated_by" text,
	"aplicacion" text,
	"rol_db" text,
	"txid" bigint NOT NULL,
	"creado_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_overlay_historial_operacion_chk" CHECK ("operacion" IN ('alta', 'cambio', 'baja'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "catalog_overlay_historial_producto_idx" ON "catalog_overlay_historial" USING btree ("tenant_id","alegra_id","creado_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "catalog_overlay_historial_tenant_idx" ON "catalog_overlay_historial" USING btree ("tenant_id","creado_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.catalog_overlay_registrar_historial() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
	-- Los campos que se ven en la tienda o deciden dónde aparece el producto. `updated_at`,
	-- `updated_by` y `created_at` no: son metadatos de la escritura.
	campos constant text[] := ARRAY[
		'nombre', 'descripcion', 'categoria_id', 'visible', 'fotos', 'videos', 'ficha_tecnica',
		'oculto_en_sucursales', 'mostrar_marca', 'oculta_en_tienda', 'modalidad_sin_stock_id', 'orden'
	];
	-- Defaults de `catalog_overlay` (las demás columnas seguidas arrancan en NULL).
	defaults constant jsonb := '{"visible": false, "fotos": [], "videos": [], "oculto_en_sucursales": [], "mostrar_marca": true, "oculta_en_tienda": false}';
	viejo jsonb;
	nuevo jsonb;
	quien text;
	op text;
	c text;
BEGIN
	IF TG_OP = 'DELETE' THEN
		INSERT INTO catalog_overlay_historial (tenant_id, alegra_id, operacion, campo, antes, despues, updated_by, aplicacion, rol_db, txid)
		SELECT OLD.tenant_id, OLD.alegra_id, 'baja', '*',
			(SELECT jsonb_object_agg(k, to_jsonb(OLD) -> k) FROM unnest(campos) AS k),
			NULL, NULL, nullif(current_setting('application_name', true), ''), current_user, txid_current();
		RETURN OLD;
	END IF;

	nuevo := to_jsonb(NEW);
	IF TG_OP = 'INSERT' THEN
		viejo := defaults;
		op := 'alta';
		quien := NEW.updated_by;
	ELSE
		viejo := to_jsonb(OLD);
		op := 'cambio';
		quien := CASE WHEN NEW.updated_at IS DISTINCT FROM OLD.updated_at THEN NEW.updated_by END;
	END IF;

	FOREACH c IN ARRAY campos LOOP
		-- jsonb: igualdad por valor (el orden de las claves de las fotos no cuenta como cambio).
		-- Una clave ausente (default NULL en el alta) vale lo mismo que un `null` de la fila.
		IF coalesce(viejo -> c, 'null') IS DISTINCT FROM coalesce(nuevo -> c, 'null') THEN
			INSERT INTO catalog_overlay_historial (tenant_id, alegra_id, operacion, campo, antes, despues, updated_by, aplicacion, rol_db, txid)
			VALUES (NEW.tenant_id, NEW.alegra_id, op, c, viejo -> c, nuevo -> c, quien,
				nullif(current_setting('application_name', true), ''), current_user, txid_current());
		END IF;
	END LOOP;
	RETURN NEW;
END;
$fn$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_overlay_historial_trg ON catalog_overlay;
--> statement-breakpoint
CREATE TRIGGER catalog_overlay_historial_trg
AFTER INSERT OR UPDATE OR DELETE ON catalog_overlay
FOR EACH ROW EXECUTE FUNCTION public.catalog_overlay_registrar_historial();
