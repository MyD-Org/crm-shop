import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dbGrabadora } from "@/db/__fixtures__/db-grabadora";

/**
 * `cotizar`: una sola consulta a la vista del CRM (`catalog_products_shop_cuenta`) y
 * ninguna llamada a Alegra.
 */

const getItem = vi.fn();
vi.mock("./alegra", async (orig) => ({
  ...(await orig<typeof import("./alegra")>()),
  getItem: (...a: unknown[]) => getItem(...a),
}));

// Fila en el orden del select de `leerEspejo`: alegraId, name, code, brand,
// prices, stock, ivaPorcentaje, status, categoryName (y, al final, las columnas opcionales:
// mostrarMarca, etiqueta/grupoId con `agrupar`, modalidadId con modalidades activas).
type Fila = [string, string, string | null, string | null, unknown, string | null, string | null, string, string | null, ...unknown[]];
let filas: Fila[] = [];
let grabadora = dbGrabadora(() => filas);
vi.mock("@/db", () => ({ getDb: () => grabadora.db }));

const preciosPrivados = vi.fn();
vi.mock("./precios-privados-repo", () => ({ preciosPrivados: (...a: unknown[]) => preciosPrivados(...a) }));

import { modalidadesActivas } from "@/lib/venta-sin-stock-repo";
import { cotizar } from "./cotizacion";

const precios = [
  { idPriceList: "1", name: "General", price: 1000, main: true },
  { idPriceList: "7", name: "Mayorista", price: 800, main: false },
];

