import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { MedioPago } from "@/lib/medios-pago";
import { CardOpcionPago } from "./CardOpcionPago";

const medio = { slug: "transferencia", nombre: "Transferencia", instrucciones: "", chips: [] } as unknown as MedioPago;
const html = (cuponNoAplica?: boolean) =>
  renderToStaticMarkup(
    <CardOpcionPago
      opcion={{ clave: "transferencia", slug: "transferencia", forma: null }}
      medio={medio}
      titulo="Transferencia"
      selected={false}
      onClick={() => {}}
      total={900}
      textoAhorro={null}
      {...(cuponNoAplica !== undefined ? { cuponNoAplica } : {})}
    />,
  );

describe("CardOpcionPago con cupón", () => {
  it("no aplica: línea gris; aplica: chip Con tu cupón; sin cupón: nada", () => {
    expect(html(true)).toContain("El cupón no aplica con este medio");
    // Sin MarcaProvider rige la marca por defecto (Central), que trata de vos.
    expect(html(false)).toContain("Con tu cupón");
    expect(html(false)).not.toContain("El cupón no aplica");
    expect(html()).not.toContain("cupón");
  });
});

describe("CardOpcionPago con el crédito en 1 pago aparte (change credito-un-pago)", () => {
  const mp = {
    slug: "mercadopago",
    nombre: "Mercado Pago",
    instrucciones: "",
    chips: [{ texto: "Hasta 6 cuotas sin interés" }, { texto: "Envío gratis" }],
  } as unknown as MedioPago;
  const card = (forma: "credito" | "credito_1pago" | "debito", split: boolean, selected = false) =>
    renderToStaticMarkup(
      <CardOpcionPago
        opcion={{ clave: `mercadopago:${forma}`, slug: "mercadopago", forma, ...(split ? { split: true as const } : {}) }}
        medio={mp}
        titulo="T"
        selected={selected}
        onClick={() => {}}
        total={1000}
        textoAhorro={null}
      />,
    );

  it("crédito en 1 pago: «en 1 pago», sin chips de cuotas y sin elegir cuotas al confirmar", () => {
    const h = card("credito_1pago", true, true);
    expect(h).toContain("en 1 pago");
    expect(h).not.toContain("Hasta 6 cuotas");
    expect(h).toContain("Envío gratis");
    expect(h).not.toContain("cuotas.");
  });

  it("crédito en cuotas: «en cuotas» y con los chips de cuotas", () => {
    const h = card("credito", true);
    expect(h).toContain("en cuotas");
    expect(h).not.toContain("en 1 pago");
    expect(h).toContain("Hasta 6 cuotas");
  });

  it("sin split, crédito sigue «en 1 pago»", () => {
    expect(card("credito", false)).toContain("en 1 pago");
    expect(card("debito", true)).toContain("en 1 pago");
  });
});
