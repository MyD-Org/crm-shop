import { describe, expect, it } from "vitest";
import type { MedioPago } from "./medios-pago";
import {
  creditoEnCuotasDisponible,
  formaInicialDelMedio,
  formasDePrecioDelMedio,
  hayCreditoEnUnPago,
  hayPreciosPorForma,
  idListaDelMedio,
  listaDelPagoUnico,
  pagoParaCotizar,
  resolverForma,
} from "./lista-medio";

const medio = (o: Partial<MedioPago>): MedioPago => ({
  slug: "transferencia",
  nombre: "Transferencia",
  instrucciones: "",
  activo: true,
  aplicaRetiro: true,
  aplicaEnvio: true,
  cobroOnline: false,
  orden: 1,
  idListaPrecios: "7",
  destacarEnCatalogo: false,
  mostrarEnFicha: false,
  ...o,
});

describe("idListaDelMedio", () => {
  it("devuelve la lista del medio activo aplicable", () => {
    expect(idListaDelMedio([medio({})], "retiro", "transferencia")).toBe("7");
  });

  it("undefined si el medio no tiene lista", () => {
    expect(idListaDelMedio([medio({ idListaPrecios: null })], "retiro", "transferencia")).toBeUndefined();
  });

  it("undefined si el slug no existe", () => {
    expect(idListaDelMedio([medio({})], "retiro", "otro")).toBeUndefined();
  });

  it("undefined si el medio está inactivo", () => {
    expect(idListaDelMedio([medio({ activo: false })], "retiro", "transferencia")).toBeUndefined();
  });

  it("undefined si no aplica a la modalidad", () => {
    const m = medio({ aplicaEnvio: false });
    expect(idListaDelMedio([m], "envio", "transferencia")).toBeUndefined();
    expect(idListaDelMedio([m], "retiro", "transferencia")).toBe("7");
  });

  it("undefined para a_coordinar", () => {
    expect(idListaDelMedio([medio({ slug: "a_coordinar" })], "retiro", "a_coordinar")).toBeUndefined();
  });

  it("undefined con slug vacío o ausente (la lista sale solo del slug)", () => {
    expect(idListaDelMedio([medio({})], "retiro", "")).toBeUndefined();
    expect(idListaDelMedio([medio({})], "retiro", undefined)).toBeUndefined();
  });
});

describe("pagoParaCotizar", () => {
  const A = medio({ slug: "a", orden: 1, idListaPrecios: "9" });
  const B = medio({ slug: "b", orden: 2, idListaPrecios: "9" });
  const C = medio({ slug: "c", orden: 3, idListaPrecios: "5" });
  const D = medio({ slug: "d", orden: 4, idListaPrecios: null });
  const E = medio({ slug: "e", orden: 5, idListaPrecios: null });
  const todos = [A, B, C, D, E];

  it("la clave es la lista, no el slug: medios con la misma lista no refetchean", () => {
    expect(pagoParaCotizar(todos, "retiro", A)).toEqual(pagoParaCotizar(todos, "retiro", B));
    expect(pagoParaCotizar(todos, "retiro", B).pagoMetodo).toBe("a");
  });

  it("medios sin lista comparten clave vacía y no mandan slug", () => {
    expect(pagoParaCotizar(todos, "retiro", D)).toEqual({ listaKey: "", pagoMetodo: undefined });
    expect(pagoParaCotizar(todos, "retiro", E)).toEqual(pagoParaCotizar(todos, "retiro", D));
    expect(pagoParaCotizar(todos, "retiro", null)).toEqual({ listaKey: "", pagoMetodo: undefined });
  });

  it("listas distintas dan claves distintas", () => {
    expect(pagoParaCotizar(todos, "retiro", C).listaKey).toBe("5");
    expect(pagoParaCotizar(todos, "retiro", A).listaKey).not.toBe("5");
  });
});

