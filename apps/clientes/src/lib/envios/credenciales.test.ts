import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { correoConfigurado, credencialesCorreo } from "./credenciales";

const env = {
  CORREO_API_USUARIO_MAR_DEL_PLATA: " u ",
  CORREO_API_CLAVE_MAR_DEL_PLATA: "c",
  CORREO_CUSTOMER_ID_MAR_DEL_PLATA: "1",
  CORREO_ENTORNO: "test",
};

describe("credencialesCorreo", () => {
  it("lee las de la cuenta, con el slug en mayúsculas", () => {
    const c = credencialesCorreo("mar-del-plata", env);
    expect(c).toEqual({ cuentaId: "mar-del-plata", usuario: "u", clave: "c", customerId: "1", entorno: "test" });
    expect(correoConfigurado(c)).toBe(true);
    expect(correoConfigurado(credencialesCorreo("igz", env))).toBe(false);
  });

  it("sin entorno válido no está configurado", () => {
    expect(correoConfigurado(credencialesCorreo("mar-del-plata", { ...env, CORREO_ENTORNO: "prod" }))).toBe(false);
    expect(correoConfigurado(credencialesCorreo("mar-del-plata", { ...env, CORREO_ENTORNO: undefined }))).toBe(false);
  });
});

it("guarda: nadie más en src nombra las variables", () => {
  const raiz = join(process.cwd(), "src");
  const culpables = (readdirSync(raiz, { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f) && !/lib\/envios\/credenciales(\.test)?\.ts$/.test(f))
    .filter((f) => /CORREO_(API_|CUSTOMER_|ENTORNO)/.test(readFileSync(join(raiz, f), "utf8")));
  expect(culpables).toEqual([]);
});
