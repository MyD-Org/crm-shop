import { describe, expect, it } from "vitest";
import { reglaLegada } from "./envio-gratis";
import { fmtPesosEnteros } from "./format";
import {
  CONFIG_ENVIO_DEFAULT,
  PAGO_LABEL,
  esEnvioACoordinar,
  etiquetaEntrega,
  evaluarEnvio,
  progresoEnvioGratis,
  textoEnvioFicha,
  textoRegla,
  configEnvioPublica,
  type ConfigEnvio,
} from "./envio";
import type { DestinoGratis, ReglaGratis } from "./envio-gratis";
import { metodoDePrueba } from "@/test/envio-metodo";

/**
 * Estas reglas las comparten el checkout (client component) y la validación del
 * servidor. Si se desalinean, el shop muestra una opción que la API después
 * rechaza — el cliente completa todo el formulario y se come el error al final.
 */

const GRATIS_MISIONES: ConfigEnvio = {
  domicilioActivo: true,
  gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["misiones"], minimo: 100_000 }),
};

describe("evaluarEnvio", () => {
  it("con el envío gratis apagado todo envío es a coordinar", () => {
    const r = evaluarEnvio(500_000, "misiones", CONFIG_ENVIO_DEFAULT);
    expect(r).toEqual({
      disponible: true,
      gratis: false,
      aCoordinar: true,
      motivo: "gratis_apagado",
      faltante: 0,
    });
  });

  it("gratis en la provincia del alcance con el mínimo cumplido", () => {
    const r = evaluarEnvio(120_000, "misiones", GRATIS_MISIONES);
    expect(r.gratis).toBe(true);
    expect(r.aCoordinar).toBe(false);
    expect(r.motivo).toBeNull();
    expect(r.faltante).toBe(0);
  });

  it("bajo el mínimo: disponible, no gratis, y dice cuánto falta", () => {
    const r = evaluarEnvio(50_000, "misiones", GRATIS_MISIONES);
    expect(r).toMatchObject({ disponible: true, gratis: false, aCoordinar: true, motivo: "bajo_minimo", faltante: 50_000 });
  });

  it("provincia fuera del alcance", () => {
    const r = evaluarEnvio(500_000, "salta", GRATIS_MISIONES);
    expect(r).toMatchObject({ disponible: true, gratis: false, aCoordinar: true, motivo: "fuera_de_alcance", faltante: 0 });
  });

  it("todo el país sin mínimo es gratis con cualquier subtotal", () => {
    const cfg: ConfigEnvio = { domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "pais", provincias: [], minimo: null }) };
    expect(evaluarEnvio(1, "salta", cfg).gratis).toBe(true);
  });

  it("todo el país con mínimo: sólo por encima del mínimo", () => {
    const cfg: ConfigEnvio = { domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "pais", provincias: [], minimo: 80_000 }) };
    expect(evaluarEnvio(80_000, "salta", cfg).gratis).toBe(true);
    expect(evaluarEnvio(79_999, "salta", cfg)).toMatchObject({ gratis: false, motivo: "bajo_minimo", faltante: 1 });
  });

  it("sin provincia y alcance por provincias: nunca gratis, motivo sin_ubicacion", () => {
    const r = evaluarEnvio(500_000, null, GRATIS_MISIONES);
    expect(r).toMatchObject({ disponible: true, gratis: false, aCoordinar: true, motivo: "sin_ubicacion", faltante: 0 });
  });

  it("en el borde del mínimo exacto es gratis", () => {
    expect(evaluarEnvio(100_000, "misiones", GRATIS_MISIONES).gratis).toBe(true);
  });

  it("con el domicilio inactivo no está disponible", () => {
    const r = evaluarEnvio(500_000, "misiones", { ...GRATIS_MISIONES, domicilioActivo: false });
    expect(r).toMatchObject({ disponible: false, gratis: false, aCoordinar: false, motivo: "inactivo" });
  });

  it("normaliza la provincia (acentos, mayúsculas, 'Provincia de')", () => {
    const cfg: ConfigEnvio = {
      domicilioActivo: true,
      gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["cordoba"], minimo: null }),
    };
    expect(evaluarEnvio(1, "Córdoba", cfg).gratis).toBe(true);
    expect(evaluarEnvio(1, "provincia de CORDOBA", cfg).gratis).toBe(true);
    expect(evaluarEnvio(1, "Narnia", cfg).motivo).toBe("sin_ubicacion");
  });

  it("alcance por provincias sin ninguna cargada nunca es gratis", () => {
    const cfg: ConfigEnvio = { domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "provincias", provincias: [], minimo: null }) };
    // Con las reglas por zona, una regla sin destinos no existe: queda como envío gratis apagado.
    expect(evaluarEnvio(1_000_000, "misiones", cfg)).toMatchObject({ gratis: false, aCoordinar: true, motivo: "gratis_apagado" });
  });
});

