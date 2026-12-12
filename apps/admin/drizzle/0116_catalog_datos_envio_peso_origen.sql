-- Origen del peso de catalog_datos_envio (change `medidas-y-envios`, R1):
--   'declarado'       = "Peso Venta (kg)" del índice del proveedor;
--   'derivado_master' = peso de la caja master ÷ unidades por master, con regla de cordura en el
--                       loader (> 30 kg, < 1 g o densidad > 8 kg/dm³ se descartan): es un ESTIMADO;
--   'manual'          = cargado en la ficha del admin.
-- NULL ⇔ peso_kg NULL (CHECK de coherencia). El `IS NOT NULL` explícito hace falta: `NULL IN (...)`
-- da NULL y un CHECK que da NULL PASA, así que sin él entraría un peso sin origen.
-- Backfill: las filas existentes con peso salieron del loader v1, que sólo leía el Peso Venta
-- ('declarado'), salvo las cargadas a mano ('manual').
-- La columna hereda los privilegios de la tabla: `shop_app` sigue sin acceso (0107), sin GRANT.
-- Aditiva e idempotente (ADD COLUMN IF NOT EXISTS, UPDATE sólo de NULLs, CHECK si no existe).
-- Rollback (en una migración nueva; nunca editar ésta):
--   ALTER TABLE "catalog_datos_envio" DROP COLUMN "peso_origen";
ALTER TABLE "catalog_datos_envio" ADD COLUMN IF NOT EXISTS "peso_origen" text;
--> statement-breakpoint
UPDATE "catalog_datos_envio"
   SET "peso_origen" = CASE WHEN "fuente" = 'manual' THEN 'manual' ELSE 'declarado' END
 WHERE "peso_kg" IS NOT NULL AND "peso_origen" IS NULL;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'catalog_datos_envio_peso_origen_check') THEN
    ALTER TABLE "catalog_datos_envio" ADD CONSTRAINT "catalog_datos_envio_peso_origen_check" CHECK (
      ("peso_kg" IS NULL AND "peso_origen" IS NULL) OR
      ("peso_kg" IS NOT NULL AND "peso_origen" IS NOT NULL AND
       "peso_origen" IN ('declarado', 'derivado_master', 'manual'))
    );
  END IF;
END $$;