describe("idListaDelMedio con cuotas sin interés (rebanada D)", () => {
  const mp = medio({
    slug: "mercadopago",
    cobroOnline: true,
    idListaPrecios: "L1",
    condicionesCuotas: [
      { cuotas: 3, idListaPrecios: "L3" },
      { cuotas: 6, idListaPrecios: "L6" },
    ],
  });

  it("N cuotas toma la lista de ESA condición, no la del pago único", () => {
    expect(idListaDelMedio([mp], "retiro", "mercadopago", undefined, 6)).toBe("L6");
    expect(idListaDelMedio([mp], "retiro", "mercadopago", undefined, 3)).toBe("L3");
  });

  it("un pago (1 o sin cuotas) usa la lista del pago único", () => {
    expect(idListaDelMedio([mp], "retiro", "mercadopago", undefined, 1)).toBe("L1");
    expect(idListaDelMedio([mp], "retiro", "mercadopago")).toBe("L1");
    expect(idListaDelMedio([mp], "retiro", "mercadopago", undefined, null)).toBe("L1");
  });

  it("una cantidad sin condición no inventa lista: undefined (rige la referencia)", () => {
    expect(idListaDelMedio([mp], "retiro", "mercadopago", undefined, 12)).toBeUndefined();
  });

  it("sin lista de pago único pero con condiciones: un pago rige la referencia, N cuotas su lista", () => {
    const sinUnico = { ...mp, idListaPrecios: null };
    expect(idListaDelMedio([sinUnico], "retiro", "mercadopago", undefined, 1)).toBeUndefined();
    expect(idListaDelMedio([sinUnico], "retiro", "mercadopago", undefined, 6)).toBe("L6");
  });

  it("sólo cuenta si el medio aplica a la modalidad y está activo", () => {
    expect(idListaDelMedio([{ ...mp, activo: false }], "retiro", "mercadopago", undefined, 6)).toBeUndefined();
    expect(idListaDelMedio([{ ...mp, aplicaEnvio: false }], "envio", "mercadopago", undefined, 6)).toBeUndefined();
  });

  it("sin credenciales de Mercado Pago el medio no aplica: sin lista", () => {
    expect(idListaDelMedio([mp], "retiro", "mercadopago", { mpDisponible: false }, 6)).toBeUndefined();
  });
});

// --- Listas por forma de pago (change `listas-por-forma-de-pago`, rebanada C) ---

const mp = (o: Partial<MedioPago> = {}): MedioPago =>
  medio({ slug: "mercadopago", nombre: "Mercado Pago", cobroOnline: true, idListaPrecios: "A", ...o });
const payway = (o: Partial<MedioPago> = {}): MedioPago =>
  medio({ slug: "payway", nombre: "Payway", cobroOnline: true, idListaPrecios: "A", ...o });

describe("listaDelPagoUnico / idListaDelMedio con forma", () => {
  const m = mp({ listasPorForma: { debito: "B" } });

  it("precedencia: la de la forma > la del medio (forma NULL) > la general", () => {
    expect(listaDelPagoUnico(m, "debito")).toBe("B");
    expect(listaDelPagoUnico(m, "credito")).toBe("A");
    expect(listaDelPagoUnico(mp({ idListaPrecios: null }), "credito")).toBeUndefined();
  });

  it("sin forma NUNCA toma una lista por forma", () => {
    expect(listaDelPagoUnico(m)).toBe("A");
    expect(listaDelPagoUnico(m, null)).toBe("A");
    expect(idListaDelMedio([m], "retiro", "mercadopago")).toBe("A");
  });

  it("idListaDelMedio con forma: débito B, crédito A", () => {
    expect(idListaDelMedio([m], "retiro", "mercadopago", undefined, 1, "debito")).toBe("B");
    expect(idListaDelMedio([m], "retiro", "mercadopago", undefined, 1, "credito")).toBe("A");
  });

  it("las cuotas (N >= 2) ignoran la forma", () => {
    const conCuotas = mp({
      listasPorForma: { debito: "B" },
      condicionesCuotas: [{ cuotas: 3, idListaPrecios: "C" } as never],
    });
    expect(idListaDelMedio([conCuotas], "retiro", "mercadopago", undefined, 3, "debito")).toBe("C");
  });

  it("Payway débito usa su lista; crédito la del medio", () => {
    const p = payway({ listasPorForma: { debito: "B" } });
    expect(idListaDelMedio([p], "retiro", "payway", undefined, 1, "debito")).toBe("B");
    expect(idListaDelMedio([p], "retiro", "payway", undefined, 1, "credito")).toBe("A");
  });
});

describe("hayPreciosPorForma", () => {
  it("false sin listas por forma, MP y Payway", () => {
    expect(hayPreciosPorForma(mp())).toBe(false);
    expect(hayPreciosPorForma(payway())).toBe(false);
  });

  it("true si alguna forma tiene una lista distinta de la del medio", () => {
    expect(hayPreciosPorForma(mp({ listasPorForma: { debito: "B" } }))).toBe(true);
    expect(hayPreciosPorForma(payway({ listasPorForma: { debito: "B" } }))).toBe(true);
  });

  it("false si la forma apunta a la misma lista del medio", () => {
    expect(hayPreciosPorForma(mp({ listasPorForma: { debito: "A" } }))).toBe(false);
  });

  it("solo cuentan las formas habilitadas del medio", () => {
    // Solo crédito habilitado: la fila de débito no se ofrece, no hay dos precios posibles.
    expect(hayPreciosPorForma(mp({ opcionesCobro: ["credito"], listasPorForma: { debito: "B" } }))).toBe(false);
  });

  it("Payway ignora una fila cuenta_mp", () => {
    expect(hayPreciosPorForma(payway({ listasPorForma: { cuenta_mp: "B" } }))).toBe(false);
  });

  it("false para un medio que no es de Mercado Pago ni de Payway", () => {
    expect(hayPreciosPorForma(medio({ listasPorForma: { debito: "B" } }))).toBe(false);
  });
});

