import { NextResponse } from "next/server";
import { envioPorZonaHabilitado } from "@/lib/envio-zona-flag";
import { leerTransportistas } from "@/lib/envios/repo";
import { sucursalesDe } from "@/lib/envios/tarifas";
import { ipDelRequest } from "@/lib/ip-cliente";
import { PROVINCIAS_AR } from "@/lib/provincias";
import { permitirAsync } from "@/lib/rate-limit";
import { claveProvincia } from "@/lib/sucursales";

const MAX_POR_MINUTO = 30;
const PROVINCIAS = new Set(PROVINCIAS_AR.map((p) => claveProvincia(p)));

/**
 * GET /api/envios/sucursales?proveedor=&provincia= — sucursales del transportista donde el comprador puede
 * retirar. Dato público del transportista, con caché de 24 h y límite por IP. Sólo de un transportista activo.
 */
export async function GET(req: Request) {
  if (!(await permitirAsync(`envios-sucursales:${ipDelRequest(req) ?? "sin-ip"}`, MAX_POR_MINUTO, 60_000))) {
    return NextResponse.json({ error: "Demasiadas consultas." }, { status: 429 });
  }
  const { searchParams } = new URL(req.url);
  const proveedor = searchParams.get("proveedor") ?? "";
  const provincia = searchParams.get("provincia") ?? "";
  if (!PROVINCIAS.has(provincia)) return NextResponse.json({ error: "Provincia no válida." }, { status: 400 });

  const activo = (await envioPorZonaHabilitado())
    ? (await leerTransportistas()).find((t) => t.proveedor === proveedor && t.entregas.includes("sucursal"))
    : undefined;
  if (!activo) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  try {
    return NextResponse.json({ sucursales: await sucursalesDe(proveedor, activo.cuenta, provincia) });
  } catch {
    // El motivo ya lo registró el adaptador.
    return NextResponse.json({ error: "No disponible" }, { status: 502 });
  }
}
