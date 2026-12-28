import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OpcionCuotasPedido } from "@/lib/cuotas-pedido";
import { PlanesNave, embebidoDeRespuesta, planInicialNave, planesNave, textoPlanNave } from "./PagoNave";

/**
 * Pago con Nave (rebanada R3 de cobro-nave): el comprador elige «1 pago» o las cuotas sin interés con
 * Galicia que tiene el medio, y se lo lleva a Nave. El proyecto de unit tests corre en `node`: se prueban
 * las funciones puras y el HTML estático de la parte de presentación.
 */

const unPago: OpcionCuotasPedido = { clave: "un_pago-1", cuotas: 1, tipo: "un_pago", montoCuota: 90000, total: 90000, pedidoCuotas: 1 };
const tres: OpcionCuotasPedido = { clave: "sin_interes-3", cuotas: 3, tipo: "sin_interes", montoCuota: 33333.33, total: 100000, pedidoCuotas: 3 };
const seis: OpcionCuotasPedido = { clave: "sin_interes-6", cuotas: 6, tipo: "sin_interes", montoCuota: 16666.67, total: 100000, pedidoCuotas: 6 };
const conInteres: OpcionCuotasPedido = { clave: "con_interes-12", cuotas: 12, tipo: "con_interes", montoCuota: 12000, total: 144000, pedidoCuotas: 1 };

describe("planesNave", () => {
  it("1 pago y las sin interés, en orden; nunca las con interés (Nave no las informa al elegir)", () => {
    expect(planesNave([seis, conInteres, unPago, tres]).map((o) => o.clave)).toEqual(["un_pago-1", "sin_interes-3", "sin_interes-6"]);
  });

  it("sin condiciones de cuotas (o sin alcanzar el mínimo, que filtra el servidor): sólo 1 pago", () => {
    expect(planesNave([unPago]).map((o) => o.clave)).toEqual(["un_pago-1"]);
  });
});

describe("planInicialNave", () => {
  it("arranca en lo que el pedido tiene congelado; si no está, en el primero", () => {
    const planes = [unPago, tres, seis];
    expect(planInicialNave(planes, 6)?.clave).toBe("sin_interes-6");
    expect(planInicialNave(planes, null)?.clave).toBe("un_pago-1");
    expect(planInicialNave(planes, 12)?.clave).toBe("un_pago-1");
    expect(planInicialNave([], 1)).toBeNull();
  });
});

describe("textoPlanNave", () => {
  it("1 pago con su total; cuotas con el valor de cada una y el total", () => {
    expect(textoPlanNave(unPago).label).toBe("1 pago");
    expect(textoPlanNave(unPago).description).toMatch(/90\.000/);
    const t = textoPlanNave(tres);
    expect(t.label).toBe("3 cuotas sin interés con Galicia");
    expect(t.description).toMatch(/3 cuotas de .*33\.333,33/);
    expect(t.description).toMatch(/Total .*100\.000/);
  });
});

describe("PlanesNave (presentación)", () => {
  const html = (p: Partial<Parameters<typeof PlanesNave>[0]> = {}) =>
    renderToStaticMarkup(
      <PlanesNave
        planes={[unPago, tres, seis]}
        clave="sin_interes-3"
        onElegir={() => {}}
        onIr={() => {}}
        yendo={false}
        error={null}
        {...p}
      />,
    );

  it("muestra las opciones con precio, la aclaración de Galicia y que el plan se elige de nuevo en Nave", () => {
    const h = html();
    expect(h).toContain("1 pago");
    expect(h).toContain("3 cuotas sin interés con Galicia");
    expect(h).toContain("6 cuotas sin interés con Galicia");
    expect(h).toContain("Cuotas sin interés solo con tarjetas de crédito del Banco Galicia. Con otra tarjeta, el pago se toma igual y el comercio lo revisa.");
    expect(h).toContain("En Nave se eligen de nuevo las cuotas: deben ser las mismas que las elegidas acá.");
    expect(h).toContain("Continuar al pago");
  });

  it("sin cuotas: no aclara nada de Galicia", () => {
    const h = html({ planes: [unPago], clave: "un_pago-1" });
    expect(h).toContain("1 pago");
    expect(h).not.toContain("Galicia");
    expect(h).not.toContain("se eligen de nuevo");
    expect(h).toContain("El pago se hace con Nave (tarjeta, QR o MODO).");
  });

  it("con error: lo muestra", () => {
    expect(html({ error: "No se pudo iniciar el pago. Inténtelo de nuevo en unos minutos." })).toContain(
      "No se pudo iniciar el pago. Inténtelo de nuevo en unos minutos.",
    );
  });

  it("yendo: el botón avisa que abre Nave y queda deshabilitado", () => {
    const h = html({ yendo: true });
    expect(h).toContain("Abriendo el pago");
    expect(h).toMatch(/<button[^>]*disabled/);
  });
});

describe("PagoNave: fuente", () => {
  const fuente = readFileSync(fileURLToPath(new URL("./PagoNave.tsx", import.meta.url)), "utf8");
  const checkout = readFileSync(fileURLToPath(new URL("./CheckoutClient.tsx", import.meta.url)), "utf8");

  it("re-congela las cuotas por el helper compartido y después abre el pago en Nave con el pedido (nada de montos)", () => {
    const i = fuente.indexOf("asegurarCuotasDelPedido(");
    const j = fuente.indexOf('"/api/pagos/nave"');
    expect(i).toBeGreaterThan(-1);
    expect(j).toBeGreaterThan(i);
    expect(fuente.slice(j, j + 300)).toMatch(/JSON\.stringify\(\{ pedidoId \}\)/);
  });

  it("sin embebido lleva al comprador con navegación de nivel superior (sin iframe) y se rearma al volver con «atrás»", () => {
    expect(fuente).toContain("window.location.assign(");
    expect(fuente).not.toMatch(/<iframe/);
    expect(fuente).toContain('"pageshow"');
  });

  it("con embebido monta NaveEmbebido antes de redirigir, y su aprobado pasa a confirmar con el servidor", () => {
    expect(fuente.indexOf("embebidoDeRespuesta(json.embebido)")).toBeLessThan(fuente.indexOf("window.location.assign(json.redireccion)"));
    expect(fuente).toMatch(/onAprobado=\{\(\) => setEstado\(\{ fase: "pendiente" \}\)\}/);
  });

  it("con un solo plan abre el pago solo, una vez, y sin ofrecer cambiar de plan", () => {
    expect(fuente).toMatch(/unSoloPlan = !cuotas\.cargando && planes\.length === 1/);
    expect(fuente).toMatch(/abrioSolo\.current = true;\s*void irANave\(\)/);
    expect(fuente).toContain("onCambiarPlan={unSoloPlan ? undefined");
  });

  it("el checkout elige PagoNave por el procesador del pedido", () => {
    expect(checkout).toMatch(/confirmado\.procesador === "nave"[\s\S]{0,40}<PagoNave/);
  });
});

describe("embebidoDeRespuesta", () => {
  it("acepta sólo datos completos con un entorno conocido", () => {
    const ok = { paymentRequestId: "pr-1", publicKey: "pk", entorno: "sandbox" };
    expect(embebidoDeRespuesta(ok)).toEqual(ok);
    expect(embebidoDeRespuesta({ ...ok, entorno: "produccion" })?.entorno).toBe("produccion");
    expect(embebidoDeRespuesta({ ...ok, entorno: "otro" })).toBeNull();
    expect(embebidoDeRespuesta({ paymentRequestId: "pr-1", entorno: "sandbox" })).toBeNull();
    expect(embebidoDeRespuesta(undefined)).toBeNull();
  });
});
