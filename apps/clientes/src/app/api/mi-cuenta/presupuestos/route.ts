import { esLimiteAlegra } from "@/lib/cuenta-corriente/alegra-cc";
import { PRESUPUESTOS_PAGE_SIZE, getPresupuestosPage } from "@/lib/cuenta-corriente/erp-cc";
import { paramsPresupuestos } from "@/lib/cuenta-corriente/filtros";
import { jsonNoStore, requerirCuentaCorriente } from "@/lib/cuenta-corriente/guard";
import { mensajesCuentaCorriente, motivoAlegra } from "@/lib/cuenta-corriente/mensajes";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";

/**
 * Páginas de presupuestos para "Cargar más" y los filtros de Mi cuenta →
 * Presupuestos. `GET ?start&estado(aceptado|sin_aceptar)&desde&hasta` →
 * `{ presupuestos, total }`, de a 30.
 *
 * Portado de apps/admin/src/app/api/portal/presupuestos/route.ts. Los filtros
 * los resuelve Alegra. El cliente sale de la identidad, nunca del query.
 */
export async function GET(request: Request) {
  const guard = await requerirCuentaCorriente();
  if (guard.error) return guard.error;

  const params = paramsPresupuestos(new URL(request.url).searchParams);
  if (params.error !== undefined) return jsonNoStore({ error: params.error }, { status: 400 });

  try {
    const pagina = await getPresupuestosPage(
      guard.cliente.codigocliente,
      params.start,
      PRESUPUESTOS_PAGE_SIZE,
      params.filtros,
    );
    return jsonNoStore(pagina);
  } catch (err) {
    const { ALEGRA_OCUPADO, PRESUPUESTOS_CAIDOS } = mensajesCuentaCorriente(textosDe((await getMarca()).registro));
    if (esLimiteAlegra(err)) return jsonNoStore({ error: ALEGRA_OCUPADO }, { status: 503 });
    // Sólo el motivo técnico: nunca el cuerpo de Alegra ni datos del contacto.
    console.error(`mi-cuenta/presupuestos: Alegra falló (${motivoAlegra(err)})`);
    return jsonNoStore({ error: PRESUPUESTOS_CAIDOS }, { status: 502 });
  }
}
