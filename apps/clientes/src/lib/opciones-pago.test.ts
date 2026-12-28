import { describe, expect, it } from "vitest";
import type { MedioPago } from "./medios-pago";
import { textosDe } from "./registro";
import { ahorroFrente, formaOfrecida, bajadaOpcion as bajadaOpcionCon, pieDelMedioCon, listaDeOpcion, tituloEnFrase, opcionElegida, opcionesDePago, textoConfirmar, tituloOpcion } from "./opciones-pago";

const medio = (o: Partial<MedioPago>): MedioPago => ({
  slug: "transferencia",
  nombre: "Transferencia",
  instrucciones: "",
  activo: true,
  aplicaRetiro: true,
  aplicaEnvio: true,
  cobroOnline: false,
  orden: 1,
  idListaPrecios: null,
  destacarEnCatalogo: false,
  mostrarEnFicha: false,
  ...o,
});

const transferencia = medio({});
const mp = medio({ slug: "mercadopago", nombre: "Mercado Pago", cobroOnline: true });
const payway = medio({ slug: "payway", nombre: "Payway", cobroOnline: true });

const nave = medio({ slug: "nave", nombre: "Tarjeta, QR o MODO - Nave", cobroOnline: true });

describe("opcionesDePago", () => {
  const condicion = { cuotas: 3, idListaPrecios: "L3", montoMinimo: null };
  const naveConCuotas = medio({ ...nave, condicionesCuotas: [condicion] });

  it("nave sola con condiciones de cuotas: débito, crédito en 1 pago y crédito en cuotas, con split", () => {
    const opciones = opcionesDePago([transferencia, naveConCuotas]);
    expect(opciones).toEqual([
      { clave: "transferencia", slug: "transferencia", forma: null },
      { clave: "nave:debito", slug: "nave", forma: "debito", split: true },
      { clave: "nave:credito_1pago", slug: "nave", forma: "credito_1pago", split: true },
      { clave: "nave:credito", slug: "nave", forma: "credito", split: true },
    ]);
    expect(opciones.slice(1).map((o) => tituloOpcion(o, nave.nombre))).toEqual([
      "Tarjeta de débito",
      "Crédito en 1 pago",
      "Crédito en cuotas",
    ]);
    expect(textoConfirmar(opciones[1])).toBe("Continuar con débito");
    expect(textoConfirmar(opciones[3])).toBe("Continuar con crédito");
  });

  it("nave sin condiciones de cuotas: igual ofrece crédito en cuotas (las cuotas se eligen en Nave)", () => {
    expect(opcionesDePago([nave]).map((o) => o.clave)).toEqual(["nave:debito", "nave:credito_1pago", "nave:credito"]);
  });

  it("nave crédito en cuotas: un único total a la lista de crédito, con bajada neutra", () => {
    const conListas = medio({ ...nave, idListaPrecios: "LM", listasPorForma: { credito: "LC" } });
    const cuotas = opcionesDePago([conListas]).find((o) => o.forma === "credito")!;
    expect(listaDeOpcion([conListas], cuotas)).toBe("LC");
    expect(listaDeOpcion([nave], cuotas)).toBe("");
    expect(bajadaOpcionCon(cuotas, textosDe("usted"))).toBe("En cuotas sin interés");
    expect(bajadaOpcionCon(cuotas, textosDe("vos"))).toBe("En cuotas sin interés");
    expect(bajadaOpcionCon({ clave: "", slug: "mercadopago", forma: "credito", split: true }, textosDe("usted"))).toBeUndefined();
  });

  it("nave con listas por forma: cada card cotiza con la suya", () => {
    const conListas = medio({
      ...naveConCuotas,
      idListaPrecios: "LM",
      listasPorForma: { debito: "LD", credito_1pago: "L1", credito: "LC" },
    });
    const opciones = opcionesDePago([conListas]);
    expect(opciones.map((o) => listaDeOpcion([conListas], o))).toEqual(["LD", "L1", "LC"]);
  });

  it("nave solo con débito habilitado: una card de débito", () => {
    expect(opcionesDePago([medio({ ...naveConCuotas, opcionesCobro: ["debito"] })]).map((o) => o.clave)).toEqual([
      "nave:debito",
    ]);
  });

  describe("convivencia de Mercado Pago y Nave", () => {
    const mpSplit = medio({ ...mp, idListaPrecios: "L", listasPorForma: { credito_1pago: "U" } });

    it("Mercado Pago con split: MP = débito, crédito en 1 pago y cuenta; Nave = crédito en cuotas", () => {
      const opciones = opcionesDePago([mpSplit, naveConCuotas]);
      expect(opciones.map((o) => o.clave)).toEqual([
        "mercadopago:debito",
        "mercadopago:credito_1pago",
        "mercadopago:cuenta_mp",
        "nave:credito",
      ]);
      expect(tituloOpcion(opciones[3], nave.nombre)).toBe("Crédito en cuotas");
      expect(formaOfrecida([mpSplit, naveConCuotas], "mercadopago", "credito")).toBe(false);
      expect(formaOfrecida([mpSplit, naveConCuotas], "nave", "debito")).toBe(false);
      expect(formaOfrecida([mpSplit, naveConCuotas], "nave", "credito_1pago")).toBe(false);
      expect(formaOfrecida([mpSplit, naveConCuotas], "nave", "credito")).toBe(true);
      expect(formaOfrecida([mpSplit, naveConCuotas], "mercadopago", "credito_1pago")).toBe(true);
    });

    it("Nave sin condiciones de cuotas: igual se queda con el crédito en cuotas", () => {
      expect(opcionesDePago([mpSplit, nave]).map((o) => o.clave)).toEqual([
        "mercadopago:debito",
        "mercadopago:credito_1pago",
        "mercadopago:cuenta_mp",
        "nave:credito",
      ]);
      expect(formaOfrecida([mpSplit, nave], "nave", "credito")).toBe(true);
      expect(formaOfrecida([mpSplit, nave], "mercadopago", "credito")).toBe(false);
    });

    it("Nave sin crédito habilitado: Mercado Pago conserva su crédito en cuotas", () => {
      expect(opcionesDePago([mpSplit, medio({ ...nave, opcionesCobro: ["debito"] })]).map((o) => o.clave)).toEqual([
        "mercadopago:debito",
        "mercadopago:credito_1pago",
        "mercadopago:credito",
        "mercadopago:cuenta_mp",
      ]);
    });

    it("Mercado Pago sin split (una card de crédito que es también su 1 pago): como antes, Nave no aporta crédito", () => {
      expect(opcionesDePago([mp, naveConCuotas]).map((o) => o.clave)).toEqual([
        "mercadopago:debito",
        "mercadopago:credito",
        "mercadopago:cuenta_mp",
      ]);
    });

    it("Mercado Pago solo con la cuenta: las tarjetas van todas por Nave", () => {
      expect(opcionesDePago([medio({ ...mp, opcionesCobro: ["cuenta_mp"] }), naveConCuotas]).map((o) => o.clave)).toEqual([
        "mercadopago:cuenta_mp",
        "nave:debito",
        "nave:credito_1pago",
        "nave:credito",
      ]);
    });

    it("Payway sigue como hoy: no repite los tipos de tarjeta que cobra Mercado Pago", () => {
      expect(opcionesDePago([mpSplit, naveConCuotas, payway]).map((o) => o.clave)).toEqual([
        "mercadopago:debito",
        "mercadopago:credito_1pago",
        "mercadopago:cuenta_mp",
        "nave:credito",
      ]);
    });
  });

  it("nave sin ninguna forma habilitada por el admin: no aparece", () => {
    expect(opcionesDePago([medio({ ...nave, opcionesCobro: [] })])).toEqual([]);
  });

  it("abre Mercado Pago en débito, crédito y cuenta, en ese orden", () => {
    expect(opcionesDePago([transferencia, mp]).map((o) => o.clave)).toEqual([
      "transferencia",
      "mercadopago:debito",
      "mercadopago:credito",
      "mercadopago:cuenta_mp",
    ]);
  });

  it("con crédito en 1 pago a otra lista (split): débito, 1 pago, cuotas y cuenta, marcadas", () => {
    const conSplit = medio({ ...mp, idListaPrecios: "L", listasPorForma: { credito_1pago: "U" } });
    const opciones = opcionesDePago([transferencia, conSplit]);
    expect(opciones.map((o) => o.clave)).toEqual([
      "transferencia",
      "mercadopago:debito",
      "mercadopago:credito_1pago",
      "mercadopago:credito",
      "mercadopago:cuenta_mp",
    ]);
    expect(opciones.filter((o) => o.split).map((o) => o.forma)).toEqual(["debito", "credito_1pago", "credito", "cuenta_mp"]);
  });

  it("sin split (la lista de 1 pago es la misma que la de crédito): una sola card de crédito, sin marca", () => {
    const igual = medio({ ...mp, idListaPrecios: "L", listasPorForma: { credito: "C", credito_1pago: "C" } });
    const opciones = opcionesDePago([igual]);
    expect(opciones.map((o) => o.forma)).toEqual(["debito", "credito", "cuenta_mp"]);
    expect(opciones.some((o) => "split" in o)).toBe(false);
  });

  it("split sin crédito habilitado: no hay card de 1 pago", () => {
    const sinCredito = medio({ ...mp, opcionesCobro: ["debito", "cuenta_mp"], listasPorForma: { credito_1pago: "U" } });
    expect(opcionesDePago([sinCredito]).map((o) => o.forma)).toEqual(["debito", "cuenta_mp"]);
  });

  it("respeta las formas que habilitó el admin", () => {
    const soloCuenta = medio({ ...mp, opcionesCobro: ["cuenta_mp"] });
    expect(opcionesDePago([soloCuenta]).map((o) => o.forma)).toEqual(["cuenta_mp"]);
  });

  it("con Mercado Pago y Payway, las tarjetas van por Mercado Pago", () => {
    expect(opcionesDePago([payway, mp]).map((o) => o.clave)).toEqual([
      "mercadopago:debito",
      "mercadopago:credito",
      "mercadopago:cuenta_mp",
    ]);
  });

  it("Payway aporta la tarjeta que Mercado Pago no ofrece", () => {
    const mpSinDebito = medio({ ...mp, opcionesCobro: ["cuenta_mp", "credito"] });
    expect(opcionesDePago([mpSinDebito, payway]).map((o) => o.clave)).toEqual([
      "mercadopago:credito",
      "mercadopago:cuenta_mp",
      "payway:debito",
    ]);
  });

  it("con split de Mercado Pago, Payway tampoco repite el crédito", () => {
    const mpSplitSinDebito = medio({ ...mp, opcionesCobro: ["cuenta_mp", "credito"], listasPorForma: { credito_1pago: "U" } });
    expect(opcionesDePago([mpSplitSinDebito, payway]).map((o) => o.clave)).toEqual([
      "mercadopago:credito_1pago",
      "mercadopago:credito",
      "mercadopago:cuenta_mp",
      "payway:debito",
    ]);
  });

  it("sólo Payway: crédito y débito", () => {
    expect(opcionesDePago([payway]).map((o) => o.clave)).toEqual(["payway:debito", "payway:credito"]);
  });
});

