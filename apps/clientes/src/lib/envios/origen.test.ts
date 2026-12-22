import { beforeEach, expect, it, vi } from "vitest";
import { setFlag } from "@/test/flags";

const datos = vi.fn();
vi.mock("../sucursales-datos", () => ({ sucursalesCacheadas: () => datos() }));
import { sucursalQueDespacha } from "./origen";

const sucursal = (slug: string, predeterminada = false) => ({ slug, activa: true, predeterminada, orden: predeterminada ? 0 : 1 });
beforeEach(() => {
  setFlag("sucursales", true);
  datos.mockResolvedValue({ sucursales: [sucursal("mdp", true), sucursal("igz")], zonas: [{ id: "z1", provinciaClave: "misiones", sucursal: "igz" }] });
});

it("con el origen conocido, ése", async () => {
  expect(await sucursalQueDespacha({ sucursal: "mdp" }, "misiones")).toBe("mdp");
});
it("sin origen, la zona de la provincia de entrega (la que asigna el pedido)", async () => {
  expect(await sucursalQueDespacha(null, "misiones")).toBe("igz");
  expect(await sucursalQueDespacha(null, "santafe")).toBe("mdp");
});
it("sin sucursales, cualquiera", async () => {
  setFlag("sucursales", false);
  expect(await sucursalQueDespacha(null, "misiones")).toBeNull();
});