describe("resolverForma", () => {
  const conPrecios = mp({ listasPorForma: { debito: "B" } });

  it("sin precios por forma: la pedida se congela; sin pedida, null", () => {
    expect(resolverForma(mp(), undefined)).toEqual({ ok: true, forma: null, pedida: null });
    expect(resolverForma(mp(), "debito")).toEqual({ ok: true, forma: "debito", pedida: "debito" });
  });

  it("con precios: la pedida", () => {
    expect(resolverForma(conPrecios, "debito")).toEqual({ ok: true, forma: "debito", pedida: "debito" });
  });

  it("con precios y sin forma pedida: la primera que ofrece el medio (crédito)", () => {
    expect(resolverForma(conPrecios, undefined)).toEqual({ ok: true, forma: "credito", pedida: null });
    const sinCredito = mp({ opcionesCobro: ["debito", "cuenta_mp"], listasPorForma: { debito: "B" } });
    expect(resolverForma(sinCredito, null)).toMatchObject({ ok: true, forma: "debito" });
  });

  it("forma inválida o no habilitada: rechazada", () => {
    expect(resolverForma(conPrecios, "efectivo")).toEqual({ ok: false });
    expect(resolverForma(conPrecios, 3)).toEqual({ ok: false });
    expect(resolverForma(mp({ opcionesCobro: ["credito", "debito"], listasPorForma: { debito: "B" } }), "cuenta_mp")).toEqual({
      ok: false,
    });
  });

  it("Payway: cuenta_mp rechazada siempre; crédito y débito válidas", () => {
    const p = payway({ listasPorForma: { debito: "B" } });
    expect(resolverForma(p, "cuenta_mp")).toEqual({ ok: false });
    expect(resolverForma(payway(), "cuenta_mp")).toEqual({ ok: false });
    expect(resolverForma(p, "debito")).toMatchObject({ ok: true, forma: "debito" });
    expect(resolverForma(p, "credito")).toMatchObject({ ok: true, forma: "credito" });
  });

  it("un medio que no es de Mercado Pago ni de Payway ignora la forma", () => {
    expect(resolverForma(medio({}), "debito")).toEqual({ ok: true, forma: null, pedida: null });
    expect(resolverForma(medio({}), "efectivo")).toEqual({ ok: true, forma: null, pedida: null });
  });
});

describe("pagoParaCotizar con forma", () => {
  const m = mp({ listasPorForma: { debito: "B" } });

  it("la clave sigue a la lista de la forma; la forma viaja solo si su lista difiere de la del medio", () => {
    expect(pagoParaCotizar([m], "retiro", m, undefined, "debito")).toEqual({
      listaKey: "B",
      pagoMetodo: "mercadopago",
      formaKey: "debito",
    });
    const credito = pagoParaCotizar([m], "retiro", m, undefined, "credito");
    expect(credito).toEqual({ listaKey: "A", pagoMetodo: "mercadopago" });
    expect(credito.formaKey).toBeUndefined();
  });

  it("sin forma, igual que antes", () => {
    expect(pagoParaCotizar([m], "retiro", m)).toEqual({ listaKey: "A", pagoMetodo: "mercadopago" });
  });
});

describe("formaInicialDelMedio (la forma con la que nace el pedido)", () => {
  it("sin precios distintos por forma: null (el pedido no valida la forma)", () => {
    expect(formaInicialDelMedio(mp())).toBeNull();
    expect(formaInicialDelMedio(mp({ listasPorForma: { debito: "A" } }))).toBeNull();
  });

  it("con precios distintos: la primera forma que el medio ofrece, la misma que elige resolverForma", () => {
    const m = mp({ listasPorForma: { debito: "B" } });
    expect(formaInicialDelMedio(m)).toBe("credito");
    expect(resolverForma(m, undefined)).toMatchObject({ ok: true, forma: formaInicialDelMedio(m) });
    const soloDebito = mp({ opcionesCobro: ["debito", "cuenta_mp"], listasPorForma: { cuenta_mp: "B" } });
    expect(formaInicialDelMedio(soloDebito)).toBe("debito");
    expect(resolverForma(soloDebito, undefined)).toMatchObject({ ok: true, forma: "debito" });
    expect(formaInicialDelMedio(payway({ listasPorForma: { debito: "B" } }))).toBe("credito");
  });
});