describe("opcionElegida", () => {
  const opciones = opcionesDePago([transferencia, mp]);
  it("la elegida si sigue disponible", () => {
    expect(opcionElegida(opciones, "mercadopago:debito")?.forma).toBe("debito");
  });
  it("la primera si no", () => {
    expect(opcionElegida(opciones, "payway:credito")?.clave).toBe("transferencia");
    expect(opcionElegida([], "x")).toBeNull();
  });
});

describe("listaDeOpcion", () => {
  const conFormas = medio({ ...mp, idListaPrecios: "L", listasPorForma: { debito: "D" } });
  it("la lista de la forma, si no la del medio, si no la general", () => {
    expect(listaDeOpcion([conFormas], { clave: "", slug: "mercadopago", forma: "debito" })).toBe("D");
    expect(listaDeOpcion([conFormas], { clave: "", slug: "mercadopago", forma: "credito" })).toBe("L");
    expect(listaDeOpcion([transferencia], { clave: "", slug: "transferencia", forma: null })).toBe("");
  });
  it("crédito en 1 pago: su lista; sin la propia, la de crédito", () => {
    const split = medio({ ...mp, idListaPrecios: "L", listasPorForma: { credito: "C", credito_1pago: "U" } });
    expect(listaDeOpcion([split], { clave: "", slug: "mercadopago", forma: "credito_1pago" })).toBe("U");
    expect(listaDeOpcion([split], { clave: "", slug: "mercadopago", forma: "credito" })).toBe("C");
    const sinPropia = medio({ ...mp, idListaPrecios: "L", listasPorForma: { credito: "C" } });
    expect(listaDeOpcion([sinPropia], { clave: "", slug: "mercadopago", forma: "credito_1pago" })).toBe("C");
  });
});

