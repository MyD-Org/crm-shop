-- Fila fija de Nave (Banco Galicia / Naranja X) en los medios de pago del checkout (change
-- `cobro-nave`, rebanada R0).
--
-- Solo DATOS, cero cambios de esquema: por cada tenant se siembra `nave` con `cobro_online = true`
-- y `activo = false`, al final del orden actual. Inactiva: el checkout de prod no cambia hasta que
-- se active desde el admin y existan las credenciales de Nave en la tienda. Convive con las filas de
-- Mercado Pago y Payway, cada una con sus propias listas y condiciones de cuotas. El admin la edita
-- (activo, nombre, orden, entrega, textos) pero no la crea, no la elimina ni cambia su slug. Misma
-- forma que 0057 y 0067. Idempotente: ON CONFLICT DO NOTHING no pisa una fila que ya exista ni
-- cambia su `activo`; no toca los otros medios.
--
-- Aplicar en staging y prod ANTES del merge (receta «Migraciones prod del CRM»).
--
-- Reversa (en una migración nueva, nunca editar ésta): borrar la fila SOLO si ningún pedido de la
-- tienda tiene `pago_metodo = 'nave'` (verificarlo antes a mano; el borrado ya lo bloquea el repo):
--   DELETE FROM "medios_pago_shop" WHERE "slug" = 'nave';

INSERT INTO "medios_pago_shop" ("tenant_id", "slug", "nombre", "activo", "aplica_retiro", "aplica_envio", "cobro_online", "orden")
SELECT t."id", 'nave', 'Tarjeta, QR o MODO - Nave', false, true, true, true,
  COALESCE((SELECT max(m."orden") + 1 FROM "medios_pago_shop" m WHERE m."tenant_id" = t."id"), 0)
FROM "tenants" t
ON CONFLICT ("tenant_id", "slug") DO NOTHING;
