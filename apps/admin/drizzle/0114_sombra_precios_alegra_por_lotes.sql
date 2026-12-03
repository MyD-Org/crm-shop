-- La sombra de precios desde Alegra (0112) se materializa POR LOTES de ids y nunca toda la cuenta
-- dentro de una request (fix del incidente del 2026-12-03: guardar un vínculo corrió
-- `aplicar_precios_alegra(tenant, NULL, cuenta)` para ~28 000 productos, tardó más de 4,5 min con
-- el lock `precios_online:<tenant>` tomado y encoló los recálculos de costo de los webhooks).
--
-- Causa medida (base local con el volumen de central-led): las campañas y los representantes de
-- la sombra hacían `UPDATE catalog_precios_web_alegra ... FROM (catalog_precios_web_alegra w0
-- LEFT JOIN nuevo ...)` para TODA la cuenta. Con la tabla recién llenada en la misma transacción
-- (sin estadísticas: estaba vacía) el planificador estima 1 fila y arma un nested loop de la tabla
-- contra sí misma (28 300 x 28 300) con la agregación de campañas re-ejecutada por fila: más de
-- 4 min. Con estadísticas el mismo cálculo tarda menos de 1 s. Por eso:
--  - Todo el trabajo de la sombra va acotado a un lote de ids (<= 1000) y sin auto-join: el peor
--    plan posible queda acotado por el tamaño del lote, no por el del catálogo.
--  - Los representantes ya no recorren toda la cuenta en cada llamada (el `maximo` de 0112 leía
--    el JSON de las 28 000 filas aunque el webhook tocara un producto): sólo los modelos del lote.
--  - `aplicar_precios_alegra(tenant, NULL, ...)` sigue existiendo (scripts y tests) y recorre los
--    lotes dentro de su transacción; la app no lo usa.
--  - Recálculo por tramos: `precios_fuente_cuenta.sombra_pendiente/sombra_cursor`. Un cambio que
--    invalida toda la cuenta (vínculo, `aplicar_precios_online` del tenant entero) sólo la marca
--    pendiente (`marcar_sombra_pendiente`); `avanzar_sombra_precios_alegra` procesa UN lote por
--    llamada, cada una en su transacción corta (el lock se toma por lote y los recálculos de los
--    webhooks pasan entre lotes). La sombra está completa y vigente sólo con
--    `sombra_pendiente = false`: el informe y la activación lo exigen.
--  - `aplicar_precios_online(tenant, NULL)` marca la sombra pendiente en vez de recalcularla
--    entera adentro de su transacción; con ids, la recalcula para esos ids como antes.
--
-- No cambia ningún precio de venta: el cálculo (modo `calculo`) es el mismo cuerpo de 0112, y las
-- vistas que lee el Shop no cambian. Columnas nuevas sólo en `precios_fuente_cuenta` (sin grants a
-- shop_app, como el resto de la tabla).
--
-- `when` del journal = 1795355000000: MAYOR que la 0112 (1795350000000, la última aplicada en prod)
-- y MENOR que las migraciones de PRs abiertos todavía sin aplicar: 0113 de #1052 (1795360000000) y
-- 0110 de #1038 (1795372800000). Drizzle sólo corre las de `when` > max(created_at) de la base:
-- si ésta llevara un `when` mayor, esas se saltearían para siempre. Aplicar ésta ANTES que la 0113.
--
-- Después de aplicarla: las cuentas configuradas quedan con la sombra pendiente (default true);
-- la completan el panel de Listas, "Traer precios de Alegra ahora" o la sync diaria, por tramos.
--
-- Reversa (en una migración nueva): restaurar las funciones con los cuerpos de 0112, DROP FUNCTION
-- avanzar_sombra_precios_alegra(text, uuid, integer), marcar_sombra_pendiente(text, uuid),
-- aplicar_precios_alegra_ids(text, text[], uuid), faltan_vinculos_alegra(text, uuid) y
-- ALTER TABLE precios_fuente_cuenta DROP COLUMN sombra_pendiente, sombra_cursor,
-- sombra_pendiente_desde, sombra_completa_at.
ALTER TABLE "precios_fuente_cuenta" ADD COLUMN "sombra_pendiente" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "precios_fuente_cuenta" ADD COLUMN "sombra_cursor" text;--> statement-breakpoint
ALTER TABLE "precios_fuente_cuenta" ADD COLUMN "sombra_pendiente_desde" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "precios_fuente_cuenta" ADD COLUMN "sombra_completa_at" timestamp with time zone;--> statement-breakpoint
-- Listas web activas de la cuenta sin vínculo (NULL = configuración completa).
CREATE OR REPLACE FUNCTION public.faltan_vinculos_alegra(p_tenant text, p_cuenta_id uuid)
RETURNS text
LANGUAGE sql STABLE AS $fn$
	SELECT string_agg(l.nombre, ', ' ORDER BY l.orden, l.nombre)
	FROM listas_precio_online l
	WHERE l.tenant_id = p_tenant AND l.activa
	  AND NOT EXISTS (
	    SELECT 1 FROM lista_precio_fuente_alegra v
	    WHERE v.tenant_id = p_tenant AND v.lista_id = l.id AND v.cuenta_id = p_cuenta_id
	  )
