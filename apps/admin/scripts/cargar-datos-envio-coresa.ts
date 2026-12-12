/**
 * Carga los datos de envío (peso y medidas con embalaje, unidad mínima, unidades por caja master) de
 * los productos de Coresa en `catalog_datos_envio` (migraciones 0107 y 0116), desde el índice de
 * productos del proveedor (JSON: array de filas con `SKU`, `Marca`, `Medidas Venta (cm)`,
 * `Peso Venta (kg)`, `Peso Caja Master (kg)`, `Unidad Mínima`, `Caja Master`). El índice vive FUERA
 * del repo (repo público) y nunca se commitea; el log tampoco.
 *
 * Cruce: `catalog_products.code` sin el sufijo de marca (-MCL, -CHINT, -WDM, -UNV, -DCK, -INT, -KNG,
 * -PWS, -JDV) = `SKU` del índice. Ronin no tiene sufijo conocido: no se cruza; el reporte trae un
 * diagnóstico (códigos iguales al SKU e histograma de sufijos candidatos) para decidir.
 *
 * Medidas: sólo de la caja de venta ("Medidas Venta"), nunca de la master.
 * Peso (`pesoDeCoresa`, con tests): "Peso Venta" si es > 0 ('declarado'); si no, peso master ÷
 * unidades por master ('derivado_master', estimado), descartado si da > 30 kg o una densidad
 * > 8 kg/dm³ con las medidas de venta. Un peso menor a 0,001 kg se guarda como 0,001 (el mínimo de
 * la columna). Declarado y derivado que difieren más de 3x se
 * listan (se carga el declarado). La lógica es `planearCargaCoresa` (pura).
 *
 * Dry-run por defecto: sin --aplicar sólo LEE (catálogo del tenant + datos de envío actuales) e
 * imprime el reporte. Nunca pisa un dato cargado a mano (`fuente = 'manual'`). Idempotente. No
 * avisa al Shop: estos datos no viajan a la tienda.
 *
 *   DATABASE_URL="<conexión de la base>" npx tsx scripts/cargar-datos-envio-coresa.ts --tenant <id> --indice <archivo.json>            # dry-run
 *   DATABASE_URL="<conexión de la base>" npx tsx scripts/cargar-datos-envio-coresa.ts --tenant <id> --indice <archivo.json> --aplicar
 *
 * Opcional: --log <archivo.jsonl> (fuera del repo) escribe una línea por producto planeado
 * ({tipo:"cargar", alegraId, code, datos, cambia}), por peso descartado ({tipo:"descartado", ...}) y
 * por diferencia declarado/derivado ({tipo:"diferencia", ...}).
 */
import { readFileSync, writeFileSync } from "node:fs"
import { and, asc, eq, gt, sql } from "drizzle-orm"
import { getDb } from "../src/db"
import { catalogDatosEnvio, catalogProducts } from "../src/db/schema"
import {
  diagnosticoSinSufijo,
  normalizarSku,
  planearCargaCoresa,
  skuCoresaDeCodigo,
  type DatosEnvio,
  type FilaCoresa,
} from "../src/lib/catalogo-datos-envio"
import { guardarDatosEnvio } from "../src/lib/catalogo-datos-envio-repo"

const LOTE = 1000

function valor(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag)
  return i >= 0 ? argv[i + 1] : undefined
}

