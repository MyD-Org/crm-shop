import { describe, expect, it } from "vitest";
import { formatDescripcionProducto, formatNombreProducto, nombreConMarca } from "./formato-nombre";

describe("formatNombreProducto", () => {
  it("si no viene en mayúsculas sostenidas, lo deja como está", () => {
    expect(formatNombreProducto("Lampara Led Panel")).toBe("Lampara Led Panel");
    expect(formatNombreProducto("LAMPARA Led colgante")).toBe("LAMPARA Led colgante");
  });

  it("vacío se deja como está", () => {
    expect(formatNombreProducto("")).toBe("");
  });

  it("formato oración: sólo la primera letra en mayúscula", () => {
    expect(formatNombreProducto("LAMPARA COLGANTE DECORATIVA")).toBe("Lámpara colgante decorativa");
    expect(formatNombreProducto("ABRAZADERA DE MANGUERA TIPO AMERICANO")).toBe(
      "Abrazadera de manguera tipo americano"
    );
  });

  it("preserva siglas conocidas y cortas", () => {
    expect(formatNombreProducto("CINTA LED RGB IP65")).toBe("Cinta LED RGB IP65");
    expect(formatNombreProducto("CABLE USB TV")).toBe("Cable USB TV");
    expect(formatNombreProducto("FUENTE AC/DC PVC")).toBe("Fuente AC/DC PVC");
    expect(formatNombreProducto("CERTIFICADO UL")).toBe("Certificado UL");
  });

  it("las palabras cortas del castellano no se toman por siglas", () => {
    expect(formatNombreProducto("TIRA DE LUZ CON SENSOR")).toBe("Tira de luz con sensor");
  });

  it("no toca la primera palabra si es sigla o código", () => {
    expect(formatNombreProducto("LED PANEL 60X60")).toBe("LED panel 60X60");
  });

  it("preserva unidades pegadas a números en su forma canónica", () => {
    expect(formatNombreProducto("FUENTE 12V 10W")).toBe("Fuente 12V 10W");
    expect(formatNombreProducto("PANEL LED 4000K")).toBe("Panel LED 4000K");
    expect(formatNombreProducto("CANO 25MM")).toBe("Cano 25mm");
  });

  it("preserva medidas en pulgadas y fracciones", () => {
    expect(formatNombreProducto('CANO 1/2"')).toBe('Cano 1/2"');
  });

  it("preserva códigos de modelo con dígitos", () => {
    expect(formatNombreProducto("PANEL LED JDHU2909")).toBe("Panel LED JDHU2909");
    expect(formatNombreProducto("TERMICA 02141N")).toBe("Térmica 02141N");
    expect(formatNombreProducto("LAMPARA A60")).toBe("Lámpara A60");
  });

  it("preserva la marca del producto si aparece en el nombre, con su forma de exhibición", () => {
    expect(formatNombreProducto("LAMPARA LED JADEVER A60", "Jadever")).toBe("Lámpara LED Jadever A60");
  });

  it("nombre real con siglas separadas por barra, puntuación y una unidad en minúscula", () => {
    expect(
      formatNombreProducto(
        "CABLE UTP CAT5E COLOR GRIS INTERIOR, 24AWG- ISO/IEC 11801, TIA/EIA 568. CERTIFICADO UL (100% COBRE), 305m"
      )
    ).toBe(
      "Cable UTP CAT5E color gris interior, 24AWG- ISO/IEC 11801, TIA/EIA 568. Certificado UL (100% cobre), 305m"
    );
  });

  it("combinación real: siglas, unidad, marca y código en el mismo nombre", () => {
    expect(formatNombreProducto("CINTA LED RGB 12V 5M JADEVER", "Jadever")).toBe("Cinta LED RGB 12V 5m Jadever");
  });
});

describe("formatDescripcionProducto", () => {
  it("formatea una descripción en mayúsculas sostenidas", () => {
    expect(formatDescripcionProducto("220VCA - 5 METROS")).toBe("220VCA - 5 metros");
  });

  it("respeta los saltos de línea y formatea cada línea", () => {
    expect(formatDescripcionProducto("LAMPARA LED 12V\nUSO INTERIOR")).toBe("Lámpara LED 12V\nUso interior");
  });

  it("deja como está lo que ya viene presentable", () => {
    expect(formatDescripcionProducto("E27, 1620lm, 200-240VCa")).toBe("E27, 1620lm, 200-240VCa");
  });
});

describe("nombreConMarca", () => {
  it("si el nombre es sólo un código, lo antepone la marca y avisa que el código sobra", () => {
    expect(nombreConMarca("1200", "Akai")).toEqual({ nombre: "Akai 1200", esCodigo: true });
    expect(nombreConMarca("02141N", "Genrod")).toEqual({ nombre: "Genrod 02141N", esCodigo: true });
    expect(nombreConMarca("AR-111", "Tacoma")).toEqual({ nombre: "Tacoma AR-111", esCodigo: true });
  });

  it("un nombre descriptivo queda como lo deja formatNombreProducto", () => {
    expect(nombreConMarca("AR-111 15W", "Tacoma")).toEqual({ nombre: "AR-111 15W", esCodigo: false });
    expect(nombreConMarca("LAMPARA LED JADEVER A60", "Jadever")).toEqual({
      nombre: "Lámpara LED Jadever A60",
      esCodigo: false,
    });
  });

  it("una sola palabra sin números no es un código", () => {
    expect(nombreConMarca("Zapatilla", "Kalop")).toEqual({ nombre: "Zapatilla", esCodigo: false });
  });

  it("sin marca no hay con qué completarlo: queda como está", () => {
    expect(nombreConMarca("1200")).toEqual({ nombre: "1200", esCodigo: false });
    expect(nombreConMarca("1200", "")).toEqual({ nombre: "1200", esCodigo: false });
  });
});

describe("unidades sueltas y tildes", () => {
  it("una unidad suelta después de un número queda como unidad, no como palabra", () => {
    expect(formatNombreProducto("INTERRUPTOR DIFERENCIAL 2P 63 A 30 MA")).toBe("Interruptor diferencial 2P 63 A 30 mA");
    expect(formatNombreProducto("GUARDAMOTOR NS2-25X 6-10 A")).toBe("Guardamotor NS2-25X 6-10 A");
    expect(formatNombreProducto("CONTACTOR 230/400 V 25 A, BOBINA 220 V")).toBe("Contactor 230/400 V 25 A, bobina 220 V");
    expect(formatNombreProducto("BATERIA 12 V 7 AH")).toBe("Batería 12 V 7 Ah");
  });
  it("«de 0 a 10» es un rango, no amperes", () => {
    expect(formatNombreProducto("DIMMER DE 0 A 10 V")).toBe("Dimmer de 0 a 10 V");
  });
  it("la «a» que no sigue a un número sigue siendo la preposición", () => {
    expect(formatNombreProducto("CABLE A TIERRA")).toBe("Cable a tierra");
  });
  it("repone las tildes del rubro al mostrar", () => {
    expect(formatNombreProducto("INTERRUPTOR TERMOMAGNETICO BIPOLAR")).toBe("Interruptor termomagnético bipolar");
    expect(formatNombreProducto("DETECTOR MAGNETICO PARA PUERTA")).toBe("Detector magnético para puerta");
  });
});

describe("palabras que son propiedades de un objeto", () => {
  it("no rompen el formato", () => {
    expect(formatNombreProducto("KIT 123CONSTRUCTOR TOSTRING")).toBe("Kit 123CONSTRUCTOR tostring");
  });
});
