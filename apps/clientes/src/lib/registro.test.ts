import { describe, expect, it } from "vitest";
import { elegirRegistro, esRegistro, registroPorDefecto, textosDe } from "@/lib/registro";
import { resolverMarca, resolverMarcaPropia, sanearMarca, MARCA_POR_DEFECTO } from "@/lib/marca-base";
import { infracciones, REGISTRO } from "@/test/registro-usted";

describe("registro por marca", () => {
  it("elige la versión del trato: usted primero, vos después", () => {
    expect(elegirRegistro("usted", "Ingrese su email", "Ingresá tu email")).toBe("Ingrese su email");
    expect(elegirRegistro("vos", "Ingrese su email", "Ingresá tu email")).toBe("Ingresá tu email");
    expect(textosDe("vos")("Elija", "Elegí")).toBe("Elegí");
  });

  it("valida el trato y tiene un valor por defecto por base", () => {
    expect(esRegistro("vos")).toBe(true);
    expect(esRegistro("tú")).toBe(false);
    expect(registroPorDefecto("central")).toBe("vos");
    expect(registroPorDefecto("generica")).toBe("usted");
  });

  it("la marca guarda el trato elegido y, sin elección, usa el de su base", () => {
    expect(MARCA_POR_DEFECTO.registro).toBe("vos");
    expect(resolverMarca({}).registro).toBe("vos");
    expect(resolverMarca({ base: "generica" }).registro).toBe("usted");
    expect(resolverMarca({ base: "generica", registro: "vos" }).registro).toBe("vos");
    expect(resolverMarca({ registro: "usted" }).registro).toBe("usted");
    expect(resolverMarcaPropia({ nombre: "Otra" }).registro).toBe("usted");
    expect(sanearMarca({ registro: "che" }, [])).toEqual({});
  });
});

describe("guarda de registro: el voseo sólo va acompañado de su versión de usted", () => {
  it("acepta el voseo dentro de r(), elegirRegistro() o una clave vos:", () => {
    expect(infracciones('<p>{r("Ingrese su email", "Ingresá tu email")}</p>', REGISTRO)).toEqual([]);
    expect(infracciones('const t = elegirRegistro(reg, "Revise", "Revisá tus datos");', REGISTRO)).toEqual([]);
    expect(infracciones('const x = { usted: "Su carrito", vos: "Tu carrito" };', REGISTRO)).toEqual([]);
    expect(infracciones('r(\n  "Consulte su pedido",\n  `Consultá ${"tu"} pedido`,\n)', REGISTRO)).toEqual([]);
  });

  it("marca el voseo suelto", () => {
    expect(infracciones("<p>Revisá tus datos</p>", REGISTRO)).not.toEqual([]);
    expect(infracciones('const x = { usted: "Su carrito", texto: "Tu carrito" };', REGISTRO)).not.toEqual([]);
  });
});
