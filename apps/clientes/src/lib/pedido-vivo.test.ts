import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

/**
 * Constantes y predicados de «pedido que reserva» (change `pedidos-abandonados`). Las constantes están
 * atadas a las ventanas que ya existen: si una cambia, la otra tiene que cambiar con ella.
 */
vi.mock("@/db", () => ({ getDb: () => ({}) }));

import {
  CANCELAR_ABANDONADO_MS,
  GRACIA_PAGO_EN_LINEA_MS,
  VENTANA_INTENTO_RESERVA_MS,
  pedidoVivoSql,
  reservaPendienteSql,
} from "./pedido-vivo";
import { VENTANA_MS as VENTANA_RECONCILIAR_MS } from "./pagos/reconciliar";
import { VENTANA_PAGO_MS } from "./pedidos";

const texto = (s: Parameters<PgDialect["sqlToQuery"]>[0]) => new PgDialect().sqlToQuery(s).sql;

describe("constantes de pedidos abandonados", () => {
  it("la gracia de un pago en línea es de 30 minutos", () => {
    expect(GRACIA_PAGO_EN_LINEA_MS).toBe(30 * 60_000);
  });

  it("un intento pendiente sostiene la reserva lo mismo que lo consulta la reconciliación", () => {
    expect(VENTANA_INTENTO_RESERVA_MS).toBe(VENTANA_RECONCILIAR_MS);
  });

  it("un abandonado se cancela cuando vence la ventana de cobro", () => {
    expect(CANCELAR_ABANDONADO_MS).toBe(VENTANA_PAGO_MS);
  });
});

describe("reservaPendienteSql (regla de las vistas 0028/0025)", () => {
  it("avanzado, pagado o pendiente con reserva_vence_en (o 24 h) a futuro", () => {
    expect(texto(reservaPendienteSql("o"))).toBe(
      "(o.estado <> 'pendiente' or o.pago_estado = 'pagado' or coalesce(o.reserva_vence_en, o.created_at + interval '24 hours') > now())",
    );
  });

  it("pedidoVivoSql = no cancelado y reserva", () => {
    expect(texto(pedidoVivoSql("x"))).toBe(`(x.estado <> 'cancelado' and ${texto(reservaPendienteSql("x"))})`);
  });

  it("rechaza un alias que no es un identificador", () => {
    expect(() => reservaPendienteSql("o; drop table x")).toThrow("alias inválido");
  });
});
