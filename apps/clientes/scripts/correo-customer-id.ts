/**
 * Obtiene UNA VEZ el id de la cuenta de MiCorreo (`CORREO_CUSTOMER_ID_<S>`), a partir del email y la contraseña de
 * la web de MiCorreo. La contraseña se escribe en la terminal sin eco, viaja sólo a Correo Argentino y no se guarda.
 *
 *   npx tsx --env-file=<archivo de entorno local> scripts/correo-customer-id.ts <slug-sucursal>
 *
 * Usa las variables de la API ya cargadas para esa sucursal (usuario, clave y entorno). Imprime sólo el id.
 */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { BASES_CORREO } from "../src/lib/envios/correo-hosts";
import { conTokenCorreo } from "../src/lib/envios/correo-token";
import { credencialesCorreo } from "../src/lib/envios/credenciales";

async function preguntar(texto: string, oculto = false): Promise<string> {
  // readline limpia la línea al preguntar: el texto va en `question`, salvo que la salida esté oculta.
  if (oculto) process.stdout.write(texto);
  const salida = new Writable({
    write(trozo, _enc, listo) {
      if (!oculto) process.stdout.write(trozo);
      listo();
    },
  });
  const rl = createInterface({ input: process.stdin, output: salida, terminal: true });
  const valor = await new Promise<string>((ok) => rl.question(oculto ? "" : texto, ok));
  rl.close();
  if (oculto) process.stdout.write("\n");
  return valor;
}

async function main() {
  const sucursal = process.argv[2];
  if (!sucursal || !process.stdin.isTTY) throw new Error("Uso (en una terminal): scripts/correo-customer-id.ts <slug-sucursal>");
  const c = credencialesCorreo(sucursal);
  if (!c.usuario || !c.clave || !c.entorno) throw new Error("Faltan el usuario, la clave de la API o el entorno de Correo para esa sucursal.");
  const { entorno } = c;
  console.log(`Entorno: ${entorno}`);
  const email = (await preguntar("Email de MiCorreo: ")).trim();
  const password = await preguntar("Contraseña de MiCorreo (no se muestra): ", true);
  const signal = AbortSignal.timeout(20_000);
  const res = await conTokenCorreo(
    c,
    (token) =>
      fetch(`${BASES_CORREO[entorno]}/users/validate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email, password }),
        redirect: "error",
        signal,
      }),
    {},
    signal,
  );
  const cuerpo = (await res.json().catch(() => null)) as { customerId?: unknown } | null;
  if (!res.ok || typeof cuerpo?.customerId !== "string") throw new Error(`MiCorreo no devolvió el id (HTTP ${res.status}). Revise el email y la contraseña.`);
  console.log(`Id de la cuenta: ${cuerpo.customerId}`);
}

main().catch((err) => {
  console.error((err as Error)?.message ?? "Error inesperado.");
  process.exitCode = 1;
});
