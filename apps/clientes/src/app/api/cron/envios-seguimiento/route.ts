import { NextResponse } from "next/server";
import { consultarSeguimientos } from "@/lib/envios/seguimiento";
import { bearerMatches } from "@/lib/secure-compare";

export const maxDuration = 300;

/**
 * Actualiza el seguimiento de los envíos cargados en un transportista. Lo dispara GitHub Actions cada 6 h
 * (`clientes-envios-seguimiento.yml`), autenticado con CRON_SECRET. Sin envíos por consultar no llama a nadie.
 */
export async function GET(req: Request) {
  if (!bearerMatches(req.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const r = await consultarSeguimientos();
    console.log(`[cron/envios-seguimiento] revisados=${r.revisados} errores=${r.errores}`);
    return NextResponse.json({ ok: true, ...r });
  } catch (err) {
    console.error("[cron/envios-seguimiento] error inesperado:", (err as Error)?.message ?? err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
