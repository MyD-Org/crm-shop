import { describe, expect, it } from "vitest";
import { getTableConfig, getViewConfig, PgColumn, PgTable, PgView } from "drizzle-orm/pg-core";
import { is } from "drizzle-orm";
import * as crm from "./crm";
import contrato from "./__fixtures__/crm-contrato.json";

/**
 * Contrato de columnas CRM → Shop (DAT-2 de `portal-al-shop`).
 *
 * El Shop lee y escribe tablas de `public` cuyo DDL es de apps/admin. Lo que
 * declara `crm.ts` tiene que coincidir con `__fixtures__/crm-contrato.json`
 * (tabla → columna → tipo SQL). Del lado del CRM, un test de integración lee el
 * MISMO fixture y lo verifica contra la base migrada: si el CRM renombra o
 * cambia el tipo de una columna, falla uno de los dos, nombrando la columna.
 */

type Contrato = Record<string, Record<string, string>>;

/** `public.<tabla>` → { columna: tipo SQL } de todo lo que declara crm.ts. */
function contratoDeclarado(): Contrato {
  const out: Contrato = {};
  for (const valor of Object.values(crm)) {
    if (is(valor, PgTable)) {
      const cfg = getTableConfig(valor);
      out[`${cfg.schema ?? "public"}.${cfg.name}`] = Object.fromEntries(
        cfg.columns.map((c) => [c.name, c.getSQLType()]),
      );
    } else if (is(valor, PgView)) {
      const cfg = getViewConfig(valor);
      out[`${cfg.schema ?? "public"}.${cfg.name}`] = Object.fromEntries(
        Object.values(cfg.selectedFields)
          .filter((c): c is PgColumn => is(c, PgColumn))
          .map((c) => [c.name, c.getSQLType()]),
      );
    }
  }
  return out;
}

const esperado = contrato as Contrato;