async function main() {
  const argv = process.argv.slice(2)
  const tenant = valor(argv, "--tenant")
  const indice = valor(argv, "--indice")
  if (!tenant || !indice) throw new Error("Uso: --tenant <id> --indice <archivo.json> [--aplicar] [--log <archivo.jsonl>]")
  const aplicar = argv.includes("--aplicar")
  const log = valor(argv, "--log")

  const filas = JSON.parse(readFileSync(indice, "utf8")) as FilaCoresa[]
  if (!Array.isArray(filas)) throw new Error("El índice tiene que ser un array de filas")

  const productos: { alegraId: string; code: string | null }[] = []
  let desde = ""
  for (;;) {
    const lote = await getDb()
      .select({ alegraId: catalogProducts.alegraId, code: catalogProducts.code })
      .from(catalogProducts)
      .where(and(eq(catalogProducts.tenantId, tenant), gt(catalogProducts.alegraId, desde)))
      .orderBy(asc(catalogProducts.alegraId))
      .limit(LOTE)
    if (lote.length === 0) break
    productos.push(...lote)
    desde = lote[lote.length - 1].alegraId
  }

  // Lo que hay hoy, para contar las filas que cambiarían (sólo lectura). El dry-run se corre ANTES
  // de migrar 0116: sin la columna `peso_origen`, se supone lo que hará el backfill (con peso →
  // 'declarado', o 'manual' si la fila es manual).
  const [{ hay }] = await getDb().execute<{ hay: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'catalog_datos_envio'
                      AND column_name = 'peso_origen') AS hay`)
  if (!hay) console.log("Aviso: la base todavía no tiene la migración 0116 (peso_origen); se simula su backfill.")
  if (!hay && aplicar) throw new Error("Aplique la migración 0116 antes de correr con --aplicar.")
  const actuales = new Map<string, Omit<DatosEnvio, "updatedAt">>()
  const t = catalogDatosEnvio
  const existentes = await getDb()
    .select({
      alegraId: t.alegraId,
      pesoKg: t.pesoKg,
      pesoOrigen: hay ? t.pesoOrigen : sql<string | null>`NULL`,
      altoCm: t.altoCm,
      anchoCm: t.anchoCm,
      largoCm: t.largoCm,
      unidadMinima: t.unidadMinima,
      unidadesPorCaja: t.unidadesPorCaja,
      fuente: t.fuente,
    })
    .from(t)
    .where(eq(t.tenantId, tenant))
  for (const f of existentes) {
    const n = (v: string | null) => (v === null ? null : Number(v))
    const origenSimulado = f.pesoKg === null ? null : f.fuente === "manual" ? "manual" : "declarado"
    actuales.set(f.alegraId, {
      pesoKg: n(f.pesoKg),
      pesoOrigen: (hay ? f.pesoOrigen : origenSimulado) as DatosEnvio["pesoOrigen"],
      altoCm: n(f.altoCm),
      anchoCm: n(f.anchoCm),
      largoCm: n(f.largoCm),
      unidadMinima: f.unidadMinima,
      unidadesPorCaja: f.unidadesPorCaja,
      fuente: f.fuente as DatosEnvio["fuente"],
    })
  }

  const plan = planearCargaCoresa(productos, filas)
  const c = plan.cargar
  const cuenta = (f: (d: (typeof c)[number]["datos"]) => boolean) => c.filter((x) => f(x.datos)).length
  const clave = (d: Omit<DatosEnvio, "updatedAt">) =>
    JSON.stringify([d.pesoKg, d.pesoOrigen, d.altoCm, d.anchoCm, d.largoCm, d.unidadMinima, d.unidadesPorCaja, d.fuente])
  let nuevas = 0
  let cambian = 0
  let manuales = 0
  const cambia = new Set<string>()
  for (const x of c) {
    const antes = actuales.get(x.alegraId)
    if (!antes) {
      nuevas++
      cambia.add(x.alegraId)
    } else if (antes.fuente === "manual") manuales++
    else if (clave(antes) !== clave(x.datos)) {
      cambian++
      cambia.add(x.alegraId)
    }
  }

  const ej = (xs: string[], n = 8) => (xs.length ? ` (ej.: ${xs.slice(0, n).join(", ")})` : "")
  console.log(`Productos del tenant: ${productos.length}. Filas del índice: ${filas.length}. Con datos de envío hoy: ${actuales.size}.`)
  console.log(`Cruzados con datos (a cargar): ${c.length}`)
  console.log(`  JDV (Jadever) cruzados: ${c.filter((x) => x.code.toUpperCase().endsWith("-JDV")).length}`)
  console.log(`  con medidas: ${cuenta((d) => d.altoCm !== null)}`)
  console.log(`  con peso: ${cuenta((d) => d.pesoKg !== null)}`)
  console.log(`    declarado: ${cuenta((d) => d.pesoOrigen === "declarado")}`)
  console.log(`    derivado de la caja master (estimado): ${cuenta((d) => d.pesoOrigen === "derivado_master")}`)
  console.log(`    llevados al mínimo de 0,001 kg: ${cuenta((d) => d.pesoKg === 0.001)}`)
  console.log(`  con peso y medidas: ${cuenta((d) => d.pesoKg !== null && d.altoCm !== null)}`)
  console.log(`  con unidad mínima: ${cuenta((d) => d.unidadMinima !== null)}`)
  console.log(`  con caja master: ${cuenta((d) => d.unidadesPorCaja !== null)}`)
  console.log(`Derivados descartados: ${plan.pesosDescartados.length}`)
  for (const motivo of ["mayor_30kg", "densidad"] as const) {
    const xs = plan.pesosDescartados.filter((d) => d.motivo === motivo)
    console.log(`  ${motivo}: ${xs.length}${ej(xs.map((d) => `${d.code}=${d.derivado}`), 5)}`)
  }
  console.log(
    `Declarado y derivado con más de 3x de diferencia (se carga el declarado): ${plan.diferencias.length}${ej(
      plan.diferencias.map((d) => `${d.code} ${d.declarado}/${d.derivado}`),
      5,
    )}`,
  )
  console.log(`Sin el SKU en el índice: ${plan.sinMatch.length}${ej(plan.sinMatch)}`)
  console.log(`En el índice pero sin datos de envío: ${plan.sinDatos.length}`)
  console.log(`SKU repetido con datos distintos (no se carga): ${plan.ambiguos.length}${ej(plan.ambiguos)}`)

  // Ronin: sin sufijo conocido. Cuántos SKUs Ronin cruzan hoy y qué sufijos aparecen en el catálogo.
  const skusRonin = filas
    .filter((f) => typeof f.Marca === "string" && f.Marca.trim().toLowerCase() === "ronin" && typeof f.SKU === "string")
    .map((f) => f.SKU as string)
  const cruzados = new Set(c.map((x) => normalizarSku(skuCoresaDeCodigo(x.code) ?? "")))
  const roninSinCruce = skusRonin.filter((s) => !cruzados.has(normalizarSku(s))).length
  const diag = diagnosticoSinSufijo(productos, skusRonin)
  const sufijos = Object.entries(diag.porSufijo).sort((a, b) => b[1] - a[1])
  console.log(`Ronin: ${skusRonin.length} filas en el índice. Ronin sin cruce: ${roninSinCruce}.`)
  console.log(`  códigos del catálogo iguales a un SKU Ronin: ${diag.exactos}`)
  console.log(`  sufijos candidatos (<SKU>-X): ${sufijos.length ? sufijos.slice(0, 10).map(([s, n]) => `${s}=${n}`).join(", ") : "ninguno"}`)

  console.log(`Filas que cambiarían con --aplicar: ${nuevas + cambian} (nuevas: ${nuevas}, actualizadas: ${cambian}); manuales que no se tocan: ${manuales}.`)

  if (log) {
    const lineas = [
      ...c.map((x) => JSON.stringify({ tipo: "cargar", ...x, cambia: cambia.has(x.alegraId) })),
      ...plan.pesosDescartados.map((d) => JSON.stringify({ tipo: "descartado", ...d })),
      ...plan.diferencias.map((d) => JSON.stringify({ tipo: "diferencia", ...d })),
    ]
    writeFileSync(log, lineas.join("\n") + "\n")
  }

  if (!aplicar) {
    console.log("\nDry-run: no se escribió nada. Agregue --aplicar para cargar.")
    return
  }
  const escritas = await guardarDatosEnvio(tenant, c.map(({ alegraId, datos }) => ({ alegraId, datos })))
  console.log(`\nEscritas: ${escritas} (las que no se escribieron tienen un dato cargado a mano).`)
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