describe("crédito en 1 pago (change credito-un-pago)", () => {
  const split = mp({ listasPorForma: { credito: "C", credito_1pago: "U" } });

  it("listaDelPagoUnico: credito_1pago usa su fila; sin fila cae a la de crédito, luego a la del medio", () => {
    expect(listaDelPagoUnico(split, "credito_1pago")).toBe("U");
    expect(listaDelPagoUnico(split, "credito")).toBe("C");
    expect(listaDelPagoUnico(mp({ listasPorForma: { credito: "C" } }), "credito_1pago")).toBe("C");
    expect(listaDelPagoUnico(mp(), "credito_1pago")).toBe("A");
    expect(listaDelPagoUnico(mp({ idListaPrecios: null }), "credito_1pago")).toBeUndefined();
  });

  it("hayCreditoEnUnPago: solo MP con crédito ofrecido y lista de 1 pago distinta de la de cuotas", () => {
    expect(hayCreditoEnUnPago(split)).toBe(true);
    expect(hayCreditoEnUnPago(mp({ listasPorForma: { credito_1pago: "U" } }))).toBe(true);
    expect(hayCreditoEnUnPago(mp())).toBe(false);
    expect(hayCreditoEnUnPago(mp({ listasPorForma: { credito: "C", credito_1pago: "C" } }))).toBe(false);
    expect(hayCreditoEnUnPago(mp({ listasPorForma: { credito_1pago: "A" } }))).toBe(false);
    expect(hayCreditoEnUnPago(mp({ opcionesCobro: ["debito"], listasPorForma: { credito_1pago: "U" } }))).toBe(false);
    // Payway: fuera de alcance, nunca hay split.
    expect(hayCreditoEnUnPago(payway({ listasPorForma: { credito_1pago: "U" } }))).toBe(false);
    expect(hayCreditoEnUnPago(medio({ listasPorForma: { credito_1pago: "U" } }))).toBe(false);
  });

  it("formasDePrecioDelMedio: con split, credito_1pago va después de crédito; sin split, las de siempre", () => {
    expect(formasDePrecioDelMedio(split)).toEqual(["credito", "credito_1pago", "debito", "cuenta_mp"]);
    expect(formasDePrecioDelMedio(mp())).toEqual(["credito", "debito", "cuenta_mp"]);
    expect(formasDePrecioDelMedio(payway({ listasPorForma: { credito_1pago: "U" } }))).toEqual(["credito", "debito"]);
  });

  it("hayPreciosPorForma: el split solo alcanza para congelar la forma", () => {
    expect(hayPreciosPorForma(mp({ listasPorForma: { credito_1pago: "U" } }))).toBe(true);
    expect(hayPreciosPorForma(mp({ listasPorForma: { credito_1pago: "A" } }))).toBe(false);
    expect(hayPreciosPorForma(payway({ listasPorForma: { credito_1pago: "U" } }))).toBe(false);
  });

  it("resolverForma: con split congela credito_1pago", () => {
    expect(resolverForma(split, "credito_1pago")).toEqual({ ok: true, forma: "credito_1pago", pedida: "credito_1pago" });
    expect(resolverForma(split, "credito")).toEqual({ ok: true, forma: "credito", pedida: "credito" });
    // Sin forma pedida nace en crédito, como siempre.
    expect(resolverForma(split, undefined)).toEqual({ ok: true, forma: "credito", pedida: null });
  });

  it("resolverForma: sin split normaliza credito_1pago a crédito (UI vieja no falla)", () => {
    expect(resolverForma(mp(), "credito_1pago")).toEqual({ ok: true, forma: "credito", pedida: "credito" });
    expect(resolverForma(mp({ listasPorForma: { debito: "B" } }), "credito_1pago")).toEqual({
      ok: true,
      forma: "credito",
      pedida: "credito",
    });
  });

  it("resolverForma: credito_1pago se rechaza en Payway y en un MP sin crédito", () => {
    expect(resolverForma(payway({ listasPorForma: { credito_1pago: "U" } }), "credito_1pago")).toEqual({ ok: false });
    expect(resolverForma(payway(), "credito_1pago")).toEqual({ ok: false });
    expect(resolverForma(mp({ opcionesCobro: ["debito", "cuenta_mp"] }), "credito_1pago")).toEqual({ ok: false });
  });

  it("idListaDelMedio con credito_1pago: la de 1 pago; las cuotas siguen con su condición", () => {
    const conCuotas = mp({
      listasPorForma: { credito_1pago: "U" },
      condicionesCuotas: [{ cuotas: 3, idListaPrecios: "C3" } as never],
    });
    expect(idListaDelMedio([conCuotas], "retiro", "mercadopago", undefined, 1, "credito_1pago")).toBe("U");
    expect(idListaDelMedio([conCuotas], "retiro", "mercadopago", undefined, 1, "credito")).toBe("A");
    expect(idListaDelMedio([conCuotas], "retiro", "mercadopago", undefined, 3, "credito")).toBe("C3");
  });

  it("pagoParaCotizar: credito_1pago con lista propia viaja como formaKey", () => {
    expect(pagoParaCotizar([split], "retiro", split, undefined, "credito_1pago")).toEqual({
      listaKey: "U",
      pagoMetodo: "mercadopago",
      formaKey: "credito_1pago",
    });
  });
});

