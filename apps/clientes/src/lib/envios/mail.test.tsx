import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SeguimientoEnvio } from "@/components/mi-cuenta/SeguimientoEnvio";
import { armarMailSeguimiento } from "./mail";

const base = { numero: "PED-00000001", transportista: "Correo Argentino Clásico", tracking: "ABC<1", url: "https://transportista.example/seguir", comercio: "Tienda", sitioUrl: "https://tienda.example" };

describe("armarMailSeguimiento", () => {
  it("lleva el número escapado y el enlace, con el trato de la marca", () => {
    const m = armarMailSeguimiento({ ...base, registro: "usted" });
    expect(m.subject).toBe("Ya puede seguir su envío: pedido PED-00000001");
    expect(m.html).toContain("ABC&lt;1");
    expect(m.text).toContain("Seguir el envío: https://transportista.example/seguir");
    expect(armarMailSeguimiento({ ...base, registro: "vos" }).subject).toContain("Ya podés seguir tu envío");
  });
  it("sin seguimiento público no hay botón", () => {
    expect(armarMailSeguimiento({ ...base, url: null, registro: "usted" }).html).not.toContain("Seguir el envío");
  });
});

describe("SeguimientoEnvio", () => {
  const t = { nombre: "Correo Argentino Clásico", entrega: "A domicilio", demora: "Demora estimada: 5 días hábiles desde el despacho" };
  it("antes del número dice la demora; después, el número y los eventos", () => {
    expect(renderToStaticMarkup(<SeguimientoEnvio transporte={t} />)).toContain("Demora estimada: 5 días");
    const html = renderToStaticMarkup(
      <SeguimientoEnvio transporte={{ ...t, seguimiento: { numero: "ABC123", url: null, eventos: [{ fecha: "28-08-2024 10:33", evento: "PREIMPOSICION", lugar: "" }] } }} />,
    );
    expect(html).toContain("ABC123");
    expect(html).toContain("PREIMPOSICION");
    expect(html).not.toContain("<a ");
  });
});