describe("textoRegla", () => {
  it("gratis apagado: costo a coordinar", () => {
    expect(textoRegla(CONFIG_ENVIO_DEFAULT)).toBe("El envío a domicilio tiene costo a coordinar.");
  });

  it("inactivo", () => {
    expect(textoRegla({ ...GRATIS_MISIONES, domicilioActivo: false })).toContain("no está disponible");
  });

  it("provincias con mínimo", () => {
    const t = textoRegla(GRATIS_MISIONES);
    expect(t).toContain("Misiones");
    expect(t).toContain("100.000");
    expect(t).toContain("sin impuestos");
    expect(t).toContain("a coordinar");
  });

  it("todo el país sin mínimo", () => {
    const t = textoRegla({ domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "pais", provincias: [], minimo: null }) });
    expect(t).toContain("todo el país");
    expect(t).not.toContain("compras desde");
  });

  it("lista varias provincias", () => {
    const t = textoRegla({
      domicilioActivo: true,
      gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["misiones", "corrientes"], minimo: null }),
    });
    expect(t).toContain("Misiones y Corrientes");
  });

  it("cambia el mínimo, cambia el texto", () => {
    const cfg = (m: number): ConfigEnvio => ({
      domicilioActivo: true,
      gratisReglas: reglaLegada({ alcance: "pais", provincias: [], minimo: m }),
    });
    expect(textoRegla(cfg(150_000))).toContain("150.000");
  });
});

describe("progresoEnvioGratis (barra del carrito)", () => {
  it("falta monto: dice cuánto y el porcentaje", () => {
    expect(progresoEnvioGratis(60_000, "misiones", GRATIS_MISIONES)).toEqual({ faltante: 40_000, pct: 60, alcanzado: false });
  });

  it("mínimo alcanzado: estado alcanzado, sin faltante", () => {
    expect(progresoEnvioGratis(100_000, "Misiones", GRATIS_MISIONES)).toEqual({ faltante: 0, pct: 100, alcanzado: true });
  });

  it("no aplica: sin ubicación, fuera de alcance, sin mínimo, apagado, inactivo, sin subtotal", () => {
    expect(progresoEnvioGratis(60_000, null, GRATIS_MISIONES)).toBeNull();
    expect(progresoEnvioGratis(60_000, "salta", GRATIS_MISIONES)).toBeNull();
    const sinMinimo: ConfigEnvio = { domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "pais", provincias: [], minimo: null }) };
    expect(progresoEnvioGratis(60_000, "misiones", sinMinimo)).toBeNull();
    expect(progresoEnvioGratis(60_000, "misiones", CONFIG_ENVIO_DEFAULT)).toBeNull();
    expect(progresoEnvioGratis(60_000, "misiones", { ...GRATIS_MISIONES, domicilioActivo: false })).toBeNull();
    expect(progresoEnvioGratis(null, "misiones", GRATIS_MISIONES)).toBeNull();
  });

  it("todo el país con mínimo no necesita ubicación", () => {
    const cfg: ConfigEnvio = { domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "pais", provincias: [], minimo: 80_000 }) };
    expect(progresoEnvioGratis(20_000, null, cfg)).toEqual({ faltante: 60_000, pct: 25, alcanzado: false });
  });
});