describe("textos", () => {
  it("título y botón según la forma", () => {
    expect(tituloOpcion({ clave: "", slug: "mercadopago", forma: "cuenta_mp" }, "Mercado Pago")).toBe("Mercado Pago");
    expect(tituloOpcion({ clave: "", slug: "transferencia", forma: null }, "Transferencia")).toBe("Transferencia");
    expect(textoConfirmar({ clave: "", slug: "mercadopago", forma: "cuenta_mp" })).toBe("Ir a Mercado Pago");
    expect(textoConfirmar({ clave: "", slug: "payway", forma: "debito" })).toBe("Continuar con débito");
    expect(textoConfirmar(null)).toBe("Confirmar pedido");
  });
  it("sin split, los títulos de siempre", () => {
    expect(tituloOpcion({ clave: "", slug: "mercadopago", forma: "credito" }, "Mercado Pago")).toBe("Tarjeta de crédito");
    expect(tituloOpcion({ clave: "", slug: "mercadopago", forma: "debito" }, "Mercado Pago")).toBe("Tarjeta de débito");
  });
  it("con split: Crédito en 1 pago, Crédito en cuotas y Dinero en Mercado Pago", () => {
    expect(tituloOpcion({ clave: "", slug: "mercadopago", forma: "credito_1pago", split: true }, "Mercado Pago")).toBe("Crédito en 1 pago");
    expect(tituloOpcion({ clave: "", slug: "mercadopago", forma: "credito", split: true }, "Mercado Pago")).toBe("Crédito en cuotas");
    expect(tituloOpcion({ clave: "", slug: "mercadopago", forma: "debito", split: true }, "Mercado Pago")).toBe("Tarjeta de débito");
    expect(tituloOpcion({ clave: "", slug: "mercadopago", forma: "cuenta_mp", split: true }, "Mercado Pago")).toBe("Dinero en Mercado Pago");
    expect(textoConfirmar({ clave: "", slug: "mercadopago", forma: "credito_1pago", split: true })).toBe("Continuar con crédito");
  });
});

