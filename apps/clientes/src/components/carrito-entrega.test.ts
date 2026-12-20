import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Guardas de fuente del carrito con la elección "Enviar a" (sin DOM en los tests): con retiro el
 * carrito cotiza como retiro, SIN provincia (la provincia pisaría la sucursal elegida) y sin la
 * barra de envío gratis (la page le pasa `provincia = null`).
 */
const SRC = fileURLToPath(new URL("..", import.meta.url));
const leer = (...p: string[]) => readFileSync(join(SRC, ...p), "utf8");

describe("carrito según la elección", () => {
  const cliente = leer("components", "CarritoClient.tsx");

  it("cotiza con el entregaTipo recibido (default retiro) y sólo manda provincia en envío", () => {
    expect(cliente).toMatch(/entregaTipo = "retiro"/);
    expect(cliente).toMatch(
      /useCotizacion\(\{\s*entregaTipo,\s*conProgresoCuotas: true,\s*cupon,\s*\.\.\.\(entregaTipo === "envio" && destinoEnvio \? \{ destino: destinoEnvio \} : \{\}\),\s*\.\.\.\(entregaTipo === "envio" && provincia \? \{ provincia \} : \{\}\),\s*\.\.\.\(entregaTipo === "retiro" && sucursalRetiro \? \{ sucursalRetiro \} : \{\}\),\s*\.\.\.\(pagoTransferencia \?\? \{\}\),\s*\}\)/,
    );
    expect(cliente).not.toMatch(/useCotizacion\(\{\s*entregaTipo: "retiro"/);
  });

  it("con Transferencia cotiza a su precio y muestra también el de otros medios", () => {
    expect(cliente).toContain('pagoTransferencia ? "Total con transferencia" : "Total"');
    expect(cliente).toMatch(/activo: Boolean\(pagoTransferencia\)/);
    expect(cliente).toContain("con otros medios");
    // La regla vive en lib/pago-transferencia-servidor.ts: la comparten la página y la hoja del carrito.
    const page = leer("app", "carrito", "page.tsx");
    expect(page).toContain("pagoTransferenciaDelVisitante(cliente, entregaTipo)");
    const regla = leer("lib", "pago-transferencia-servidor.ts");
    expect(regla).toContain("m.slug === SLUG_TRANSFERENCIA && m.activo");
    expect(regla).toContain("esCompradorCuentaCorriente(cliente) || (cliente ? Boolean(await listaPrivadaDelComprador()");
  });

  it("la barra de envío gratis usa la provincia recibida (null con retiro) y la localidad del destino", () => {
    expect(cliente).toMatch(/progresoEnvioGratis\(\s*subtotal,\s*\{ provinciaClave: provincia, localidad: destinoEnvio\?\.localidad/);
  });

  it("la page deriva entregaTipo/provincia de la elección con entregaDelCarrito", () => {
    const page = leer("app", "carrito", "page.tsx");
    expect(page).toContain("entregaDelCarrito(eleccion)");
    expect(page).toContain("entregaTipo={entregaTipo}");
    expect(page).not.toContain("?.ubicacion?.provincia");
  });

  it("con retiro cotiza con el mismo local que el checkout (venta sin stock: las mismas líneas a pedido)", () => {
    const page = leer("app", "carrito", "page.tsx");
    expect(page).toContain(
      'entregaTipo === "retiro" ? ((await opcionesCheckoutDelVisitante().catch(() => null))?.localInicial ?? null) : null;',
    );
    expect(page).toContain("sucursalRetiro={sucursalRetiro}");
    // El checkout arranca con ese mismo `localInicial` (salvo una elección válida, que ya es la zona).
    expect(leer("lib", "checkout-ubicacion.ts")).toContain('localRetiro: sucursalElegida ?? e.localInicial ?? "",');
  });
});