describe("textoEnvioFicha", () => {
  it("inactivo: sin fila", () => {
    expect(textoEnvioFicha({ ...GRATIS_MISIONES, domicilioActivo: false }, "misiones")).toBeNull();
  });

  it("gratis apagado: costo a coordinar", () => {
    expect(textoEnvioFicha(CONFIG_ENVIO_DEFAULT, "misiones")).toBe("Costo de envío a coordinar");
  });

  it("en alcance con mínimo", () => {
    expect(textoEnvioFicha(GRATIS_MISIONES, "Misiones")).toBe(
      `Gratis desde ${fmtPesosEnteros(100_000)} sin impuestos · si no, costo a coordinar`,
    );
  });

  it("en alcance sin mínimo: gratis a la localidad", () => {
    const cfg: ConfigEnvio = { domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "provincias", provincias: ["misiones"], minimo: null }) };
    expect(textoEnvioFicha(cfg, "misiones", "Posadas")).toBe("Gratis a Posadas");
    expect(textoEnvioFicha(cfg, "misiones")).toBe("Envío gratis");
  });

  it("fuera de alcance: costo a coordinar", () => {
    expect(textoEnvioFicha(GRATIS_MISIONES, "salta")).toBe("Costo de envío a coordinar");
  });

  it("sin ubicación y alcance por provincias: la regla general, sin pedir datos", () => {
    const t = textoEnvioFicha(GRATIS_MISIONES, null)!;
    expect(t).toContain("Gratis en Misiones");
    expect(t).toContain("costo de envío a coordinar");
  });

  it("todo el país no necesita ubicación", () => {
    const cfg: ConfigEnvio = { domicilioActivo: true, gratisReglas: reglaLegada({ alcance: "pais", provincias: [], minimo: null }) };
    expect(textoEnvioFicha(cfg, null)).toBe("Envío gratis");
  });
});

describe("etiqueta de a_coordinar", () => {
  it("la etiqueta que ve el cliente habla de un asesor", () => {
    expect(PAGO_LABEL.a_coordinar).toBe("A coordinar con un asesor");
  });
});

describe("envío a coordinar", () => {
  it("es un envío sin ciudad ni dirección", () => {
    expect(esEnvioACoordinar("envio", undefined, undefined)).toBe(true);
    expect(esEnvioACoordinar("envio", " ", "")).toBe(true);
    expect(esEnvioACoordinar("envio", "Puerto Iguazú", "Av. San Martín 1234")).toBe(false);
    // Con uno solo de los dos es un envío a domicilio incompleto, no a coordinar.
    expect(esEnvioACoordinar("envio", "Puerto Iguazú", undefined)).toBe(false);
    expect(esEnvioACoordinar("retiro", undefined, undefined)).toBe(false);
  });

  it("la etiqueta del pedido lo distingue del envío a domicilio", () => {
    expect(etiquetaEntrega("envio", null, null)).toBe("Envío a coordinar");
    expect(etiquetaEntrega("envio", "El Dorado", "Calle 1")).toBe("Envío a domicilio");
    expect(etiquetaEntrega("retiro")).toBe("Retiro en local");
  });
});

// --- Reglas de envío gratis por zona (change `envio-gratis-por-zona`) ---

