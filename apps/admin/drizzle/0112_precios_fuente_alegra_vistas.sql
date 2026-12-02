-- Precios web desde las listas de Alegra, por cuenta (change `precios-desde-listas-alegra`, E2).
-- Funciones que llenan la "sombra" (`catalog_precios_web_alegra`, 0111) y las dos vistas por cuenta
-- que leerá el Shop. NO cambia lo que se vende: nadie lee las vistas todavía y todas las cuentas
-- siguen en `calculo` (con todo en `calculo` la vista nueva filtrada por cuenta devuelve fila a fila
-- lo mismo que `catalog_products_shop`).
--
-- `when` del journal = 1795350000000: MAYOR que la 0111 (1795330000000) y MENOR que la 0110 del PR
-- #1038 (1795372800000, todavía sin aplicar en ninguna base). El migrador de drizzle sólo corre las
-- migraciones con `when` > max(created_at) de la base: un valor más alto haría que la 0110 se
-- saltee para siempre cuando se mergee.
--
--  - `precio_alegra_num(jsonb)`: precio de Alegra como número > 0 redondeado al centavo (o NULL).
--  - `precios_desde_alegra(tenant, cuenta, ids)`: sólo lectura. Por producto y lista web activa con
--    vínculo para esa cuenta, el precio de la lista de Alegra vinculada. Nunca usa precios de otra
--    cuenta: en la principal sólo `catalog_products.precios_alegra` de filas `cuenta_id IS NULL` (las
--    filas `mdp:` traen precios MDP con ids de lista reescritos a la principal: quedan fuera de
--    cuenta); en una secundaria, la fila propia o el par de `catalog_stock_sucursal` de sus
--    sucursales, exigiendo fila `active` en el espejo leída desde el inicio de la última corrida
--    completa OK de esa cuenta. Ambiguo (más de un ítem) / no visto / inactivo => fuera de cuenta.
--  - `aplicar_precios_alegra(tenant, ids, cuenta)`: escribe la sombra (una fila por producto del
--    tenant, también sin precio). Mismo advisory lock `precios_online:<tenant>` que el cálculo.
--    Falta la referencia => públicos y privados `[]`. Configuración incompleta (lista web activa sin
--    vínculo) con la cuenta en `alegra` => NO escribe esa cuenta y deja `alerta`; en `calculo` escribe
--    igual. Borra filas de productos que ya no existen. Después, campañas y representantes de la cuenta.
--  - `aplicar_campanias_precios_alegra(tenant, ids, cuenta)`: `campanias_online` de la sombra con la
--    MISMA entrada que `aplicar_campanias_online` (0109) sobre el precio público de cada cuenta.
--  - `representantes_precios_alegra(tenant, cuenta, ids)`: `es_representante` por cuenta, mismo ORDER
--    BY que src/lib/catalogo-variantes-repo.ts (paso 2) con el precio y `en_cuenta` de la cuenta.
--  - `aplicar_campanias_online`: cuerpo de 0109 + campañas de la sombra.
--  - `aplicar_precios_online`: cuerpo de 0095 + `aplicar_precios_alegra(tenant, ids)` al final.
--  - Vistas `catalog_products_shop_cuenta` (columnas de `catalog_products_shop` + `cuenta`,
--    `en_cuenta`) y `catalog_products_shop_privados_cuenta` (las de `catalog_products_shop_privados`
--    + `cuenta`). `cuenta` = 'principal' (implícita para todo tenant) o el slug de una secundaria
--    activa. Modo `calculo` (o sin fila) => columnas de hoy y `en_cuenta = true`; `alegra` => la
--    sombra de ESA cuenta (sin fila => el producto no aparece: nunca COALESCE a otra cuenta).
--  - GRANT SELECT de las dos vistas a `shop_app` (condicional). Las 4 tablas de 0111 siguen cerradas.
--
-- Drift que vive SOLO en SQL: las funciones, las vistas y los GRANTs (schema.ts no cambia).
--
-- Orden de aplicación: a mano en staging y prod ANTES de mergear. Después, correr una vez
-- `SELECT aplicar_precios_alegra('<tenant>')` (o cualquier recálculo) para poblar la sombra.
--
-- Reversa (en una migración nueva, sólo después de sacar el código que la usa):
--   DROP VIEW catalog_products_shop_privados_cuenta, catalog_products_shop_cuenta;
--   restaurar aplicar_precios_online con el cuerpo de 0095 y aplicar_campanias_online con el de 0109;
--   DROP FUNCTION aplicar_precios_alegra(text, text[], uuid), representantes_precios_alegra(text, uuid, text[]),
--     aplicar_campanias_precios_alegra(text, text[], uuid), precios_desde_alegra(text, uuid, text[]),
--     precio_alegra_num(jsonb).
CREATE OR REPLACE FUNCTION public.precio_alegra_num(p jsonb)
RETURNS numeric
LANGUAGE sql IMMUTABLE AS $fn$
	SELECT CASE
	  WHEN jsonb_typeof(p) = 'number' AND (p #>> '{}')::numeric > 0 THEN round((p #>> '{}')::numeric, 2)
	  WHEN jsonb_typeof(p) = 'string' AND btrim(p #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$' AND btrim(p #>> '{}')::numeric > 0
	    THEN round(btrim(p #>> '{}')::numeric, 2)
	END
$fn$;
--> statement-breakpoint
-- Una fila por (producto, lista web activa vinculada a la cuenta); sin listas vinculadas, una fila con
-- lista_id NULL. `precio` NULL = esa lista no entra (sin precio, <= 0, lista de Alegra inexistente en
-- el ítem, o producto fuera de cuenta). `motivo` sólo para fuera de cuenta. Cuenta de otro tenant o
-- inexistente => 0 filas.
CREATE OR REPLACE FUNCTION public.precios_desde_alegra(p_tenant text, p_cuenta_id uuid, p_ids text[] DEFAULT NULL)
RETURNS TABLE (alegra_id text, lista_id uuid, precio numeric, en_cuenta boolean, item_id_cuenta text, motivo text)
LANGUAGE sql STABLE AS $fn$
	WITH cuenta AS (
		SELECT a.id, a.principal FROM alegra_cuentas a WHERE a.tenant_id = p_tenant AND a.id = p_cuenta_id
	),
	-- Inicio de la última corrida COMPLETA y OK de la cuenta (sólo cuenta para una secundaria).
	ultima AS (
		SELECT max(l.started_at) AS desde
		FROM catalog_sync_log l
		WHERE l.tenant_id = p_tenant AND l.cuenta_id = p_cuenta_id AND l.status = 'ok'
	),
	prod AS (
		SELECT p.alegra_id, p.cuenta_id, p.alegra_id_cuenta, p.precios_alegra
		FROM catalog_products p
		WHERE p.tenant_id = p_tenant AND (p_ids IS NULL OR p.alegra_id = ANY (p_ids))
	),
	-- Secundaria: el ítem de la cuenta de cada producto. Fila propia de la cuenta (su id en la
	-- cuenta) o par de stock de las sucursales de la cuenta (sólo productos de la principal).
	cand AS (
		SELECT pr.alegra_id,
		       coalesce(pr.alegra_id_cuenta, substr(pr.alegra_id, strpos(pr.alegra_id, ':') + 1)) AS item
		FROM prod pr JOIN cuenta c ON NOT c.principal AND pr.cuenta_id = c.id
		UNION
		SELECT css.alegra_id, css.item_id_cuenta
		FROM catalog_stock_sucursal css
		JOIN sucursales s ON s.tenant_id = css.tenant_id AND s.slug = css.sucursal
		JOIN cuenta c ON NOT c.principal AND s.cuenta_alegra_id = c.id
		JOIN prod pr ON pr.alegra_id = css.alegra_id AND pr.cuenta_id IS NULL
		WHERE css.tenant_id = p_tenant AND css.item_id_cuenta IS NOT NULL
	),
	item AS (
		SELECT x.alegra_id, min(x.item) AS item, count(DISTINCT x.item) AS n
		FROM cand x
		GROUP BY x.alegra_id
	),
	estado AS (
		SELECT pr.alegra_id,
		       CASE
		         WHEN c.principal THEN pr.cuenta_id IS NULL
		         ELSE coalesce(i.n = 1 AND e.estado = 'active' AND u.desde IS NOT NULL AND e.leido_at >= u.desde, false)
		       END AS en_cuenta,
		       CASE
		         WHEN c.principal THEN CASE WHEN pr.cuenta_id IS NULL THEN coalesce(pr.alegra_id_cuenta, pr.alegra_id) END
		         WHEN i.n = 1 THEN i.item
		       END AS item_id_cuenta,
		       CASE
		         WHEN c.principal THEN CASE WHEN pr.cuenta_id IS NOT NULL THEN 'fuera_de_cuenta' END
		         WHEN i.n IS NULL THEN 'fuera_de_cuenta'
		         WHEN i.n > 1 THEN 'par_ambiguo'
		         WHEN e.item_id IS NULL THEN 'fuera_de_cuenta'
		         WHEN e.estado <> 'active' THEN 'item_inactivo'
		         WHEN u.desde IS NULL OR e.leido_at < u.desde THEN 'fuera_de_cuenta'
		       END AS motivo,
		       CASE WHEN c.principal THEN pr.precios_alegra ELSE e.precios END AS fuente
		FROM prod pr
		CROSS JOIN cuenta c
		CROSS JOIN ultima u
		LEFT JOIN item i ON i.alegra_id = pr.alegra_id
		LEFT JOIN catalog_alegra_precios_cuenta e
		  ON e.tenant_id = p_tenant AND e.cuenta_id = c.id AND i.n = 1 AND e.item_id = i.item
	),
	listas AS (
		SELECT l.id, v.alegra_price_list_id
		FROM listas_precio_online l
		JOIN lista_precio_fuente_alegra v ON v.tenant_id = l.tenant_id AND v.lista_id = l.id AND v.cuenta_id = p_cuenta_id
		WHERE l.tenant_id = p_tenant AND l.activa
	)
	SELECT es.alegra_id,
	       l.id AS lista_id,
	       CASE WHEN es.en_cuenta AND l.id IS NOT NULL THEN (
	         SELECT precio_alegra_num(x.e->'price')
	         FROM jsonb_array_elements(CASE WHEN jsonb_typeof(es.fuente) = 'array' THEN es.fuente ELSE '[]'::jsonb END)
	              WITH ORDINALITY AS x(e, ord)
	         WHERE x.e->>'idPriceList' = l.alegra_price_list_id
	         ORDER BY x.ord
	         LIMIT 1
	       ) END AS precio,
	       es.en_cuenta,
	       es.item_id_cuenta,
	       es.motivo
	FROM estado es
	LEFT JOIN listas l ON true
$fn$;
--> statement-breakpoint
-- Campañas de la sombra: la MISMA entrada de `aplicar_campanias_online` (0109) sobre el precio
-- público guardado de cada cuenta. Reglas, vigencia y cupos son del tenant. `p_cuenta_id` NULL =
-- todas las cuentas con sombra.
CREATE OR REPLACE FUNCTION public.aplicar_campanias_precios_alegra(p_tenant text, p_ids text[] DEFAULT NULL, p_cuenta_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE
	v_act integer := 0;
BEGIN
	PERFORM pg_advisory_xact_lock(hashtext('precios_online:' || p_tenant));

	WITH calc AS (
		SELECT * FROM calcular_campanias_online(p_tenant, p_ids)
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
		JOIN catalog_precios_web_alegra w
		  ON w.tenant_id = p_tenant AND w.alegra_id = cc.alegra_id AND (p_cuenta_id IS NULL OR w.cuenta_id = p_cuenta_id)
		WHERE jsonb_typeof(w.precios_online) = 'array'
		  AND EXISTS (SELECT 1 FROM jsonb_array_elements(w.precios_online) e WHERE (e->>'price')::numeric > 0)
	), nuevo AS (
		SELECT en.cuenta_id, en.alegra_id, jsonb_agg(en.entrada ORDER BY en.inicio, en.entrada->>'id') AS lista
		FROM entradas en
		GROUP BY en.cuenta_id, en.alegra_id
	), destino AS (
		SELECT w0.cuenta_id, w0.alegra_id, n.lista
		FROM catalog_precios_web_alegra w0
		LEFT JOIN nuevo n ON n.cuenta_id = w0.cuenta_id AND n.alegra_id = w0.alegra_id
		WHERE w0.tenant_id = p_tenant
		  AND (p_cuenta_id IS NULL OR w0.cuenta_id = p_cuenta_id)
		  AND (p_ids IS NULL OR w0.alegra_id = ANY (p_ids))
	)
	UPDATE catalog_precios_web_alegra w
	SET campanias_online = d.lista
	FROM destino d
	WHERE w.tenant_id = p_tenant AND w.cuenta_id = d.cuenta_id AND w.alegra_id = d.alegra_id
	  AND w.campanias_online IS DISTINCT FROM d.lista;
	GET DIAGNOSTICS v_act = ROW_COUNT;

	RETURN v_act;
END
$fn$;
--> statement-breakpoint
-- Representante de cada modelo EN LA CUENTA: mismo ORDER BY que catalogo-variantes-repo.ts (paso 2)
-- pero "vendible" exige `en_cuenta` y el precio es el de la sombra. Los grupos salen de
-- `catalog_products`. Sin grupo: representante = no es padre (como el paso 3). `p_ids` acota a los
-- modelos de esos productos.
CREATE OR REPLACE FUNCTION public.representantes_precios_alegra(p_tenant text, p_cuenta_id uuid, p_ids text[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE
	v_act integer := 0;
BEGIN
	PERFORM pg_advisory_xact_lock(hashtext('precios_online:' || p_tenant));

	WITH grupos AS (
		SELECT DISTINCT p.grupo_id
		FROM catalog_products p
		WHERE p.tenant_id = p_tenant AND p.grupo_id IS NOT NULL AND (p_ids IS NULL OR p.alegra_id = ANY (p_ids))
	), maximo AS (
		SELECT w.alegra_id, w.en_cuenta,
		       (SELECT max((e->>'price')::numeric)
		        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(w.precios_online) = 'array' THEN w.precios_online ELSE '[]'::jsonb END) e
		       ) AS precio_max
		FROM catalog_precios_web_alegra w
		WHERE w.tenant_id = p_tenant AND w.cuenta_id = p_cuenta_id
	), rep AS (
		SELECT DISTINCT ON (c.grupo_id) c.grupo_id, c.alegra_id AS rep
		FROM catalog_products c
		JOIN maximo mx ON mx.alegra_id = c.alegra_id
		LEFT JOIN catalog_variantes_manuales m ON (m.tenant_id = c.tenant_id AND m.alegra_id = c.alegra_id)
		LEFT JOIN catalog_overlay ov ON (ov.tenant_id = c.tenant_id AND ov.alegra_id = c.alegra_id)
		WHERE c.tenant_id = p_tenant AND c.grupo_id IN (SELECT g.grupo_id FROM grupos g)
		ORDER BY c.grupo_id,
		         coalesce(ov.oculta_en_tienda, false) ASC,
		         (mx.en_cuenta AND c.status = 'active' AND c.tipo <> 'padre' AND coalesce(c.alegra_status, 'active') <> 'inactive'
		          AND coalesce(mx.precio_max, 0) > 0) DESC,
		         (c.stock IS NULL OR c.stock > 0) DESC,
		         mx.precio_max ASC NULLS LAST,
		         m.orden ASC NULLS LAST,
		         c.alegra_id ASC
	), destino AS (
		SELECT w.alegra_id,
		       CASE WHEN c.grupo_id IS NOT NULL THEN coalesce(c.alegra_id = r.rep, false) ELSE c.tipo <> 'padre' END AS es_rep
		FROM catalog_precios_web_alegra w
		JOIN catalog_products c ON c.tenant_id = w.tenant_id AND c.alegra_id = w.alegra_id
		LEFT JOIN rep r ON r.grupo_id = c.grupo_id
		WHERE w.tenant_id = p_tenant AND w.cuenta_id = p_cuenta_id
		  AND (p_ids IS NULL OR w.alegra_id = ANY (p_ids) OR c.grupo_id IN (SELECT g.grupo_id FROM grupos g))
	)
	UPDATE catalog_precios_web_alegra w
	SET es_representante = d.es_rep
	FROM destino d
	WHERE w.tenant_id = p_tenant AND w.cuenta_id = p_cuenta_id AND w.alegra_id = d.alegra_id
	  AND w.es_representante IS DISTINCT FROM d.es_rep;
	GET DIAGNOSTICS v_act = ROW_COUNT;

	RETURN v_act;
END
$fn$;
--> statement-breakpoint
-- Materializa la sombra de las cuentas con fila en `precios_fuente_cuenta` (o sólo `p_cuenta_id`).
-- Devuelve cuántas filas de la sombra escribió (altas + cambios).
CREATE OR REPLACE FUNCTION public.aplicar_precios_alegra(p_tenant text, p_ids text[] DEFAULT NULL, p_cuenta_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE
	v_c record;
	v_falta text;
	v_alerta text;
	v_n integer;
	v_total integer := 0;
BEGIN
	-- El mismo lock que el cálculo (aplicar_precios_online): un solo escritor de precios por tenant.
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
		-- Configuración: cada lista web activa (pública o privada, la referencia incluida) necesita su
		-- vínculo en esta cuenta.
		SELECT string_agg(l.nombre, ', ' ORDER BY l.orden, l.nombre)
		INTO v_falta
		FROM listas_precio_online l
		WHERE l.tenant_id = p_tenant AND l.activa
		  AND NOT EXISTS (
		    SELECT 1 FROM lista_precio_fuente_alegra v
		    WHERE v.tenant_id = p_tenant AND v.lista_id = l.id AND v.cuenta_id = v_c.cuenta_id
		  );

		IF v_falta IS NOT NULL AND v_c.modo = 'alegra' THEN
			-- Nunca materializar con datos parciales una cuenta que vende con estos precios: quedan los
			-- últimos guardados de ESTA cuenta y la alerta en Listas.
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

		-- Huérfanos: filas de productos que ya no están en el catálogo del tenant.
		DELETE FROM catalog_precios_web_alegra w
		WHERE w.tenant_id = p_tenant AND w.cuenta_id = v_c.cuenta_id
		  AND (p_ids IS NULL OR w.alegra_id = ANY (p_ids))
		  AND NOT EXISTS (SELECT 1 FROM catalog_products p WHERE p.tenant_id = p_tenant AND p.alegra_id = w.alegra_id);

		PERFORM aplicar_campanias_precios_alegra(p_tenant, p_ids, v_c.cuenta_id);
		PERFORM representantes_precios_alegra(p_tenant, v_c.cuenta_id, p_ids);
	END LOOP;

	RETURN v_total;
END
$fn$;
--> statement-breakpoint
-- Cuerpo de 0109 + las campañas de la sombra (las llamadas sueltas desde campanias-repo y
-- campanias-recalculo quedan cubiertas). El resultado sigue contando sólo `catalog_products`.
CREATE OR REPLACE FUNCTION public.aplicar_campanias_online(p_tenant text, p_ids text[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE
	v_act integer := 0;
BEGIN
	PERFORM pg_advisory_xact_lock(hashtext('precios_online:' || p_tenant));

	WITH calc AS (
		SELECT * FROM calcular_campanias_online(p_tenant, p_ids)
	), entradas AS (
		SELECT cc.alegra_id, c.inicio,
		       jsonb_build_object(
		         'id', c.id, 'reglaId', cc.regla_id, 'inicio', c.inicio, 'fin', c.fin,
		         'pct', cc.pct, 'unidades', cc.unidades, 'minimo', r.minimo_unidades,
		         'precios', (
		           SELECT jsonb_agg(jsonb_build_object(
		                    'idPriceList', e->>'idPriceList',
		                    'price', round((e->>'price')::numeric * (100 - cc.pct) / 100, 2))
		                  ORDER BY ord)
		           FROM jsonb_array_elements(p.precios_online) WITH ORDINALITY AS x(e, ord)
		           WHERE (e->>'price')::numeric > 0
		         )
		       ) AS entrada
		FROM calc cc
		JOIN campanias c ON c.id = cc.campania_id
		JOIN campania_reglas r ON r.id = cc.regla_id
		JOIN catalog_products p ON p.tenant_id = p_tenant AND p.alegra_id = cc.alegra_id
		WHERE jsonb_typeof(p.precios_online) = 'array'
		  AND EXISTS (SELECT 1 FROM jsonb_array_elements(p.precios_online) e WHERE (e->>'price')::numeric > 0)
	), nuevo AS (
		SELECT en.alegra_id, jsonb_agg(en.entrada ORDER BY en.inicio, en.entrada->>'id') AS lista
		FROM entradas en
		GROUP BY en.alegra_id
	), destino AS (
		SELECT p0.id, n.lista
		FROM catalog_products p0
		LEFT JOIN nuevo n ON n.alegra_id = p0.alegra_id
		WHERE p0.tenant_id = p_tenant AND (p_ids IS NULL OR p0.alegra_id = ANY (p_ids))
	)
	UPDATE catalog_products p
	SET campanias_online = d.lista
	FROM destino d
	WHERE p.id = d.id AND p.campanias_online IS DISTINCT FROM d.lista;
	GET DIAGNOSTICS v_act = ROW_COUNT;

	-- 0112: las mismas campañas sobre los precios desde Alegra de cada cuenta (la sombra).
	-- Aislado: un error de la sombra nunca cancela el cálculo que hoy se vende.
	BEGIN
		PERFORM aplicar_campanias_precios_alegra(p_tenant, p_ids);
	EXCEPTION WHEN OTHERS THEN
		RAISE WARNING 'sombra de precios desde Alegra fallo (tenant %): % %', p_tenant, SQLSTATE, SQLERRM;
	END;

	RETURN v_act;
END
$fn$;
--> statement-breakpoint
-- Cuerpo de 0095 + la sombra al final: sync, webhook, barrido, cambios de listas/condiciones/
-- referencia y scripts la refrescan sin cableado nuevo. El cálculo no cambia.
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
	-- Aislado: un error de la sombra nunca cancela el cálculo que hoy se vende.
	BEGIN
		PERFORM aplicar_precios_alegra(p_tenant, p_ids);
	EXCEPTION WHEN OTHERS THEN
		RAISE WARNING 'sombra de precios desde Alegra fallo (tenant %): % %', p_tenant, SQLSTATE, SQLERRM;
	END;

	RETURN QUERY SELECT v_act, v_ret;
END
$fn$;
--> statement-breakpoint
-- Lo que leerá el Shop: tenant + cuenta del despliegue. `cuenta` = 'principal' para la cuenta
-- principal de cada tenant (exista o no su fila en alegra_cuentas) o el slug de una secundaria
-- activa. Sin fila de modo = `calculo`.
CREATE VIEW "public"."catalog_products_shop_cuenta" AS
WITH cuentas AS (
	SELECT t.id AS tenant_id, 'principal'::text AS cuenta, pa.id AS cuenta_id, coalesce(f.modo, 'calculo') AS modo
	FROM "public"."tenants" t
	LEFT JOIN "public"."alegra_cuentas" pa ON pa.tenant_id = t.id AND pa.principal
	LEFT JOIN "public"."precios_fuente_cuenta" f ON f.tenant_id = t.id AND f.cuenta_id = pa.id
	UNION ALL
	SELECT a.tenant_id, a.slug, a.id, coalesce(f.modo, 'calculo')
	FROM "public"."alegra_cuentas" a
	LEFT JOIN "public"."precios_fuente_cuenta" f ON f.tenant_id = a.tenant_id AND f.cuenta_id = a.id
	WHERE NOT a.principal AND a.activa AND a.slug <> 'principal'
)
-- Rama cálculo: exactamente las columnas de catalog_products_shop.
SELECT cp.tenant_id,
       cp.alegra_id,
       cp.stock,
       cp.precios_online AS precios_alegra,
       (cp.status = 'active' AND coalesce(cp.alegra_status, 'active') <> 'inactive' AND cp.tipo <> 'padre') AS activo,
       cp.alegra_leido_at,
       cp.name,
       cp.description,
       cp.code,
       cp.brand,
       cp.category_alegra_id,
       cp.iva_porcentaje,
       cp.tipo,
       cp.grupo_id,
       cp.etiqueta,
       cp.es_representante,
       coalesce(cp.grupo_id, cp.alegra_id) AS overlay_alegra_id,
       cp.campanias_online,
       c.cuenta,
       true AS en_cuenta
FROM "public"."catalog_products" cp
JOIN cuentas c ON c.tenant_id = cp.tenant_id AND c.modo = 'calculo'
UNION ALL
-- Rama alegra: precio, campañas y representante de la sombra de ESA cuenta.
SELECT cp.tenant_id,
       cp.alegra_id,
       cp.stock,
       w.precios_online AS precios_alegra,
       (cp.status = 'active' AND coalesce(cp.alegra_status, 'active') <> 'inactive' AND cp.tipo <> 'padre') AS activo,
       cp.alegra_leido_at,
       cp.name,
       cp.description,
       cp.code,
       cp.brand,
       cp.category_alegra_id,
       cp.iva_porcentaje,
       cp.tipo,
       cp.grupo_id,
       cp.etiqueta,
       w.es_representante,
       coalesce(cp.grupo_id, cp.alegra_id) AS overlay_alegra_id,
       w.campanias_online,
       c.cuenta,
       w.en_cuenta
FROM cuentas c
JOIN "public"."catalog_precios_web_alegra" w ON w.tenant_id = c.tenant_id AND w.cuenta_id = c.cuenta_id AND c.modo = 'alegra'
JOIN "public"."catalog_products" cp ON cp.tenant_id = w.tenant_id AND cp.alegra_id = w.alegra_id;
--> statement-breakpoint
-- Análoga de catalog_products_shop_privados (0068) + cuenta.
CREATE VIEW "public"."catalog_products_shop_privados_cuenta" AS
WITH cuentas AS (
	SELECT t.id AS tenant_id, 'principal'::text AS cuenta, pa.id AS cuenta_id, coalesce(f.modo, 'calculo') AS modo
	FROM "public"."tenants" t
	LEFT JOIN "public"."alegra_cuentas" pa ON pa.tenant_id = t.id AND pa.principal
	LEFT JOIN "public"."precios_fuente_cuenta" f ON f.tenant_id = t.id AND f.cuenta_id = pa.id
	UNION ALL
	SELECT a.tenant_id, a.slug, a.id, coalesce(f.modo, 'calculo')
	FROM "public"."alegra_cuentas" a
	LEFT JOIN "public"."precios_fuente_cuenta" f ON f.tenant_id = a.tenant_id AND f.cuenta_id = a.id
	WHERE NOT a.principal AND a.activa AND a.slug <> 'principal'
)
SELECT p.tenant_id,
       p.alegra_id,
       (e->>'idPriceList')::uuid AS lista_id,
       (e->>'price')::numeric AS precio,
       c.cuenta
FROM "public"."catalog_products" p
JOIN cuentas c ON c.tenant_id = p.tenant_id AND c.modo = 'calculo'
CROSS JOIN LATERAL jsonb_array_elements(p.precios_online_privados) e
WHERE p.status = 'active' AND coalesce(p.alegra_status, 'active') <> 'inactive'
UNION ALL
SELECT p.tenant_id,
       p.alegra_id,
       (e->>'idPriceList')::uuid AS lista_id,
       (e->>'price')::numeric AS precio,
       c.cuenta
FROM cuentas c
JOIN "public"."catalog_precios_web_alegra" w ON w.tenant_id = c.tenant_id AND w.cuenta_id = c.cuenta_id AND c.modo = 'alegra'
JOIN "public"."catalog_products" p ON p.tenant_id = w.tenant_id AND p.alegra_id = w.alegra_id
CROSS JOIN LATERAL jsonb_array_elements(w.precios_online_privados) e
WHERE p.status = 'active' AND coalesce(p.alegra_status, 'active') <> 'inactive';
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_app') THEN
    GRANT USAGE ON SCHEMA public TO shop_app;
    GRANT SELECT ON "public"."catalog_products_shop_cuenta" TO shop_app;
    GRANT SELECT ON "public"."catalog_products_shop_privados_cuenta" TO shop_app;
  END IF;
END $$;