describe("ahorroFrente", () => {
  const opciones = opcionesDePago([transferencia, mp]);
  const totales = {
    transferencia: 133_900,
    "mercadopago:cuenta_mp": 144_700,
    "mercadopago:credito": 152_300,
    "mercadopago:debito": 144_700,
  };
  it("frente a la más cara de las otras", () => {
    expect(ahorroFrente(totales, opciones, "transferencia")).toEqual({
      monto: 18_400,
      frente: { clave: "mercadopago:credito", slug: "mercadopago", forma: "credito" },
    });
  });
  it("null si es la más cara o falta su total", () => {
    expect(ahorroFrente(totales, opciones, "mercadopago:credito")).toBeNull();
    expect(ahorroFrente({ ...totales, transferencia: null }, opciones, "transferencia")).toBeNull();
  });
  it("null si la diferencia es de redondeo", () => {
    expect(ahorroFrente({ a: 100, b: 100.4 }, [{ clave: "a", slug: "a", forma: null }, { clave: "b", slug: "b", forma: null }], "a")).toBeNull();
  });
});

const bajadaOpcion = (o: Parameters<typeof bajadaOpcionCon>[0]) => bajadaOpcionCon(o, textosDe("usted"));

describe("textos con el trato de la marca", () => {
  it("bajada de vos", () => {
    expect(bajadaOpcionCon({ clave: "", slug: "transferencia", forma: null }, textosDe("vos"))).toBe(
      "Te mandamos los datos de la cuenta al confirmar",
    );
  });
  it("pie del medio: usted es el de siempre (lib/medios-pago), vos su par", () => {
    expect(pieDelMedioCon(null, textosDe("usted"))).toBe("No se le cobrará nada ahora. Un asesor coordinará el pago con usted.");
    expect(pieDelMedioCon(null, textosDe("vos"))).toBe("No se te va a cobrar nada ahora. Un asesor coordina el pago con vos.");
  });
});

describe("tituloEnFrase y bajadaOpcion", () => {
  it("en minúscula salvo Mercado Pago", () => {
    expect(tituloEnFrase({ clave: "", slug: "transferencia", forma: null }, "Transferencia")).toBe("transferencia");
    expect(tituloEnFrase({ clave: "", slug: "mercadopago", forma: "credito" }, "Mercado Pago")).toBe("tarjeta de crédito");
    expect(tituloEnFrase({ clave: "", slug: "mercadopago", forma: "cuenta_mp" }, "Mercado Pago")).toBe("Mercado Pago");
    expect(tituloEnFrase({ clave: "", slug: "mercadopago", forma: "cuenta_mp", split: true }, "Mercado Pago")).toBe("dinero en Mercado Pago");
    expect(tituloEnFrase({ clave: "", slug: "mercadopago", forma: "credito_1pago", split: true }, "Mercado Pago")).toBe("crédito en 1 pago");
  });
  it("bajada de la cuenta de Mercado Pago y de la transferencia", () => {
    expect(bajadaOpcion({ clave: "", slug: "transferencia", forma: null })).toBe("Le enviamos los datos de la cuenta al confirmar");
    expect(bajadaOpcion({ clave: "", slug: "efectivo", forma: null })).toBeUndefined();
  });
});
