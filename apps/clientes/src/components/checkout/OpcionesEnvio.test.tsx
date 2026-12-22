import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OpcionesEnvio } from "./OpcionesEnvio";
import { FilaEnvioResumen } from "./EnvioZona";
import { sucursalesParaMostrar } from "@/lib/envios/sucursales-lista";
import { textoDemora } from "@/lib/envios/textos";
import type { OpcionEnvio } from "@/lib/envios/opciones";

const opcion = (extra: Partial<OpcionEnvio>): OpcionEnvio => ({
  id: "correo-argentino:CP:domicilio",
  tipo: "transportista",
  proveedor: "correo-argentino",
  nombre: "Correo Argentino Clásico",
  entrega: "domicilio",
  costo: 12_000,
  precio: 12_000,
  gratis: false,
  diasMin: 2,
  diasMax: 5,
  ...extra,
});
const sucursal = opcion({ id: "correo-argentino:CP:sucursal", entrega: "sucursal", costo: 0, gratis: true });
const dibujar = (elegida: string) =>
  renderToStaticMarkup(
    <OpcionesEnvio opciones={[sucursal, opcion({})]} elegida={elegida} onElegir={vi.fn()} cp="2000" provincia="Santa Fe" sucursal="" onSucursal={vi.fn()} />,
  );

describe("OpcionesEnvio", () => {
  it("cada opción con su nombre, entrega, demora y precio", () => {
    const html = dibujar(opcion({}).id);
    expect(html).toContain("Envío a domicilio");
    expect(html).toContain("de 2 a 5 días hábiles desde el despacho");
    expect(html).toContain("12.000");
    expect(html).toContain("Gratis");
    expect(html).not.toContain("Buscando sucursales");
  });

  it("el título dice cómo se recibe; una por zona conserva su nombre", () => {
    const zona = opcion({ id: "zona:rapido", tipo: "zona", proveedor: undefined, nombre: "Envío rápido", diasMin: null, diasMax: null });
    const html = renderToStaticMarkup(
      <OpcionesEnvio opciones={[zona, sucursal, opcion({})]} elegida={null} onElegir={vi.fn()} cp="2000" provincia="Santa Fe" sucursal="" onSucursal={vi.fn()} />,
    );
    const titulos = [...html.matchAll(/font-semibold text-text">([^<]+)<\/span><span class="mt-0.5[^>]*>([^<]+)/g)].map((m) => [m[1], m[2]]);
    const demora = "Correo Argentino Clásico. Demora estimada: de 2 a 5 días hábiles desde el despacho";
    expect(titulos).toEqual([
      ["Envío rápido", "A domicilio"],
      ["Retiro en sucursal del correo", demora],
      ["Envío a domicilio", demora],
    ]);
  });

  it("con una a sucursal elegida pide la sucursal", () => {
    expect(dibujar(sucursal.id)).toContain("Buscando sucursales");
  });

  it("el resumen nombra al transportista", () => {
    const envio = { disponible: true, gratis: false, aCoordinar: false, motivo: null, faltante: 0, costo: 12_000, opciones: [opcion({})], opcionId: opcion({}).id };
    expect(renderToStaticMarkup(<FilaEnvioResumen envio={envio} pagaEnLinea />)).toContain("Envío · Correo Argentino Clásico");
  });
});

it("textoDemora", () => {
  expect(textoDemora({ diasMin: 1, diasMax: 1 })).toBe("Demora estimada: 1 día hábil desde el despacho");
  expect(textoDemora({ diasMin: null, diasMax: 4 })).toBe("Demora estimada: 4 días hábiles desde el despacho");
  expect(textoDemora({ diasMin: null, diasMax: null })).toBeNull();
});

describe("sucursalesParaMostrar", () => {
  const s = (codigo: string, cp: string | null, ciudad = "Ciudad") => ({ codigo, nombre: `Sucursal ${codigo}`, direccion: "Calle 1", ciudad, cp });
  const lista = [s("A", "3000"), s("B", "2010", "Río Chico"), s("C", null), s("D", "2000")];
  it("las más cercanas al código postal primero", () => {
    expect(sucursalesParaMostrar(lista, { cp: "S2000ABC", filtro: "", elegida: "" }).map((x) => x.codigo)).toEqual(["D", "B", "A", "C"]);
  });
  it("filtra sin tildes y conserva la elegida", () => {
    expect(sucursalesParaMostrar(lista, { cp: "2000", filtro: "rio", elegida: "A" }).map((x) => x.codigo)).toEqual(["A", "B"]);
  });
});