describe("contrato de columnas del CRM (crm.ts ↔ crm-contrato.json)", () => {
  const declarado = contratoDeclarado();

  it("declara exactamente las tablas y vistas del contrato", () => {
    expect(Object.keys(declarado).sort()).toEqual(Object.keys(esperado).sort());
  });

  for (const [tabla, columnas] of Object.entries(esperado)) {
    it(`${tabla}: mismas columnas y tipos`, () => {
      const real = declarado[tabla] ?? {};
      for (const [columna, tipo] of Object.entries(columnas)) {
        expect(real[columna], `${tabla}.${columna}`).toBe(tipo);
      }
      for (const columna of Object.keys(real)) {
        expect(columnas[columna], `${tabla}.${columna} no está en el contrato`).toBeDefined();
      }
    });
  }

  it("el catálogo se lee POR CUENTA (0112 del CRM): sólo las vistas por cuenta, nunca las de antes", () => {
    expect(esperado["public.catalog_products_shop_cuenta"].cuenta).toBe("text");
    expect(esperado["public.catalog_products_shop_cuenta"].en_cuenta).toBe("boolean");
    expect(Object.keys(esperado["public.catalog_products_shop_cuenta"]).slice(-2)).toEqual(["cuenta", "en_cuenta"]);
    expect(Object.keys(esperado["public.catalog_products_shop_privados_cuenta"]).at(-1)).toBe("cuenta");
    // Las vistas sin cuenta mezclarían precios de otra tienda: el Shop ya no las declara.
    expect(esperado["public.catalog_products_shop"]).toBeUndefined();
    expect(esperado["public.catalog_products_shop_privados"]).toBeUndefined();
    // Las tablas del interruptor y la sombra (0111) no se conceden al Shop.
    for (const tabla of ["precios_fuente_cuenta", "lista_precio_fuente_alegra", "catalog_alegra_precios_cuenta", "catalog_precios_web_alegra"]) {
      expect(esperado[`public.${tabla}`], tabla).toBeUndefined();
    }
  });

  it("la vista del espejo no expone datos sensibles", () => {
    const vista = esperado["public.alegra_contacts_shop"];
    for (const prohibida of ["raw", "phones_norm", "seller_id"]) {
      expect(vista[prohibida], prohibida).toBeUndefined();
    }
  });

  it("la vista del espejo trae los teléfonos del contacto (0036 del CRM)", () => {
    const vista = esperado["public.alegra_contacts_shop"];
    expect(vista.phone_primary).toBe("text");
    expect(vista.phone_secondary).toBe("text");
    expect(vista.mobile).toBe("text");
  });

  it("la vista del espejo trae acceso_facturacion al final (0039 del CRM)", () => {
    const vista = esperado["public.alegra_contacts_shop"];
    expect(vista.acceso_facturacion).toBe("boolean");
    expect(Object.keys(vista).at(-1)).toBe("acceso_facturacion");
    // La excepción vive en una tabla del CRM que el Shop no lee: sólo la columna calculada.
    expect(esperado["public.contactos_acceso_facturacion"]).toBeUndefined();
  });

  it("la vista de catálogo trae el producto entero (0037) pero nunca `raw`", () => {
    const vista = esperado["public.catalog_products_shop_cuenta"];
    expect(Object.keys(vista)).toEqual([
      "tenant_id",
      "alegra_id",
      "stock",
      "precios_alegra",
      "activo",
      "alegra_leido_at",
      "name",
      "description",
      "code",
      "brand",
      "category_alegra_id",
      "iva_porcentaje",
      // 0083 (variantes-de-producto): el grupo ya resuelto, AL FINAL.
      "tipo",
      "grupo_id",
      "etiqueta",
      "es_representante",
      "overlay_alegra_id",
      // 0095 (campañas de precios).
      "campanias_online",
      // 0112 (precios-desde-listas-alegra): la cuenta de precios, AL FINAL.
      "cuenta",
      "en_cuenta",
    ]);
    for (const prohibida of ["raw", "images", "prices", "status", "alegra_status"]) {
      expect(vista[prohibida], prohibida).toBeUndefined();
    }
  });

  it("la vista de catálogo suma el grupo de variantes AL FINAL (0083 del CRM) y no abre su tabla manual", () => {
    const vista = esperado["public.catalog_products_shop_cuenta"];
    expect(Object.keys(vista).slice(-8, -3)).toEqual([
      "tipo",
      "grupo_id",
      "etiqueta",
      "es_representante",
      "overlay_alegra_id",
    ]);
    expect(vista.es_representante).toBe("boolean");
    expect(vista.overlay_alegra_id).toBe("text");
    // El Shop lee el grupo ya resuelto por la vista: la tabla de grupos manuales no se concede.
    expect(esperado["public.catalog_variantes_manuales"]).toBeUndefined();
  });

  it("las campañas (0095 del CRM): la columna al final de la vista y sólo la ventana, nunca las reglas", () => {
    expect(esperado["public.catalog_products_shop_cuenta"].campanias_online).toBe("jsonb");
    expect(Object.keys(esperado["public.campanias_shop"])).toEqual(["tenant_id", "id", "nombre", "etiqueta", "inicio", "fin", "hasta_agotar_stock", "tienda"]);
    expect(esperado["public.campanias_shop"].hasta_agotar_stock).toBe("boolean");
    expect(esperado["public.campanias_shop"].tienda).toBe("text");
    expect(esperado["public.campanias"]).toBeUndefined();
    expect(esperado["public.campania_reglas"]).toBeUndefined();
  });

  it("los cupones (0097 del CRM): la vista, en orden y sin datos internos; nunca las tablas", () => {
    expect(Object.keys(esperado["public.cupones_shop"])).toEqual([
      "tenant_id", "codigo_id", "codigo", "codigo_norm", "promocion_id", "nombre", "tipo", "pct",
      "envio_gratis", "provincias_envio", "inicio", "fin", "vence_en", "solo_primera_compra", "minimo",
      "medios", "formas", "permite_cuotas", "limite_canjes", "condiciones", "activa",
    ]);
    expect(esperado["public.cupon_promociones"]).toBeUndefined();
    expect(esperado["public.cupon_codigos"]).toBeUndefined();
  });

  it("la vista de categorías de Alegra trae sólo lo que usa el catálogo", () => {
    expect(Object.keys(esperado["public.catalog_categories_shop"])).toEqual([
      "tenant_id",
      "alegra_id",
      "name",
      "parent_alegra_id",
      "activo",
    ]);
  });

  it("de sucursales sólo se declaran las columnas concedidas por el GRANT (0041, 0051, 0054 y 0122 del CRM)", () => {
    expect(Object.keys(esperado["public.sucursales"])).toEqual([
      "tenant_id",
      "slug",
      "nombre",
      "direccion",
      "ciudad",
      "provincia",
      "whatsapp",
      "email_pedidos",
      "horario",
      "schedule",
      "schedule_exceptions",
      "acepta_retiro",
      "acepta_envio",
      "envio_ciudades",
      "orden",
      "activa",
      "predeterminada",
      "cp",
    ]);
    for (const prohibida of ["id", "maestra", "deposito_alegra_id", "created_at", "updated_at"]) {
      expect(esperado["public.sucursales"][prohibida], prohibida).toBeUndefined();
    }
  });

  it("del stock por sucursal sólo se declaran las columnas del GRANT (0042 del CRM)", () => {
    expect(Object.keys(esperado["public.catalog_stock_sucursal"])).toEqual([
      "tenant_id",
      "sucursal",
      "alegra_id",
      "stock",
      "leido_at",
    ]);
    // `item_id_cuenta` es el id del ítem en la cuenta de Alegra de la sucursal: no se concede.
    for (const prohibida of ["item_id_cuenta", "origen", "synced_at"]) {
      expect(esperado["public.catalog_stock_sucursal"][prohibida], prohibida).toBeUndefined();
    }
  });

  it("de tenants sólo se declaran las columnas del GRANT (0032, 0078, 0085, 0086 y 0100 del CRM)", () => {
    expect(Object.keys(esperado["public.tenants"]).sort()).toEqual(
      [
        "chat_empty_state",
        "chat_suggestions",
        "id",
        "name",
        "receipts_email",
        "shop_destinos_extra",
        "shop_marca",
        "shop_tema",
        "whatsapp_number",
      ],
    );
  });

  it("los precios de las listas privadas sólo llegan por su vista aparte (0068 del CRM)", () => {
    const publica = esperado["public.catalog_products_shop_cuenta"];
    expect(Object.keys(publica).filter((c) => /priva/i.test(c))).toEqual([]);
    expect(Object.keys(esperado["public.catalog_products_shop_privados_cuenta"]).sort()).toEqual(
      ["alegra_id", "cuenta", "lista_id", "precio", "tenant_id"],
    );
    // La tabla con la columna cruda de privados no se declara: shop_app no tiene SELECT.
    expect(esperado["public.catalog_products"]).toBeUndefined();
    expect(Object.keys(esperado["public.lista_precio_alegra_mapeo_shop"]).sort()).toEqual(
      ["alegra_account", "alegra_price_list_id", "lista_id", "tenant_id"],
    );
  });
});
