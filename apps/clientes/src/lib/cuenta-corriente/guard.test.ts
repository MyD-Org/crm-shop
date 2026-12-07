import { beforeEach, describe, expect, it, vi } from "vitest";

const identidad = vi.fn();
const acceso = vi.fn();
vi.mock("../auth", () => ({ identidadActual: () => identidad() }));
vi.mock("../acceso-facturacion", () => ({ accesoFacturacion: () => acceso() }));

import { getMarca, MARCA_POR_DEFECTO } from "@/lib/marca";
import { textosDe } from "@/lib/registro";
import { jsonNoStore, mensajesSesion, NO_DISPONIBLE, requerirComprador, requerirCuentaCorriente } from "./guard";

// La marca por defecto de los tests es la de Central: trata de vos.
const { SIN_SESION, SIN_SESION_COMPRADOR } = mensajesSesion(textosDe("vos"));

beforeEach(() => {
  identidad.mockReset();
  acceso.mockReset();
  acceso.mockResolvedValue(true);
});

describe("requerirCuentaCorriente", () => {
  it("anónimo: 401 con el trato de la marca y no-store", async () => {
    identidad.mockResolvedValue({ clerkUserId: null, cliente: null });
    const { error } = await requerirCuentaCorriente();
    expect(error?.status).toBe(401);
    expect(error?.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await error?.json()).toEqual({ error: SIN_SESION });
    expect(SIN_SESION).toBe("Iniciá sesión para ver tu cuenta corriente.");
  });

  it("anónimo en una tienda que trata de usted: el mensaje de usted", async () => {
    vi.mocked(getMarca).mockResolvedValueOnce({ ...MARCA_POR_DEFECTO, registro: "usted" });
    identidad.mockResolvedValue({ clerkUserId: null, cliente: null });
    const { error } = await requerirCuentaCorriente();
    expect(await error?.json()).toEqual({ error: "Inicie sesión para ver su cuenta corriente." });
  });

  it("con sesión sin vínculo: 404, sin leer el espejo", async () => {
    identidad.mockResolvedValue({ clerkUserId: "user_1", cliente: null });
    const { error } = await requerirCuentaCorriente();
    expect(error?.status).toBe(404);
    expect(error?.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await error?.json()).toEqual({ error: NO_DISPONIBLE });
    expect(acceso).not.toHaveBeenCalled();
  });

  it("vinculado de contado (o espejo caído): 404", async () => {
    identidad.mockResolvedValue({ clerkUserId: "user_1", cliente: { codigocliente: "42", origen: "vinculacion" } });
    acceso.mockResolvedValue(false);
    const { error } = await requerirCuentaCorriente();
    expect(error?.status).toBe(404);
    expect(await error?.json()).toEqual({ error: NO_DISPONIBLE });
  });

  it("cuenta corriente (también por la cookie del portal): el cliente de la identidad", async () => {
    const cliente = { codigocliente: "42", origen: "cookie_crm" };
    identidad.mockResolvedValue({ clerkUserId: null, cliente });
    expect(await requerirCuentaCorriente()).toEqual({ cliente });
  });
});

describe("jsonNoStore", () => {
  it("agrega private, no-store", () => {
    const r = jsonNoStore({ ok: true }, { status: 400 });
    expect(r.status).toBe(400);
    expect(r.headers.get("Cache-Control")).toBe("private, no-store");
  });
});

describe("requerirComprador (comprobante por pedido: con o sin cuenta corriente)", () => {
  it("anónimo: 401 con el trato de la marca y no-store", async () => {
    identidad.mockResolvedValue({ clerkUserId: null, cliente: null });
    const { error } = await requerirComprador();
    expect(error?.status).toBe(401);
    expect(error?.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await error?.json()).toEqual({ error: SIN_SESION_COMPRADOR });
  });

  it("logueado sin vínculo: pasa, y el dueño es su usuario de Clerk (sin leer el espejo)", async () => {
    identidad.mockResolvedValue({ clerkUserId: "user_1", cliente: null });
    const r = await requerirComprador();
    expect(r.error).toBeUndefined();
    expect(r.comprador).toMatchObject({ clerkUserId: "user_1", cliente: null, duenio: { clerkUserId: "user_1" } });
    expect(acceso).not.toHaveBeenCalled();
  });

  it("vinculado (aunque sea de contado): pasa, y el dueño es su código de cliente", async () => {
    const cliente = { codigocliente: "42", origen: "vinculacion" };
    identidad.mockResolvedValue({ clerkUserId: "user_1", cliente });
    acceso.mockResolvedValue(false);
    const r = await requerirComprador();
    expect(r.comprador).toMatchObject({ clerkUserId: "user_1", cliente, duenio: "42" });
  });

  it("cookie heredada del portal (sin Clerk): el dueño es su código de cliente", async () => {
    const cliente = { codigocliente: "42", origen: "cookie_crm" };
    identidad.mockResolvedValue({ clerkUserId: null, cliente });
    const r = await requerirComprador();
    expect(r.comprador).toMatchObject({ clerkUserId: null, cliente, duenio: "42" });
  });
});