beforeEach(() => {
  vi.stubEnv("SHOP_TENANT_ID", "tenant-test");
  getItem.mockReset();
  preciosPrivados.mockReset();
  filas = [];
  grabadora = dbGrabadora(() => filas);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("cotizar", () => {
  it("una consulta con todos los ids y 0 llamadas a Alegra", async () => {
    filas = [
      ["10", "COD-10", "R10", "Marca X", precios, "5", "21.00", "active", "Cat"],
      ["20", "COD-20", null, null, precios, null, "10.50", "active", "Cat B"],
    ];
    const c = await cotizar(
      [{ id: "10", qty: 2 }, { id: "20", qty: 1 }],
    );

    expect(getItem).not.toHaveBeenCalled();
    expect(grabadora.consultas).toHaveLength(1);
    expect(grabadora.consultas[0].sql).toContain('from "public"."catalog_products_shop_cuenta"');
    expect(grabadora.consultas[0].sql).not.toContain('"shop"."catalog_products"');
    // El stock que se cotiza es el disponible: descuenta lo reservado por otros pedidos.
    expect(grabadora.consultas[0].sql).toMatch(
      /left join "shop"\."stock_reservado" on \("stock_reservado"\."alegra_item_id" = "catalog_products_shop_cuenta"\."alegra_id" and "stock_reservado"\."tenant_id" = \$\d+\)/,
    );
    expect(grabadora.consultas[0].sql).toContain('coalesce("stock_reservado"."qty", 0)');

    expect(c.lineas[0]).toMatchObject({ id: "10", code: "R10", brand: "Marca X", precioUnitario: 1000, subtotal: 2000, iva: 420, stockDisponible: 5 });
    // Sin marca cae a la categoría; stock null = no inventariable.
    expect(c.lineas[1]).toMatchObject({ brand: "Cat B", ivaPorcentaje: 10.5, iva: 105, stockDisponible: null });
    expect(c).toMatchObject({ subtotal: 3000, iva: 525, total: 3525, hayProblemas: false });
  });

  it("con lista privada cotiza a su precio neto, lo lee UNA vez y marca listaPrivada", async () => {
    filas = [
      ["10", "COD-10", null, null, precios, "5", "21", "active", null],
      ["20", "COD-20", null, null, precios, "5", "21", "active", null],
    ];
    preciosPrivados.mockResolvedValue(new Map([["10", 1300], ["20", null]]));
    const c = await cotizar([{ id: "10", qty: 1 }, { id: "20", qty: 1 }], { idListaPrivada: "lista-privada-a" });
    expect(preciosPrivados).toHaveBeenCalledTimes(1);
    expect(preciosPrivados).toHaveBeenCalledWith("lista-privada-a", ["10", "20"]);
    // Mayor que el público: se muestra igual. Sin precio: Consulte, y bloquea.
    expect(c.lineas[0]).toMatchObject({ precioUnitario: 1300, subtotal: 1300 });
    expect(c.lineas[1]).toMatchObject({ problema: "sin_precio", sinPrecio: true });
    expect(c.hayProblemas).toBe(true);
    expect(c.listaPrivada).toBe(true);
    expect(c.subtotal).toBe(1300);
  });

  it("idListaPrivada manda sobre idListaMedio", async () => {
    const conMedio = [...precios, { idPriceList: "9", name: "Medio", price: 700, main: false }];
    filas = [["10", "COD-10", null, null, conMedio, "5", "21", "active", null]];
    preciosPrivados.mockResolvedValue(new Map([["10", 900]]));
    const c = await cotizar([{ id: "10", qty: 1 }], { idListaPrivada: "lista-privada-a", idListaMedio: "9" });
    expect(c.lineas[0].precioUnitario).toBe(900);
  });

  it("sin lista privada no lee la vista privada y rige el medio", async () => {
    const conMedio = [...precios, { idPriceList: "9", name: "Medio", price: 700, main: false }];
    filas = [["10", "COD-10", null, null, conMedio, "5", "21", "active", null]];
    const c = await cotizar([{ id: "10", qty: 1 }], { idListaMedio: "9" });
    expect(preciosPrivados).not.toHaveBeenCalled();
    expect(c.lineas[0].precioUnitario).toBe(700);
    expect(c.listaPrivada).toBe(false);
  });

  it("IVA null en el espejo → IVA por defecto", async () => {
    filas = [["10", "COD-10", null, null, precios, null, null, "active", null]];
    const c = await cotizar([{ id: "10", qty: 1 }]);
    expect(c.lineas[0].ivaPorcentaje).toBe(21);
  });

  it("marca los problemas: ausente, inactivo y stock insuficiente", async () => {
    filas = [
      ["20", "COD-20", null, null, precios, "5", "21", "inactive", null],
      ["30", "COD-30", null, null, precios, "1", "21", "active", null],
    ];
    const c = await cotizar(
      [{ id: "10", qty: 1 }, { id: "20", qty: 1 }, { id: "30", qty: 3 }],
    );
    expect(c.lineas.map((l) => l.problema)).toEqual(["no_encontrado", "inactivo", "stock_insuficiente"]);
    expect(c.hayProblemas).toBe(true);
    expect(c.total).toBe(0);
  });

  it("todo sale de la vista del CRM, del tenant del Shop (stock, precios, estado, marca, categoría e IVA)", async () => {
    filas = [["10", "COD-10", null, null, precios, "8", "21", "active", null]];
    await cotizar([{ id: "10", qty: 1 }]);
    const [{ sql, params }] = grabadora.consultas;
    const where = sql.match(
      /where \(\("catalog_products_shop_cuenta"\."tenant_id" = \$(\d+) and "catalog_products_shop_cuenta"\."cuenta" = \$(\d+)\) and "catalog_products_shop_cuenta"\."alegra_id" in \(\$\d+\)\)/,
    );
    expect(where, sql).not.toBeNull();
    expect(params[Number(where![1]) - 1]).toBe("tenant-test");
    // Y la cuenta de precios del despliegue (sin `SHOP_CUENTA_ALEGRA` fuera de Vercel: la principal).
    expect(params[Number(where![2]) - 1]).toBe("principal");
    const cat = sql.match(
      /left join "public"\."catalog_categories_shop" on \("catalog_categories_shop"\."alegra_id" = "catalog_products_shop_cuenta"\."category_alegra_id" and "catalog_categories_shop"\."tenant_id" = \$(\d+)\)/,
    );
    expect(cat, sql).not.toBeNull();
    expect(params[Number(cat![1]) - 1]).toBe("tenant-test");
    expect(sql).toContain('"catalog_products_shop_cuenta"."precios_alegra"');
    expect(sql).toContain('"catalog_products_shop_cuenta"."iva_porcentaje"');
    expect(sql).toContain('"catalog_products_shop_cuenta"."brand"');
    expect(sql).not.toContain("alegra_leido_at");
  });

  it("IVA sumado en la vista (21 + 3 = 24) → el total usa 24 %", async () => {
    filas = [["10", "COD-10", null, null, precios, "8", "24.00", "active", null]];
    const c = await cotizar([{ id: "10", qty: 1 }]);
    expect(c.lineas[0]).toMatchObject({ ivaPorcentaje: 24, subtotal: 1000, iva: 240, total: 1240 });
    expect(c.total).toBe(1240);
  });

  it("el nombre de la línea es el mismo que muestra el catálogo (overlay → name, o descripción si el name es el código)", async () => {
    filas = [["10", "Abrazadera", null, null, precios, "8", "21", "active", null]];
    const c = await cotizar([{ id: "10", qty: 1 }]);
    const [{ sql, params }] = grabadora.consultas;
    expect(sql).toContain('nullif(btrim("public"."catalog_overlay"."nombre"), \'\')');
    expect(sql).toMatch(/CASE WHEN [\s\S]*starts_with\(upper\(btrim\("catalog_products_shop_cuenta"\."code"\)\)[\s\S]* THEN nullif\(btrim\("catalog_products_shop_cuenta"\."description"\), ''\) END/);
    const join = sql.match(/left join "public"\."catalog_overlay" on \(.*?"public"\."catalog_overlay"\."tenant_id" = \$(\d+)\)/);
    expect(join, sql).not.toBeNull();
    expect(params[Number(join![1]) - 1]).toBe("tenant-test");
    expect(c.lineas[0].name).toBe("Abrazadera");
  });

  it("precios crudos de Alegra (los del CRM) resuelven la lista del medio y la principal", async () => {
    const crudos = [
      { idPriceList: 1, name: "General", price: "1000", main: true },
      { idPriceList: 7, name: "Medio", price: 800 },
    ];
    filas = [["10", "COD-10", null, null, crudos, "8", "21", "active", null]];
    const [principal] = (await cotizar([{ id: "10", qty: 1 }])).lineas;
    const [mayorista] = (await cotizar([{ id: "10", qty: 1 }], { idListaMedio: "7" })).lineas;
    expect(principal).toMatchObject({ precioUnitario: 1000, stockDisponible: 8 });
    expect(mayorista.precioUnitario).toBe(800);
  });

  it("estado inactivo del CRM → la línea sale como inactiva", async () => {
    filas = [["10", "COD-10", null, null, precios, "8", "21", "inactive", null]];
    const [linea] = (await cotizar([{ id: "10", qty: 1 }])).lineas;
    expect(linea.problema).toBe("inactivo");
  });

  describe('productos despublicados (flag catalogo-solo-visibles)', () => {
    it('con soloVisibles consulta el overlay y marca la línea oculta como no disponible', async () => {
      // La grabadora no evalúa SQL: la fila trae inactive, como la vista para un oculto.
      filas = [['10', 'COD-10', null, null, precios, '5', '21', 'inactive', null]];
      const c = await cotizar([{ id: '10', qty: 1 }], { soloVisibles: true });
      expect(grabadora.consultas[0].sql).toContain('coalesce("public"."catalog_overlay"."visible", false)');
      expect(c.lineas[0]).toMatchObject({ problema: 'inactivo', detalle: 'Este producto ya no está disponible.' });
      expect(c).toMatchObject({ hayProblemas: true, subtotal: 0, total: 0 });
    });

    it('sin el flag no mira la visibilidad', async () => {
      filas = [['10', 'COD-10', null, null, precios, '5', '21', 'active', null]];
      const c = await cotizar([{ id: '10', qty: 1 }]);
      expect(grabadora.consultas[0].sql).not.toContain('"visible"');
      expect(c.hayProblemas).toBe(false);
    });
  });

  describe("venta sin stock por modalidad", () => {
    const A_CONFIRMAR = { id: "m-1", texto: "A pedido", plazoDias: null, flujo: "a_confirmar" as const };
    const EN_LINEA = { id: "m-2", texto: "Modalidad 48 h", plazoDias: 2, flujo: "en_linea" as const };
    // Sin `agrupar`, la modalidad va después de mostrarMarca (posición 11).
    const fila = (id: string, stock: string | null, modalidadId: string | null): Fila =>
      [id, `COD-${id}`, null, null, precios, stock, "21", "active", null, null, modalidadId];

    it("con modalidad activa y sin stock: la línea va a pedido y suma en el total", async () => {
      vi.mocked(modalidadesActivas).mockResolvedValue([EN_LINEA]);
      filas = [fila("10", "0", "m-2")];
      const c = await cotizar([{ id: "10", qty: 2 }]);
      expect(grabadora.consultas[0].sql).toContain('"public"."catalog_overlay"."modalidad_sin_stock_id"');
      expect(c.lineas[0]).toMatchObject({ ventaSinStock: EN_LINEA, aceptaSinStock: true, subtotal: 2000 });
      expect(c.lineas[0].problema).toBeUndefined();
      expect(c).toMatchObject({ hayProblemas: false, subtotal: 2000, flujo: "normal" });
    });

    it("modalidad desactivada (no está en activas) → la línea vuelve a sin_stock", async () => {
      vi.mocked(modalidadesActivas).mockResolvedValue([]);
      filas = [fila("1", "0", "m-1")];
      expect((await cotizar([{ id: "1", qty: 1 }])).lineas[0].problema).toBe("sin_stock");
      vi.mocked(modalidadesActivas).mockResolvedValue([EN_LINEA]);
      const c = await cotizar([{ id: "1", qty: 1 }]);
      expect(c.lineas[0].problema).toBe("sin_stock");
      expect(c.lineas[0].aceptaSinStock).toBeUndefined();
    });

    it("sin modalidades el SQL de leerEspejo es el de hoy", async () => {
      filas = [["10", "COD-10", null, null, precios, "5", "21", "active", null]];
      const c = await cotizar([{ id: "10", qty: 1 }]);
      expect(grabadora.consultas).toHaveLength(1);
      expect(grabadora.consultas[0].sql).not.toContain("modalidad_sin_stock_id");
      expect(c.flujo).toBe("normal");
      expect(c.lineas[0].aceptaSinStock).toBeUndefined();
    });

    it("con `agrupar` la modalidad es la del overlay del ancla", async () => {
      vi.mocked(modalidadesActivas).mockResolvedValue([EN_LINEA]);
      filas = [["10", "COD-10", null, null, precios, "0", "21", "active", null, null, null, null, "m-2"]];
      const c = await cotizar([{ id: "10", qty: 1 }], { agrupar: true });
      expect(grabadora.consultas[0].sql).toContain('"public"."catalog_overlay"."modalidad_sin_stock_id"');
      expect(c.lineas[0].ventaSinStock).toEqual(EN_LINEA);
    });

    it("mixto: flujo a_confirmar con una sola línea a confirmar", async () => {
      vi.mocked(modalidadesActivas).mockResolvedValue([A_CONFIRMAR, EN_LINEA]);
      filas = [fila("10", "5", null), fila("20", "0", "m-1"), fila("30", "8", "m-1")];
      const c = await cotizar([{ id: "10", qty: 1 }, { id: "20", qty: 1 }, { id: "30", qty: 1 }]);
      expect(c.lineas.map((l) => l.ventaSinStock?.id)).toEqual([undefined, "m-1", undefined]);
      expect(c.lineas[2].aceptaSinStock).toBe(true);
      expect(c).toMatchObject({ flujo: "a_confirmar", hayProblemas: false, subtotal: 3000 });
    });

    it("sólo líneas a pedido en línea: flujo normal", async () => {
      vi.mocked(modalidadesActivas).mockResolvedValue([EN_LINEA]);
      filas = [fila("10", "0", "m-2")];
      expect((await cotizar([{ id: "10", qty: 1 }])).flujo).toBe("normal");
    });

    it("con `aPedido` (motor por sucursal) decide el motor, y sólo con modalidad activa", async () => {
      vi.mocked(modalidadesActivas).mockResolvedValue([A_CONFIRMAR]);
      filas = [fila("10", "5", "m-1"), fila("20", "0", "m-1"), fila("30", "0", null)];
      const c = await cotizar(
        [{ id: "10", qty: 1 }, { id: "20", qty: 1 }, { id: "30", qty: 1 }],
        { aPedido: new Set(["10", "30"]) },
      );
      // 10: la unión tiene stock pero el motor lo deja a pedido (traslado apagado).
      expect(c.lineas[0].ventaSinStock).toEqual(A_CONFIRMAR);
      // 20: el motor no lo deja a pedido: bloquea como hoy.
      expect(c.lineas[1].problema).toBe("sin_stock");
      // 30: sin modalidad, el motor no alcanza.
      expect(c.lineas[2].problema).toBe("sin_stock");
      expect(c.flujo).toBe("a_confirmar");
    });
  });
});

describe("cotizar: costo de envío por zona (costoEnvioPara)", () => {
  it("sin costoEnvioPara el envío es 0 y el total no cambia (flag apagado)", async () => {
    filas = [["10", "COD-10", null, null, precios, "5", "21", "active", null]];
    const c = await cotizar([{ id: "10", qty: 2 }]);
    expect(c.costoEnvio).toBe(0);
    expect(c.total).toBe(2420);
  });

  it("el costo se calcula sobre el subtotal sin IVA y se suma al total", async () => {
    filas = [["10", "COD-10", null, null, precios, "5", "21", "active", null]];
    const vistos: number[] = [];
    const c = await cotizar([{ id: "10", qty: 2 }], {
      costoEnvioPara: (sub) => {
        vistos.push(sub);
        return 3000;
      },
    });
    expect(vistos).toEqual([2000]);
    expect(c).toMatchObject({ subtotal: 2000, iva: 420, costoEnvio: 3000, total: 5420 });
  });

  it("cada lista cotiza el envío con SU subtotal", async () => {
    const conMedio = [...precios, { idPriceList: "9", name: "Medio", price: 700, main: false }];
    filas = [["10", "COD-10", null, null, conMedio, "5", "21", "active", null]];
    const costo = (sub: number) => (sub >= 1000 ? 0 : 3000);
    const general = await cotizar([{ id: "10", qty: 1 }], { costoEnvioPara: costo });
    const medio = await cotizar([{ id: "10", qty: 1 }], { idListaMedio: "9", costoEnvioPara: costo });
    expect(general.costoEnvio).toBe(0);
    expect(medio.costoEnvio).toBe(3000);
    expect(medio.total).toBe(Math.round((700 * 1.21 + 3000) * 100) / 100);
  });

  it("una línea con problema no suma al subtotal que mira el costo", async () => {
    filas = [
      ["10", "COD-10", null, null, precios, "5", "21", "active", null],
      ["20", "COD-20", null, null, precios, "5", "21", "inactive", null],
    ];
    const vistos: number[] = [];
    await cotizar([{ id: "10", qty: 1 }, { id: "20", qty: 1 }], { costoEnvioPara: (s) => (vistos.push(s), 100) });
    expect(vistos).toEqual([1000]);
  });
});

describe("cotizar: descuento por cantidad (mínimo de unidades)", () => {
  // Dos variantes del mismo modelo con la regla «A partir de 6, 10 %» (900 neto). Inventado.
  const vol = {
    id: "c-vol",
    reglaId: "r-vol",
    inicio: "2026-11-27T03:00:00.000Z",
    fin: "2026-12-01T03:00:00.000Z",
    pct: 10,
    unidades: null,
    minimo: 6,
    precios: [{ idPriceList: "1", price: 900 }],
  };
  const activa = [{ id: "c-vol", nombre: "Volumen", etiqueta: "Llevando 6", fin: "2026-12-01T03:00:00.000Z" }];
  const fila = (id: string): Fila => [id, `Dicroica ${id}`, null, null, precios, "50", "21", "active", null, null, [vol]];

  it("4 + 2 variantes llegan al mínimo: todas las unidades a precio de campaña", async () => {
    filas = [fila("fria"), fila("calida")];
    const c = await cotizar([{ id: "fria", qty: 4 }, { id: "calida", qty: 2 }], { campanias: activa });
    for (const l of c.lineas) {
      expect(l).toMatchObject({ precioUnitario: 900, precioNormal: 1000, campaniaReglaId: "r-vol", campaniaEtiqueta: "Llevando 6" });
      expect(l.porCantidad).toBeUndefined();
    }
    expect(c.subtotal).toBe(5400);
  });

  it("3 + 2 no llegan: precio normal y les falta 1", async () => {
    filas = [fila("fria"), fila("calida")];
    const c = await cotizar([{ id: "fria", qty: 3 }, { id: "calida", qty: 2 }], { campanias: activa });
    for (const l of c.lineas) {
      expect(l.precioUnitario).toBe(1000);
      expect(l.campaniaId).toBeUndefined();
      expect(l.porCantidad).toEqual({ minimo: 6, pct: 10, faltan: 1 });
    }
  });
});