$fn$;
--> statement-breakpoint
-- Marca la sombra de la cuenta (o de todas las configuradas) para recalcular entera, por tramos,
-- desde el principio. No calcula nada. Mismo lock que los escritores de precios.
CREATE OR REPLACE FUNCTION public.marcar_sombra_pendiente(p_tenant text, p_cuenta_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE
	v_n integer;
BEGIN
	PERFORM pg_advisory_xact_lock(hashtext('precios_online:' || p_tenant));
	UPDATE precios_fuente_cuenta
	SET sombra_pendiente = true, sombra_cursor = NULL, sombra_pendiente_desde = now()
	WHERE tenant_id = p_tenant AND (p_cuenta_id IS NULL OR cuenta_id = p_cuenta_id);
	GET DIAGNOSTICS v_n = ROW_COUNT;
	RETURN v_n;
END
$fn$;
--> statement-breakpoint
-- Campañas de la sombra (misma entrada que `aplicar_campanias_online`, 0109) para un lote de ids.
-- Sin auto-join: se parte de las filas del lote. `p_ids` NULL = todo el tenant, por lotes de 1000.
CREATE OR REPLACE FUNCTION public.aplicar_campanias_precios_alegra(p_tenant text, p_ids text[] DEFAULT NULL, p_cuenta_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
-- Plan por llamada con los ids reales: con el plan genérico, `p_ids IS NULL OR x = ANY (p_ids)`
-- no usa índices y compara cada fila del tenant contra cada id del lote (28 000 x 1000).
SET plan_cache_mode = force_custom_plan AS $fn$
DECLARE
	v_act integer := 0;
	v_n integer;
	v_lote text[];
	v_ultimo text := '';
BEGIN
	PERFORM pg_advisory_xact_lock(hashtext('precios_online:' || p_tenant));

	IF p_ids IS NULL THEN
		IF NOT EXISTS (SELECT 1 FROM catalog_precios_web_alegra w WHERE w.tenant_id = p_tenant) THEN
			RETURN 0;
		END IF;
		LOOP
			SELECT array_agg(x.alegra_id ORDER BY x.alegra_id) INTO v_lote
			FROM (SELECT p.alegra_id FROM catalog_products p
			      WHERE p.tenant_id = p_tenant AND p.alegra_id > v_ultimo
			      ORDER BY p.alegra_id LIMIT 1000) x;
			EXIT WHEN v_lote IS NULL;
			v_act := v_act + aplicar_campanias_precios_alegra(p_tenant, v_lote, p_cuenta_id);
			v_ultimo := v_lote[array_length(v_lote, 1)];
		END LOOP;
		RETURN v_act;
	END IF;

	WITH calc AS MATERIALIZED (
		SELECT * FROM calcular_campanias_online(p_tenant, p_ids)
	), w AS MATERIALIZED (
		SELECT w0.ctid AS tid, w0.cuenta_id, w0.alegra_id, w0.precios_online, w0.campanias_online
		FROM catalog_precios_web_alegra w0
		WHERE w0.tenant_id = p_tenant AND w0.alegra_id = ANY (p_ids)
		  AND (p_cuenta_id IS NULL OR w0.cuenta_id = p_cuenta_id)
	), entradas AS (
		SELECT w.cuenta_id, cc.alegra_id, c.inicio,
		       jsonb_build_object(
		         'id', c.id, 'reglaId', cc.regla_id, 'inicio', c.inicio, 'fin', c.fin,
		         'pct', cc.pct, 'unidades', cc.unidades, 'minimo', r.minimo_unidades,
		         'precios', (
		           SELECT jsonb_agg(jsonb_build_object(
		                    'idPriceList', e->>'idPriceList',
		                    'price', round((e->>'price')::numeric * (100 - cc.pct) / 100, 2))
		                  ORDER BY ord)
		           FROM jsonb_array_elements(w.precios_online) WITH ORDINALITY AS x(e, ord)
		           WHERE (e->>'price')::numeric > 0
		         )
		       ) AS entrada
		FROM calc cc
		JOIN campanias c ON c.id = cc.campania_id
		JOIN campania_reglas r ON r.id = cc.regla_id
		JOIN w ON w.alegra_id = cc.alegra_id
		WHERE jsonb_typeof(w.precios_online) = 'array'
		  AND EXISTS (SELECT 1 FROM jsonb_array_elements(w.precios_online) e WHERE (e->>'price')::numeric > 0)
	), nuevo AS MATERIALIZED (
		SELECT en.cuenta_id, en.alegra_id, jsonb_agg(en.entrada ORDER BY en.inicio, en.entrada->>'id') AS lista
		FROM entradas en
		GROUP BY en.cuenta_id, en.alegra_id
	), destino AS (
		SELECT w.tid, n.lista
		FROM w
		LEFT JOIN nuevo n ON n.cuenta_id = w.cuenta_id AND n.alegra_id = w.alegra_id
		WHERE w.campanias_online IS DISTINCT FROM n.lista
	)
	-- Por ctid (leído en esta misma sentencia, bajo el lock): un acceso directo por fila. Un join
	-- por (tenant, cuenta, alegra_id) contra una tabla sin estadísticas recorría la cuenta entera
	-- por cada fila del lote.
	UPDATE catalog_precios_web_alegra t
	SET campanias_online = d.lista
	FROM destino d
	WHERE t.ctid = d.tid;
	GET DIAGNOSTICS v_n = ROW_COUNT;

	RETURN v_act + v_n;
END
$fn$;
--> statement-breakpoint
-- Representante de cada modelo EN LA CUENTA (mismo ORDER BY que catalogo-variantes-repo.ts, paso 2,
-- con el precio y `en_cuenta` de la sombra). Sólo los modelos de los productos del lote: ya no
-- recorre toda la cuenta. `p_ids` NULL = todo el tenant, por lotes de 1000.
CREATE OR REPLACE FUNCTION public.representantes_precios_alegra(p_tenant text, p_cuenta_id uuid, p_ids text[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
-- Plan por llamada con los ids reales: con el plan genérico, `p_ids IS NULL OR x = ANY (p_ids)`
-- no usa índices y compara cada fila del tenant contra cada id del lote (28 000 x 1000).
SET plan_cache_mode = force_custom_plan AS $fn$
DECLARE
	v_act integer := 0;
	v_n integer;
	v_lote text[];
	v_ultimo text := '';
	v_obj text[];
BEGIN
	PERFORM pg_advisory_xact_lock(hashtext('precios_online:' || p_tenant));

	IF p_ids IS NULL THEN
		LOOP
			SELECT array_agg(x.alegra_id ORDER BY x.alegra_id) INTO v_lote
			FROM (SELECT p.alegra_id FROM catalog_products p
			      WHERE p.tenant_id = p_tenant AND p.alegra_id > v_ultimo
			      ORDER BY p.alegra_id LIMIT 1000) x;
			EXIT WHEN v_lote IS NULL;
			v_act := v_act + representantes_precios_alegra(p_tenant, p_cuenta_id, v_lote);
			v_ultimo := v_lote[array_length(v_lote, 1)];
		END LOOP;
		RETURN v_act;
	END IF;

	-- Los productos del lote y todos los de sus modelos (un arreglo: el acceso a la sombra va por
	-- índice con `= ANY`, sin depender de sus estadísticas).
	SELECT array_agg(c.alegra_id) INTO v_obj
	FROM catalog_products c
	WHERE c.tenant_id = p_tenant
	  AND (c.alegra_id = ANY (p_ids)
	       OR c.grupo_id IN (SELECT DISTINCT p.grupo_id FROM catalog_products p
	                         WHERE p.tenant_id = p_tenant AND p.grupo_id IS NOT NULL AND p.alegra_id = ANY (p_ids)));
	IF v_obj IS NULL THEN
		RETURN v_act;
	END IF;

	WITH mx AS MATERIALIZED (
		SELECT w.ctid AS tid, w.alegra_id, w.en_cuenta, w.es_representante,
		       c.grupo_id, c.tipo, c.status, c.alegra_status, c.stock,
		       (SELECT max((e->>'price')::numeric)
		        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(w.precios_online) = 'array' THEN w.precios_online ELSE '[]'::jsonb END) e
		       ) AS precio_max
		FROM catalog_precios_web_alegra w
		JOIN catalog_products c ON c.tenant_id = p_tenant AND c.alegra_id = w.alegra_id
		WHERE w.tenant_id = p_tenant AND w.cuenta_id = p_cuenta_id AND w.alegra_id = ANY (v_obj)
	), rep AS MATERIALIZED (
		SELECT DISTINCT ON (x.grupo_id) x.grupo_id, x.alegra_id AS rep
		FROM mx x
		LEFT JOIN catalog_variantes_manuales m ON (m.tenant_id = p_tenant AND m.alegra_id = x.alegra_id)
		LEFT JOIN catalog_overlay ov ON (ov.tenant_id = p_tenant AND ov.alegra_id = x.alegra_id)
		WHERE x.grupo_id IS NOT NULL
		ORDER BY x.grupo_id,
		         coalesce(ov.oculta_en_tienda, false) ASC,
		         (x.en_cuenta AND x.status = 'active' AND x.tipo <> 'padre' AND coalesce(x.alegra_status, 'active') <> 'inactive'
		          AND coalesce(x.precio_max, 0) > 0) DESC,
		         (x.stock IS NULL OR x.stock > 0) DESC,
		         x.precio_max ASC NULLS LAST,
		         m.orden ASC NULLS LAST,
		         x.alegra_id ASC
	), destino AS (
		SELECT x.tid,
		       CASE WHEN x.grupo_id IS NOT NULL THEN coalesce(x.alegra_id = r.rep, false) ELSE x.tipo <> 'padre' END AS es_rep,
		       x.es_representante
		FROM mx x
		LEFT JOIN rep r ON r.grupo_id = x.grupo_id
	)
	UPDATE catalog_precios_web_alegra w
	SET es_representante = d.es_rep
	FROM destino d
	WHERE w.ctid = d.tid AND d.es_representante IS DISTINCT FROM d.es_rep;
	GET DIAGNOSTICS v_n = ROW_COUNT;

	RETURN v_act + v_n;
END
$fn$;
--> statement-breakpoint
-- El trabajo de UN lote de ids (no NULL) para las cuentas configuradas (o sólo `p_cuenta_id`):
-- precios, huérfanos del lote, campañas y representantes. Lo usan `aplicar_precios_alegra` y
-- `avanzar_sombra_precios_alegra`. Devuelve cuántas filas de la sombra escribió (altas + cambios).
CREATE OR REPLACE FUNCTION public.aplicar_precios_alegra_ids(p_tenant text, p_ids text[], p_cuenta_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
-- Plan por llamada con los ids reales: con el plan genérico, `p_ids IS NULL OR x = ANY (p_ids)`
-- no usa índices y compara cada fila del tenant contra cada id del lote (28 000 x 1000).
SET plan_cache_mode = force_custom_plan AS $fn$
DECLARE
	v_c record;
	v_falta text;
	v_alerta text;
	v_n integer;
	v_total integer := 0;
BEGIN
	IF p_ids IS NULL THEN
		RAISE EXCEPTION 'aplicar_precios_alegra_ids exige ids';
	END IF;
	PERFORM pg_advisory_xact_lock(hashtext('precios_online:' || p_tenant));

	FOR v_c IN
		SELECT f.cuenta_id, f.modo, a.nombre
		FROM precios_fuente_cuenta f
		JOIN alegra_cuentas a ON a.tenant_id = f.tenant_id AND a.id = f.cuenta_id
		WHERE f.tenant_id = p_tenant
		  AND (p_cuenta_id IS NULL OR f.cuenta_id = p_cuenta_id)
		  AND (a.principal OR a.activa)
		ORDER BY a.principal DESC, a.slug
	LOOP
		v_falta := faltan_vinculos_alegra(p_tenant, v_c.cuenta_id);
		IF v_falta IS NOT NULL AND v_c.modo = 'alegra' THEN
			-- Nunca materializar con datos parciales una cuenta que vende con estos precios.
			v_alerta := format('Falta indicar la lista de Alegra de %s para: %s. Los precios de esta tienda no se actualizan hasta completarlo.', v_c.nombre, v_falta);
			UPDATE precios_fuente_cuenta
			SET alerta = v_alerta, alerta_at = now()
			WHERE tenant_id = p_tenant AND cuenta_id = v_c.cuenta_id AND alerta IS DISTINCT FROM v_alerta;
			CONTINUE;
		END IF;

		UPDATE precios_fuente_cuenta
		SET alerta = NULL, alerta_at = NULL
		WHERE tenant_id = p_tenant AND cuenta_id = v_c.cuenta_id AND alerta IS NOT NULL;

		WITH src AS (
			SELECT * FROM precios_desde_alegra(p_tenant, v_c.cuenta_id, p_ids)
		), agg AS (
			SELECT s.alegra_id,
			       bool_and(s.en_cuenta) AS en_cuenta,
			       max(s.item_id_cuenta) AS item_id_cuenta,
			       max(s.motivo) AS motivo,
			       coalesce(jsonb_agg(jsonb_build_object('idPriceList', l.id, 'name', l.nombre, 'price', s.precio, 'main', l.es_referencia)
			                          ORDER BY l.orden, l.nombre) FILTER (WHERE s.precio IS NOT NULL AND NOT l.privada), '[]'::jsonb) AS publicos,
			       coalesce(jsonb_agg(jsonb_build_object('idPriceList', l.id, 'name', l.nombre, 'price', s.precio)
			                          ORDER BY l.orden, l.nombre) FILTER (WHERE s.precio IS NOT NULL AND l.privada), '[]'::jsonb) AS privados,
			       max(s.precio) FILTER (WHERE l.es_referencia) AS ref
			FROM src s
			LEFT JOIN listas_precio_online l ON l.id = s.lista_id
			GROUP BY s.alegra_id
		), fin AS (
			SELECT a.alegra_id, a.en_cuenta, a.item_id_cuenta,
			       CASE WHEN NOT a.en_cuenta THEN a.motivo WHEN a.ref IS NULL THEN 'sin_referencia' ELSE 'ok' END AS motivo,
			       CASE WHEN a.en_cuenta AND a.ref IS NOT NULL THEN a.publicos ELSE '[]'::jsonb END AS publicos,
			       CASE WHEN a.en_cuenta AND a.ref IS NOT NULL THEN a.privados ELSE '[]'::jsonb END AS privados,
			       CASE WHEN a.en_cuenta THEN a.ref END AS ref
			FROM agg a
		)
		INSERT INTO catalog_precios_web_alegra AS w
		  (tenant_id, cuenta_id, alegra_id, en_cuenta, item_id_cuenta, precios_online, precios_online_privados,
		   precio_online_ref, motivo, updated_at)
		SELECT p_tenant, v_c.cuenta_id, f.alegra_id, f.en_cuenta, f.item_id_cuenta, f.publicos, f.privados, f.ref, f.motivo, now()
		FROM fin f
		ON CONFLICT (tenant_id, cuenta_id, alegra_id) DO UPDATE SET
		  en_cuenta = excluded.en_cuenta,
		  item_id_cuenta = excluded.item_id_cuenta,
		  precios_online = excluded.precios_online,
		  precios_online_privados = excluded.precios_online_privados,
		  precio_online_ref = excluded.precio_online_ref,
		  motivo = excluded.motivo,
		  updated_at = excluded.updated_at
		WHERE w.en_cuenta IS DISTINCT FROM excluded.en_cuenta
		   OR w.item_id_cuenta IS DISTINCT FROM excluded.item_id_cuenta
		   OR w.precios_online IS DISTINCT FROM excluded.precios_online
		   OR w.precios_online_privados IS DISTINCT FROM excluded.precios_online_privados
		   OR w.precio_online_ref IS DISTINCT FROM excluded.precio_online_ref
		   OR w.motivo IS DISTINCT FROM excluded.motivo;
		GET DIAGNOSTICS v_n = ROW_COUNT;
		v_total := v_total + v_n;

		-- Huérfanos del lote: ids que ya no están en el catálogo del tenant.
		DELETE FROM catalog_precios_web_alegra w
		WHERE w.tenant_id = p_tenant AND w.cuenta_id = v_c.cuenta_id
		  AND w.alegra_id = ANY (p_ids)
		  AND NOT EXISTS (SELECT 1 FROM catalog_products p WHERE p.tenant_id = p_tenant AND p.alegra_id = w.alegra_id);

		PERFORM aplicar_campanias_precios_alegra(p_tenant, p_ids, v_c.cuenta_id);
		PERFORM representantes_precios_alegra(p_tenant, v_c.cuenta_id, p_ids);
	END LOOP;

	RETURN v_total;
END
$fn$;
--> statement-breakpoint
-- Misma firma que 0112. Con ids: el lote (partido de a 1000). Con `p_ids` NULL: TODA la cuenta (o
-- todas), lote por lote dentro de ESTA transacción, y deja la sombra completa (`sombra_pendiente =
-- false`). Ese camino sostiene el lock todo el recorrido: es para scripts y tests; la app usa
-- `marcar_sombra_pendiente` + `avanzar_sombra_precios_alegra`.
CREATE OR REPLACE FUNCTION public.aplicar_precios_alegra(p_tenant text, p_ids text[] DEFAULT NULL, p_cuenta_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
-- Plan por llamada con los ids reales: con el plan genérico, `p_ids IS NULL OR x = ANY (p_ids)`
-- no usa índices y compara cada fila del tenant contra cada id del lote (28 000 x 1000).
SET plan_cache_mode = force_custom_plan AS $fn$
DECLARE
	v_total integer := 0;
	v_lote text[];
	v_ultimo text := '';
	v_i integer := 1;
	v_c record;
BEGIN
	PERFORM pg_advisory_xact_lock(hashtext('precios_online:' || p_tenant));

	IF p_ids IS NOT NULL THEN
		WHILE v_i <= coalesce(array_length(p_ids, 1), 0) LOOP
			v_total := v_total + aplicar_precios_alegra_ids(p_tenant, p_ids[v_i : v_i + 999], p_cuenta_id);
			v_i := v_i + 1000;
		END LOOP;
		RETURN v_total;
	END IF;

	LOOP
		SELECT array_agg(x.alegra_id ORDER BY x.alegra_id) INTO v_lote
		FROM (SELECT p.alegra_id FROM catalog_products p
		      WHERE p.tenant_id = p_tenant AND p.alegra_id > v_ultimo
		      ORDER BY p.alegra_id LIMIT 1000) x;
		EXIT WHEN v_lote IS NULL;
		v_total := v_total + aplicar_precios_alegra_ids(p_tenant, v_lote, p_cuenta_id);
		v_ultimo := v_lote[array_length(v_lote, 1)];
	END LOOP;

	-- Cierre de cada cuenta recorrida: huérfanos y sombra completa. Una cuenta en `alegra` con la
	-- configuración incompleta no se escribió: queda pendiente (y con su alerta).
	FOR v_c IN
		SELECT f.cuenta_id, f.modo
		FROM precios_fuente_cuenta f
		JOIN alegra_cuentas a ON a.tenant_id = f.tenant_id AND a.id = f.cuenta_id
		WHERE f.tenant_id = p_tenant
		  AND (p_cuenta_id IS NULL OR f.cuenta_id = p_cuenta_id)
		  AND (a.principal OR a.activa)
	LOOP
		CONTINUE WHEN v_c.modo = 'alegra' AND faltan_vinculos_alegra(p_tenant, v_c.cuenta_id) IS NOT NULL;
		DELETE FROM catalog_precios_web_alegra w
		WHERE w.tenant_id = p_tenant AND w.cuenta_id = v_c.cuenta_id
		  AND NOT EXISTS (SELECT 1 FROM catalog_products p WHERE p.tenant_id = p_tenant AND p.alegra_id = w.alegra_id);
		UPDATE precios_fuente_cuenta
		SET sombra_pendiente = false, sombra_cursor = NULL, sombra_completa_at = now()
		WHERE tenant_id = p_tenant AND cuenta_id = v_c.cuenta_id;
	END LOOP;

	RETURN v_total;
END
$fn$;
--> statement-breakpoint
-- UN tramo del recálculo de la sombra de una cuenta: el próximo lote de `p_lote` ids (por orden de
-- alegra_id, desde `sombra_cursor`). Pensada para llamarse en una transacción corta por lote: el
-- lock se toma sólo durante el lote. Al recorrer el último lote borra los huérfanos y deja la
-- sombra completa. `pendiente` false = completa y vigente. Una cuenta en `alegra` con vínculos
-- faltantes no avanza (deja `alerta`). Cuenta sin fila, de otro tenant o inactiva => no pendiente.
CREATE OR REPLACE FUNCTION public.avanzar_sombra_precios_alegra(p_tenant text, p_cuenta_id uuid, p_lote integer DEFAULT 1000)
RETURNS TABLE (pendiente boolean, procesados integer, total integer, alerta text)
LANGUAGE plpgsql
-- Plan por llamada con los ids reales: con el plan genérico, `p_ids IS NULL OR x = ANY (p_ids)`
-- no usa índices y compara cada fila del tenant contra cada id del lote (28 000 x 1000).
SET plan_cache_mode = force_custom_plan AS $fn$
DECLARE
	v_f record;
	v_total integer;
	v_lote text[];
	v_falta text;
	v_alerta text;
	v_ultimo text;
	v_hay boolean;
BEGIN
	IF p_lote IS NULL OR p_lote < 1 OR p_lote > 5000 THEN
		RAISE EXCEPTION 'lote invalido: %', p_lote;
	END IF;
	PERFORM pg_advisory_xact_lock(hashtext('precios_online:' || p_tenant));

	SELECT f.modo, f.sombra_pendiente, f.sombra_cursor, f.alerta, a.nombre, (a.principal OR a.activa) AS vigente
	INTO v_f
	FROM precios_fuente_cuenta f
	JOIN alegra_cuentas a ON a.tenant_id = f.tenant_id AND a.id = f.cuenta_id
	WHERE f.tenant_id = p_tenant AND f.cuenta_id = p_cuenta_id
	FOR UPDATE OF f;

	v_hay := FOUND;

	SELECT count(*)::int INTO v_total FROM catalog_products p WHERE p.tenant_id = p_tenant;

	IF NOT v_hay OR NOT v_f.vigente THEN
		RETURN QUERY SELECT false, 0, v_total, NULL::text;
		RETURN;
	END IF;
	IF NOT v_f.sombra_pendiente THEN
		RETURN QUERY SELECT false, v_total, v_total, v_f.alerta;
		RETURN;
	END IF;

	v_falta := faltan_vinculos_alegra(p_tenant, p_cuenta_id);
	IF v_falta IS NOT NULL AND v_f.modo = 'alegra' THEN
		v_alerta := format('Falta indicar la lista de Alegra de %s para: %s. Los precios de esta tienda no se actualizan hasta completarlo.', v_f.nombre, v_falta);
		UPDATE precios_fuente_cuenta
		SET alerta = v_alerta, alerta_at = now()
		WHERE tenant_id = p_tenant AND cuenta_id = p_cuenta_id AND precios_fuente_cuenta.alerta IS DISTINCT FROM v_alerta;
		RETURN QUERY SELECT true,
		  (SELECT count(*)::int FROM catalog_products p WHERE p.tenant_id = p_tenant AND p.alegra_id <= coalesce(v_f.sombra_cursor, '')),
		  v_total, v_alerta;
		RETURN;
	END IF;

	SELECT array_agg(x.alegra_id ORDER BY x.alegra_id) INTO v_lote
	FROM (SELECT p.alegra_id FROM catalog_products p
	      WHERE p.tenant_id = p_tenant AND p.alegra_id > coalesce(v_f.sombra_cursor, '')
	      ORDER BY p.alegra_id LIMIT p_lote) x;

	IF v_lote IS NOT NULL THEN
		PERFORM aplicar_precios_alegra_ids(p_tenant, v_lote, p_cuenta_id);
		v_ultimo := v_lote[array_length(v_lote, 1)];
	END IF;

	IF v_lote IS NULL OR array_length(v_lote, 1) < p_lote THEN
		-- Último lote: huérfanos de toda la cuenta y sombra completa.
		DELETE FROM catalog_precios_web_alegra w
		WHERE w.tenant_id = p_tenant AND w.cuenta_id = p_cuenta_id
		  AND NOT EXISTS (SELECT 1 FROM catalog_products p WHERE p.tenant_id = p_tenant AND p.alegra_id = w.alegra_id);
		UPDATE precios_fuente_cuenta
		SET sombra_pendiente = false, sombra_cursor = NULL, sombra_completa_at = now()
		WHERE tenant_id = p_tenant AND cuenta_id = p_cuenta_id;
		RETURN QUERY SELECT false, v_total, v_total,
		  (SELECT f.alerta FROM precios_fuente_cuenta f WHERE f.tenant_id = p_tenant AND f.cuenta_id = p_cuenta_id);
		RETURN;
	END IF;

	UPDATE precios_fuente_cuenta
	SET sombra_cursor = v_ultimo
	WHERE tenant_id = p_tenant AND cuenta_id = p_cuenta_id;
	RETURN QUERY SELECT true,
	  (SELECT count(*)::int FROM catalog_products p WHERE p.tenant_id = p_tenant AND p.alegra_id <= v_ultimo),
	  v_total, NULL::text;
END
$fn$;
--> statement-breakpoint
-- Cuerpo de 0112 (= 0095 + sombra); sólo cambia el bloque de la sombra del final.
CREATE OR REPLACE FUNCTION public.aplicar_precios_online(p_tenant text, p_ids text[] DEFAULT NULL, p_modo text DEFAULT 'config')
RETURNS TABLE (actualizados integer, retenidos integer)
LANGUAGE plpgsql AS $fn$
DECLARE
	v_umbral numeric;
	v_ret integer := 0;
	v_act integer := 0;
BEGIN
	IF p_modo NOT IN ('config', 'costo') THEN
		RAISE EXCEPTION 'modo invalido: %', p_modo;
	END IF;
	-- Un solo escritor de precios por tenant a la vez (la vista previa, el aplicar, la sync y el webhook).
	PERFORM pg_advisory_xact_lock(hashtext('precios_online:' || p_tenant));

	IF p_modo = 'costo' THEN
		SELECT coalesce((SELECT c.umbral_retencion_pct FROM precios_online_config c WHERE c.tenant_id = p_tenant), 10)
		INTO v_umbral;

		-- to_regclass y no DROP ... IF EXISTS: éste emite un NOTICE en cada llamada (ruido en los logs).
		IF to_regclass('pg_temp._po_cand') IS NOT NULL THEN
			DROP TABLE _po_cand;
		END IF;
		CREATE TEMP TABLE _po_cand ON COMMIT DROP AS
		SELECT p.id, p.alegra_id, p.costo, p.costo_aplicado,
		       CASE
		         WHEN p.costo_aplicado IS NULL OR p.costo_aplicado <= 0 THEN false
		         WHEN p.costo IS NULL OR p.costo <= 0 THEN true
		         ELSE abs(p.costo - p.costo_aplicado) / p.costo_aplicado * 100 > v_umbral
		       END AS retener,
		       CASE
		         WHEN p.costo_aplicado IS NULL OR p.costo_aplicado <= 0 THEN NULL
		         WHEN p.costo IS NULL OR p.costo <= 0 THEN NULL
		         ELSE round(abs(p.costo - p.costo_aplicado) / p.costo_aplicado * 100, 2)
		       END AS variacion
		FROM catalog_products p
		WHERE p.tenant_id = p_tenant
		  AND (p_ids IS NULL OR p.alegra_id = ANY (p_ids))
		  AND p.costo IS DISTINCT FROM p.costo_aplicado;

		-- Retener: queda el precio vigente y el costo propuesto pendiente. Un costo ya rechazado no reabre.
		INSERT INTO precios_online_retenciones (tenant_id, alegra_id, costo_vigente, costo_propuesto, variacion_pct)
		SELECT p_tenant, c.alegra_id, c.costo_aplicado, c.costo, c.variacion
		FROM _po_cand c
		WHERE c.retener
		  AND NOT EXISTS (
		    SELECT 1 FROM precios_online_retenciones r
		    WHERE r.tenant_id = p_tenant AND r.alegra_id = c.alegra_id AND r.estado = 'rechazada'
		      AND r.costo_propuesto IS NOT DISTINCT FROM c.costo
		  )
		ON CONFLICT (tenant_id, alegra_id) WHERE estado = 'pendiente' DO UPDATE SET
		  costo_vigente = excluded.costo_vigente,
		  costo_propuesto = excluded.costo_propuesto,
		  variacion_pct = excluded.variacion_pct;
		GET DIAGNOSTICS v_ret = ROW_COUNT;

		-- Aplicar: el costo nuevo pasa a ser el vigente.
		UPDATE catalog_products p SET costo_aplicado = c.costo
		FROM _po_cand c WHERE p.id = c.id AND NOT c.retener;

		-- Un retenido cuyo costo volvió dentro del umbral (o al valor vigente) se resuelve solo.
		UPDATE precios_online_retenciones r SET estado = 'resuelta', resuelto_at = now(), resuelto_por = 'sistema'
		FROM catalog_products p
		WHERE r.tenant_id = p_tenant AND r.estado = 'pendiente'
		  AND p.tenant_id = p_tenant AND p.alegra_id = r.alegra_id
		  AND (p_ids IS NULL OR p.alegra_id = ANY (p_ids))
		  AND p.costo IS NOT DISTINCT FROM p.costo_aplicado;
	END IF;

	-- 0068: las listas PRIVADAS no entran a precios_online (lo lee shop_app por la vista pública):
	-- van a precios_online_privados, sin `main`. Un solo recálculo escribe las dos columnas.
	WITH nuevo AS (
		SELECT c.alegra_id,
		       coalesce(jsonb_agg(jsonb_build_object('idPriceList', c.lista_id, 'name', l.nombre, 'price', c.precio, 'main', l.es_referencia)
		                          ORDER BY l.orden, l.nombre) FILTER (WHERE c.precio IS NOT NULL AND NOT l.privada), '[]'::jsonb) AS lista,
		       coalesce(jsonb_agg(jsonb_build_object('idPriceList', c.lista_id, 'name', l.nombre, 'price', c.precio)
		                          ORDER BY l.orden, l.nombre) FILTER (WHERE c.precio IS NOT NULL AND l.privada), '[]'::jsonb) AS privadas,
		       max(c.precio) FILTER (WHERE l.es_referencia) AS ref
		FROM calcular_precios_online(p_tenant, p_ids) c
		JOIN listas_precio_online l ON l.id = c.lista_id
		GROUP BY c.alegra_id
	), destino AS (
		SELECT p0.id, coalesce(n.lista, '[]'::jsonb) AS lista, coalesce(n.privadas, '[]'::jsonb) AS privadas, n.ref
		FROM catalog_products p0
		LEFT JOIN nuevo n ON n.alegra_id = p0.alegra_id
		WHERE p0.tenant_id = p_tenant AND (p_ids IS NULL OR p0.alegra_id = ANY (p_ids))
	)
	UPDATE catalog_products p
	SET precios_online = d.lista, precios_online_privados = d.privadas, precio_online_ref = d.ref, precios_online_at = now()
	FROM destino d
	WHERE p.id = d.id AND (p.precios_online IS DISTINCT FROM d.lista
	                       OR p.precios_online_privados IS DISTINCT FROM d.privadas
	                       OR p.precio_online_ref IS DISTINCT FROM d.ref);
	GET DIAGNOSTICS v_act = ROW_COUNT;

	-- 0095: el precio de campaña depende del normal: se recalcula en el mismo paso (mismo lock).
	PERFORM aplicar_campanias_online(p_tenant, p_ids);

	-- 0112: los precios desde Alegra de cada cuenta configurada (sombra), con sus campañas y
	-- representantes. No toca las columnas del cálculo.
	-- 0114: con ids, esos ids (por lotes); sin ids (todo el tenant) sólo marca la sombra pendiente:
	-- la recalculan los tramos (`avanzar_sombra_precios_alegra`), nunca entera adentro de esta
	-- transacción.
	-- Aislado: un error de la sombra nunca cancela el cálculo que hoy se vende.
	BEGIN
		IF p_ids IS NULL THEN
			PERFORM marcar_sombra_pendiente(p_tenant);
		ELSE
			PERFORM aplicar_precios_alegra(p_tenant, p_ids);
		END IF;
	EXCEPTION WHEN OTHERS THEN
		RAISE WARNING 'sombra de precios desde Alegra fallo (tenant %): % %', p_tenant, SQLSTATE, SQLERRM;
	END;

	RETURN QUERY SELECT v_act, v_ret;
END
$fn$;