const MDP_LOC: DestinoGratis = {
  tipo: "localidad",
  provinciaClave: "buenosaires",
  georefId: "0642",
  etiqueta: "Mar del Plata — Buenos Aires",
  nombreNorm: "mardelplata",
  abreviaturas: ["mdp"],
  bbox: { sur: -38.2, oeste: -57.8, norte: -37.9, este: -57.5 },
};
const REGLA_MDP: ReglaGratis = { id: "r-mdp", nombre: "Mar del Plata", minimo: 82_644.63, orden: 0, destinos: [MDP_LOC] };
const REGLA_BA: ReglaGratis = {
  id: "r-ba",
  nombre: "Buenos Aires",
  minimo: 50_000,
  orden: 1,
  destinos: [{ tipo: "provincia", provinciaClave: "buenosaires", georefId: null, etiqueta: null, nombreNorm: null, abreviaturas: [] }],
};
const SOLO_MDP: ConfigEnvio = { domicilioActivo: true, gratisReglas: [REGLA_MDP] };

describe("evaluarEnvio con reglas por localidad", () => {
  const enMdp = { destino: { provinciaClave: "buenosaires", localidad: "Mar del Plata" } };

  it("$100.000 final (82.644,63 sin IVA) en Mar del Plata: gratis, con la regla aplicada", () => {
    const r = evaluarEnvio(82_644.63, "buenosaires", SOLO_MDP, enMdp);
    expect(r).toMatchObject({ gratis: true, motivo: null, regla: { id: "r-mdp", alcance: "localidad", destino: "Mar del Plata" } });
  });

  it("$90.000 final en Mar del Plata: faltante con el mínimo de la regla", () => {
    const r = evaluarEnvio(74_380.17, "buenosaires", SOLO_MDP, enMdp);
    expect(r.motivo).toBe("bajo_minimo");
    expect(r.faltante).toBeCloseTo(8_264.46, 2);
    expect(r.regla?.id).toBe("r-mdp");
  });

  it("la regla de la localidad rige aunque no llegue: no cae a la de la provincia", () => {
    const cfg: ConfigEnvio = { domicilioActivo: true, gratisReglas: [REGLA_MDP, REGLA_BA] };
    expect(evaluarEnvio(60_000, "buenosaires", cfg, enMdp)).toMatchObject({ gratis: false, motivo: "bajo_minimo", regla: { id: "r-mdp" } });
    expect(evaluarEnvio(60_000, "buenosaires", cfg, { destino: { provinciaClave: "buenosaires", localidad: "Bahía Blanca" } })).toMatchObject({
      gratis: true,
      regla: { id: "r-ba", alcance: "provincia" },
    });
  });

  it("sólo la provincia y sólo reglas por localidad: sin_localidad, nunca gratis", () => {
    expect(evaluarEnvio(500_000, "Buenos Aires", SOLO_MDP)).toMatchObject({ gratis: false, aCoordinar: true, motivo: "sin_localidad" });
  });

  it("otra localidad de la provincia: fuera de alcance", () => {
    expect(evaluarEnvio(500_000, "buenosaires", SOLO_MDP, { destino: { provinciaClave: "buenosaires", localidad: "Bahía Blanca" } }).motivo).toBe(
      "fuera_de_alcance",
    );
  });

  it("en el servidor el georefId del body no alcanza: decide la ciudad", () => {
    const destino = { provinciaClave: "buenosaires", localidad: "Bahía Blanca", georefId: "0642" };
    expect(evaluarEnvio(500_000, "buenosaires", SOLO_MDP, { destino, confiarGeorefId: false }).gratis).toBe(false);
  });
});

describe("override de «Envío rápido» con una regla por localidad", () => {
  // El método de prueba atiende Mar del Plata (Buenos Aires) por CP 7600 con tarifa.
  const conMetodo = (reglas: ReglaGratis[], gratisAplica: boolean): ConfigEnvio => ({
    domicilioActivo: true,
    gratisReglas: reglas,
    metodos: [{ ...metodoDePrueba(), gratisAplica }],
  });
  const destino = { provinciaClave: "buenosaires", localidad: "Mar del Plata", cp: "7600" };

  it("regla de localidad cumplida: el método con gratisAplica apagado sale $0 y conserva la tarifa", () => {
    const r = evaluarEnvio(90_000, "buenosaires", conMetodo([REGLA_MDP], false), { destino });
    expect(r.metodo).toBeDefined();
    expect(r).toMatchObject({ gratis: true, costo: 0 });
    expect(r.metodo!.precio).toBeGreaterThan(0);
    expect(r.regla?.id).toBe("r-mdp");
  });

  it("regla de localidad NO cumplida: el método cobra", () => {
    const r = evaluarEnvio(10_000, "buenosaires", conMetodo([REGLA_MDP], false), { destino });
    expect(r.gratis).toBe(false);
    expect(r.costo).toBeGreaterThan(0);
  });

  it("regla de provincia cumplida: respeta gratisAplica apagado", () => {
    const r = evaluarEnvio(90_000, "buenosaires", conMetodo([REGLA_BA], false), { destino });
    expect(r.gratis).toBe(false);
    expect(r.costo).toBeGreaterThan(0);
  });
});

