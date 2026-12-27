import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarcoPagoNave } from "./PagoNaveEnTienda";

const datos = { numero: "PED-1", total: 100000, redireccion: "https://checkout-sandbox.ranty.io/pr-1" };
const html = (p: Partial<Parameters<typeof MarcoPagoNave>[0]>) =>
  renderToStaticMarkup(
    <MarcoPagoNave estado="listo" datos={datos} volver="/checkout?pedido=p1" {...p}>
      <div>formulario</div>
    </MarcoPagoNave>,
  );

describe("MarcoPagoNave", () => {
  it("muestra el pedido, el total, el formulario y cómo volver", () => {
    const h = html({});
    expect(h).toContain("Pago del pedido PED-1");
    expect(h).toMatch(/100\.000/);
    expect(h).toContain("formulario");
    expect(h).toContain("Volver al pedido");
    expect(h).not.toContain("Pagar en el sitio de Nave");
  });

  it("si el SDK falla ofrece el sitio de Nave y saca el formulario", () => {
    const h = html({ estado: "error" });
    expect(h).toContain("Pagar en el sitio de Nave");
    expect(h).not.toContain("formulario</div>");
  });

  it("cargando avisa y ya tiene montado el contenedor", () => {
    const h = html({ estado: "cargando" });
    expect(h).toContain("Abriendo el formulario de pago");
    expect(h).toContain("formulario");
  });

  it("sin adónde volver no muestra el botón; sin datos lo explica", () => {
    expect(html({ volver: null })).not.toContain("Volver al pedido");
    expect(html({ estado: "sin_datos", datos: null })).toContain("No hay un pago en curso");
  });

  it("sólo escucha mensajes de su propia ventana y borra el fragmento de la URL", () => {
    const fuente = readFileSync(fileURLToPath(new URL("./PagoNaveEnTienda.tsx", import.meta.url)), "utf8");
    expect(fuente).toContain("e.source !== window || e.origin !== window.location.origin");
    expect(fuente).toContain("history.replaceState(");
    expect(fuente).toContain("script.integrity = INTEGRIDAD_SDK_NAVE");
  });
});