describe("Nave por forma (débito, crédito en 1 pago y crédito en cuotas en POS distintos)", () => {
  const nave = (o: Partial<MedioPago> = {}) =>
    medio({
      slug: "nave",
      cobroOnline: true,
      idListaPrecios: "A",
      condicionesCuotas: [{ cuotas: 3, idListaPrecios: "C3", montoMinimo: null }],
      ...o,
    });

  it("hayCreditoEnUnPago: siempre que ofrezca crédito, aunque las listas sean iguales", () => {
    expect(hayCreditoEnUnPago(nave())).toBe(true);
    expect(hayCreditoEnUnPago(nave({ opcionesCobro: ["debito"] }))).toBe(false);
  });

  it("formasDePrecioDelMedio: crédito en cuotas solo con POS de cuotas y condiciones", () => {
    expect(formasDePrecioDelMedio(nave())).toEqual(["credito", "credito_1pago", "debito"]);
    expect(formasDePrecioDelMedio(nave({ sinCreditoEnCuotas: true }))).toEqual(["credito_1pago", "debito"]);
    expect(formasDePrecioDelMedio(nave({ condicionesCuotas: [] }))).toEqual(["credito_1pago", "debito"]);
    expect(creditoEnCuotasDisponible(nave())).toBe(true);
    expect(creditoEnCuotasDisponible(nave({ sinCreditoEnCuotas: true }))).toBe(false);
    // El resto de los procesadores no depende de esto.
    expect(creditoEnCuotasDisponible(mp({ sinCreditoEnCuotas: true }))).toBe(true);
  });

  it("resolverForma: congela la card elegida aunque las listas sean iguales", () => {
    expect(resolverForma(nave(), "debito")).toEqual({ ok: true, forma: "debito", pedida: "debito" });
    expect(resolverForma(nave(), "credito_1pago")).toEqual({ ok: true, forma: "credito_1pago", pedida: "credito_1pago" });
    expect(resolverForma(nave(), "credito")).toEqual({ ok: true, forma: "credito", pedida: "credito" });
    expect(resolverForma(nave(), "cuenta_mp")).toEqual({ ok: false });
  });

  it("resolverForma: crédito en cuotas sin POS de cuotas (o sin condiciones) se rechaza; el 1 pago sigue", () => {
    expect(resolverForma(nave({ sinCreditoEnCuotas: true }), "credito")).toEqual({ ok: false });
    expect(resolverForma(nave({ condicionesCuotas: [] }), "credito")).toEqual({ ok: false });
    expect(resolverForma(nave({ sinCreditoEnCuotas: true }), "credito_1pago")).toMatchObject({ ok: true, forma: "credito_1pago" });
  });

  it("con listas por forma: sin forma pedida nace en crédito en 1 pago (no en cuotas)", () => {
    const conListas = nave({ listasPorForma: { debito: "D", credito_1pago: "U", credito: "C" } });
    expect(hayPreciosPorForma(conListas)).toBe(true);
    expect(formaInicialDelMedio(conListas)).toBe("credito_1pago");
    expect(resolverForma(conListas, undefined)).toEqual({ ok: true, forma: "credito_1pago", pedida: null });
    expect(listaDelPagoUnico(conListas, "credito_1pago")).toBe("U");
    expect(listaDelPagoUnico(conListas, "debito")).toBe("D");
    // Sin precios por forma, sin forma pedida no se congela nada (como antes).
    expect(resolverForma(nave(), undefined)).toEqual({ ok: true, forma: null, pedida: null });
  });
});
