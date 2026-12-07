import { notFound, redirect } from "next/navigation";
import { AvisoSeccionCaida } from "@/components/mi-cuenta/cuenta-corriente/AvisoSeccionCaida";
import { ComprobantesPagos } from "@/components/mi-cuenta/cuenta-corriente/ComprobantesPagos";
import { PagosSeccion } from "@/components/mi-cuenta/cuenta-corriente/PagosSeccion";
import { accesoFacturacion } from "@/lib/acceso-facturacion";
import { identidadActual } from "@/lib/auth";
import { listarDelCliente } from "@/lib/comprobantes/repo";
import { contactoPorId } from "@/lib/contactos-espejo";
import { esCuentaPrincipal } from "@/lib/cuenta-alegra";
import { getPagosPage } from "@/lib/cuenta-corriente/erp-cc";
import { motivoAlegra } from "@/lib/cuenta-corriente/mensajes";
import { datosTenant } from "@/lib/cuenta-corriente/tenant-cc";
import { contactoWhatsApp } from "@/lib/cuenta-corriente/whatsapp";
import { rutaIngreso } from "@/lib/ingreso";
import { getMarca } from "@/lib/marca";
import { RUTAS_MI_CUENTA, seccionDesplegada } from "@/lib/mi-cuenta-nav";
import { comprobantesR2Config } from "@/lib/r2";
import { shopTenantId } from "@/lib/tenant";

/**
 * Pagos: una sola tabla con los recibos del cliente vinculado (de a 10, con
 * "Cargar más") y, arriba, los pagos que informó y siguen en revisión; el
 * detalle con las facturas imputadas y el PDF en un visor dentro de la página.
 * "Informar pago" sólo con el almacenamiento de comprobantes configurado
 * (CMP-5). Sólo cuenta corriente
 * (`accesoFacturacion`): sin vínculo o de contado ⇒ 404.
 *
 * Con cuenta de Alegra secundaria no hay "Informar pago" ni historial de informados: los
 * comprobantes de cuenta corriente están keyed por `codigocliente` sin cuenta (D4 de
 * `shop-contactos-alegra-mdp`). El informe por pedido sigue en el detalle del pedido.
 */
export default async function PagosPage() {
  if (!seccionDesplegada("pagos")) notFound();
  const { clerkUserId, cliente } = await identidadActual();
  if (!clerkUserId && !cliente) redirect(rutaIngreso(RUTAS_MI_CUENTA.pagos));

  // Sin acceso (sin vínculo o de contado) la sección no existe: ni Alegra ni `public`.
  if (!cliente || !(await accesoFacturacion())) notFound();

  const codigo = cliente.codigocliente;
  const comprobantes = comprobantesR2Config() !== null && esCuentaPrincipal();
  const [paginaR, tenantR, contactoR, comprobantesR] = await Promise.allSettled([
    getPagosPage(codigo),
    datosTenant(),
    contactoPorId(codigo),
    comprobantes ? listarDelCliente(shopTenantId(), codigo, 0) : Promise.resolve(null),
  ]);
  for (const [bloque, r] of [
    ["pagos", paginaR],
    ["tenant", tenantR],
    ["contacto", contactoR],
    ["comprobantes", comprobantesR],
  ] as const) {
    // Sólo el motivo técnico: nunca el cuerpo de Alegra ni datos del contacto.
    if (r.status === "rejected") console.error(`mi-cuenta/pagos: ${bloque} caído (${motivoAlegra(r.reason)})`);
  }

  // Los más recientes (primera página): los que están en revisión van en la
  // tabla y todos sirven de aviso anti-duplicados en "Informar pago". Si el
  // historial no se pudo leer, el botón se ofrece igual.
  const informados =
    comprobantesR.status === "fulfilled" && comprobantesR.value ? comprobantesR.value.comprobantes : [];
  // Informar pago no depende de Alegra: se ofrece aunque los pagos no carguen.
  const bloqueComprobantes = comprobantes && <ComprobantesPagos ultimos={informados} />;
  if (paginaR.status === "rejected") {
    return (
      <div className="flex flex-col gap-8">
        {bloqueComprobantes}
        <AvisoSeccionCaida que="pagos" registro={(await getMarca()).registro} />
      </div>
    );
  }

  // Razón social y CUIT del espejo si se pudo leer; si no, los de la identidad.
  const contacto = contactoR.status === "fulfilled" ? contactoR.value : null;
  const whatsapp = contactoWhatsApp(tenantR.status === "fulfilled" ? tenantR.value : null, {
    razonsocial: contacto?.nombre ?? cliente.razonsocial,
    cuit: contacto?.identificacion ?? cliente.cuit,
  });

  return (
    <div className="flex flex-col gap-8">
      {bloqueComprobantes}
      <PagosSeccion primeraPagina={paginaR.value} informados={informados} whatsapp={whatsapp} />
    </div>
  );
}