describe("textos y barra con reglas por localidad", () => {
  it("textoRegla: localidades primero, luego provincias, luego el resto del país", () => {
    const pais: ReglaGratis = {
      id: "p",
      nombre: "Nacional",
      minimo: null,
      orden: 9,
      destinos: [{ tipo: "pais", provinciaClave: null, georefId: null, etiqueta: null, nombreNorm: null, abreviaturas: [] }],
    };
    const t = textoRegla({ domicilioActivo: true, gratisReglas: [pais, REGLA_BA, REGLA_MDP] });
    expect(t).toBe(
      `El envío a domicilio es gratis en Mar del Plata, en compras desde ${fmtPesosEnteros(82_644.63)} sin impuestos; en Buenos Aires, desde ${fmtPesosEnteros(50_000)} sin impuestos; en el resto del país; en los demás casos, el costo de envío es a coordinar con el comercio.`,
    );
  });

  it("textoEnvioFicha: sin ubicación invita a indicar la localidad; con la localidad, la regla de esa localidad", () => {
    expect(textoEnvioFicha(SOLO_MDP, null)).toBe("Envío gratis en algunas localidades · Indique su localidad");
    expect(textoEnvioFicha(SOLO_MDP, "buenosaires")).toBe("Indique su localidad para saber si el envío es gratis");
    expect(textoEnvioFicha(SOLO_MDP, "buenosaires", "Mar del Plata")).toBe(
      `Gratis a Mar del Plata desde ${fmtPesosEnteros(82_644.63)} sin impuestos · si no, costo a coordinar`,
    );
    expect(textoEnvioFicha({ domicilioActivo: true, gratisReglas: [{ ...REGLA_MDP, minimo: null }] }, "buenosaires", "mdp")).toBe(
      "Gratis a Mar del Plata",
    );
    expect(textoEnvioFicha(SOLO_MDP, "buenosaires", "Bahía Blanca")).toBe("Costo de envío a coordinar");
  });

  it("progresoEnvioGratis usa el mínimo de la regla del destino y no se muestra sin localidad", () => {
    expect(progresoEnvioGratis(41_322.32, { provinciaClave: "buenosaires", localidad: "Mar del Plata" }, SOLO_MDP)).toEqual({
      faltante: 82_644.63 - 41_322.32,
      pct: 50,
      alcanzado: false,
    });
    expect(progresoEnvioGratis(41_322.32, { provinciaClave: "buenosaires" }, SOLO_MDP)).toBeNull();
    expect(progresoEnvioGratis(41_322.32, "buenosaires", SOLO_MDP)).toBeNull();
  });
});

describe("configEnvioPublica", () => {
  it("saca los métodos y el rectángulo de los destinos (la geometría no viaja al navegador)", () => {
    const pub = configEnvioPublica({ ...SOLO_MDP, metodos: [metodoDePrueba()] });
    expect(pub.metodos).toBeUndefined();
    expect(pub.gratisReglas[0].destinos[0]).not.toHaveProperty("bbox");
    expect(pub.gratisReglas[0].destinos[0].abreviaturas).toEqual(["mdp"]);
    expect(JSON.stringify(pub)).not.toContain("-57.8");
  });
});
