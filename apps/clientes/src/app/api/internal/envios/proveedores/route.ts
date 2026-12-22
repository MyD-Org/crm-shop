import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { crmSucursales } from "@/db/crm";
import { idsProveedoresEnvio, proveedorEnvio } from "@/lib/envios";
import { bearerMatches } from "@/lib/secure-compare";
import { shopTenantId } from "@/lib/tenant";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * GET /api/internal/envios/proveedores — contrato CRM → Shop: qué transportistas conoce esta tienda y para qué
 * sucursales tiene credenciales. Nunca devuelve una credencial. Bearer `SHOP_CRM_SECRET`.
 */
export async function GET(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.SHOP_CRM_SECRET)) return json({ error: "unauthorized" }, 401);
  const sucursales = await getDb()
    .select({ slug: crmSucursales.slug })
    .from(crmSucursales)
    .where(and(eq(crmSucursales.tenantId, shopTenantId()), eq(crmSucursales.activa, true)));
  return json({
    ok: true,
    proveedores: idsProveedoresEnvio().map((id) => ({
      id,
      cuentas: sucursales.map((s) => s.slug).filter((slug) => proveedorEnvio(id, slug)?.configurado()),
    })),
  });
}
