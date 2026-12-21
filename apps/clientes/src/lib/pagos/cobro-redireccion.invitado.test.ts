import { vi, expect } from "vitest";
import { describirMatrizAislamiento, pedido } from "@/test/aislamiento-invitado";
import type { DuenoPedidos, PedidoParaPago } from "@/lib/pedidos";

/**
 * Cobro por redirección (`POST /api/pagos/[proveedor]` de Nave, `iniciarCobroConRedireccion`) para el
 * invitado: la misma matriz de aislamiento que el resto de los endpoints del pedido. El camino feliz es
 * un pedido ya pagado: llegó al repositorio con la llave del invitado sin abrir ninguna intención.
 */

// Marca que trata de usted (pisa la de `test/setup-flags.ts`, que trata de vos): la matriz espera usted.
vi.mock("@/lib/marca", async () => {
  const base = await import("@/lib/marca-base");
  return { ...base, getMarca: vi.fn(async () => ({ ...base.MARCA_POR_DEFECTO, registro: "usted" as const })) };
});

const { identidadActual, permitirAsync, repoLlamadas, crearPago } = vi.hoisted(() => ({
  identidadActual: vi.fn(),
  permitirAsync: vi.fn(),
  repoLlamadas: [] as DuenoPedidos[],
  crearPago: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ identidadActual }));
vi.mock("@/lib/rate-limit", () => ({ permitirAsync }));
vi.mock("@/lib/medios-pago-repo", () => ({ leerMediosPagoTolerante: async () => [{ slug: "nave" }] }));
vi.mock("@/lib/pedidos", async (original) => {
  const real = await original<typeof import("@/lib/pedidos")>();
  return {
    motivoNoCobrable: real.motivoNoCobrable,
    VENTANA_PAGO_MS: real.VENTANA_PAGO_MS,
    getPedidoParaPago: async (id: string, dueno: DuenoPedidos) => {
      repoLlamadas.push(dueno);
      if (!(await import("@/test/aislamiento-invitado")).abre(id, dueno)) return null;
      return {
        id,
        numero: "PED-1",
        total: 100,
        pagoEstado: "pagado",
        pagoMetodo: "nave",
        clienteEmail: "comprador@cliente.example",
        facturacionTipoDoc: null,
        facturacionNroDoc: null,
        cuotas: 1,
        estado: "pendiente",
        creadoEn: new Date(),
      } satisfies PedidoParaPago;
    },
    reservarIntento: vi.fn(),
    fijarReferenciaIntento: vi.fn(),
    cerrarIntentoSinPago: vi.fn(),
    registrarErrorIntento: vi.fn(),
    detalleCredencialesRechazadas: vi.fn(),
  };
});
vi.mock("./credenciales", async (orig) => ({
  ...(await orig<typeof import("./credenciales")>()),
  hayCuentaConfigurada: () => true,
}));
vi.mock("@/lib/pagos", async (orig) => ({
  ...(await orig<typeof import("@/lib/pagos")>()),
  proveedorPago: () => ({ id: "nave", cuenta: "igz", configurado: () => true, crearPago, consultarPago: vi.fn(), cancelarPago: vi.fn() }),
}));

import { iniciarCobroConRedireccion } from "./cobro-redireccion";

describirMatrizAislamiento({
  nombre: "POST /api/pagos/[proveedor] con redirección (iniciarCobroConRedireccion)",
  identidad: identidadActual,
  permitir: permitirAsync,
  repoLlamadas,
  conCuerpo: true,
  llamar: ({ token, pedidoId, tokenEnCuerpo }) =>
    iniciarCobroConRedireccion("nave", pedido("/api/pagos/nave", { token, tokenEnCuerpo, cuerpo: { pedidoId } })),
  esFeliz: async (r) => {
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "pagado", yaEstaba: true });
    expect(crearPago).not.toHaveBeenCalled();
  },
});
