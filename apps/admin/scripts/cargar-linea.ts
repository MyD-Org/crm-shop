/**
 * Carga (o actualiza) el catálogo de una línea de productos del Mostrador desde una carpeta local.
 *
 * La carpeta tiene un `linea.json` con la forma de `Linea` (src/lib/mostrador/lineas.ts), donde cada
 * `src` es una ruta dentro de la carpeta y cada producto va por código: «codigo:ABC», o
 * «codigo:ABC#blanco frio» para una variante (`variante_clave`). El script valida el contenido, busca
 * el producto vigente en esa base, sube los archivos al bucket público con el hash en el nombre
 * (volver a correrlo no sube lo que ya está) y guarda la línea en `mostrador_lineas`.
 *
 * Si algún producto no está a la venta no guarda, salvo con --incompleta: esas variantes no se ven.
 *
 * Dry-run por defecto: valida y dice qué haría. La carpeta va FUERA del repo: tiene material de marca.
 *
 *   npx tsx --env-file=<env con DATABASE_URL y R2_SHOP_MEDIA_*> scripts/cargar-linea.ts \
 *     --tenant <id> --carpeta <ruta> [--orden 1] [--apagada] [--incompleta] [--aplicar]
 */
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { and, eq, inArray, isNull, ne, or } from "drizzle-orm"
import { getDb } from "../src/db"
import { catalogProducts } from "../src/db/schema"
import { conMedios, conProductos, problemasDeLinea, productosDeLinea, resolverProducto, type Linea } from "../src/lib/mostrador/lineas"
import { guardarLinea } from "../src/lib/mostrador/lineas-repo"
import { basePublicaFotos, getShopMediaR2 } from "../src/lib/shop-media"

const TIPOS: Record<string, string> = {
  ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml",
}
const MAX_BYTES = 12 * 1024 * 1024

async function main() {
  const argv = process.argv.slice(2)
  const valor = (flag: string) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
  const tenant = valor("--tenant")
  const carpeta = valor("--carpeta")
  if (!tenant || !/^[a-z0-9-]+$/.test(tenant) || !carpeta) throw new Error("Faltan --tenant <id> y --carpeta <ruta>")
  const aplicar = argv.includes("--aplicar")

  const crudo: unknown = JSON.parse(readFileSync(path.join(carpeta, "linea.json"), "utf8"))
  const problemas = problemasDeLinea(crudo)
  if (problemas.length > 0) throw new Error(`linea.json no se puede cargar:\n- ${problemas.join("\n- ")}`)
  const linea = crudo as Linea

  const archivos = new Map<string, { ruta: string; tipo: string }>()
  const conClaves = conMedios(linea, (src) => {
    const ruta = path.resolve(carpeta, src)
    if (!ruta.startsWith(path.resolve(carpeta) + path.sep) || !existsSync(ruta)) throw new Error(`No está el archivo ${src}`)
    const ext = path.extname(ruta).toLowerCase()
    if (!TIPOS[ext]) throw new Error(`${src}: formato no admitido`)
    const datos = readFileSync(ruta)
    if (datos.length > MAX_BYTES) throw new Error(`${src}: pesa más de ${MAX_BYTES / 1024 / 1024} MB`)
    const hash = createHash("sha256").update(datos).digest("hex").slice(0, 20)
    const key = `lineas/${tenant}/${linea.slug}/${hash}${ext}`
    archivos.set(key, { ruta, tipo: TIPOS[ext] })
    return key
  })

  const pedidos = productosDeLinea(linea)
  const codigos = pedidos.flatMap((x) => x.match(/^codigo:([^#]+)/)?.[1] ?? [])
  const p = catalogProducts
  const vigentes = await getDb().select({ id: p.alegraId, codigo: p.code, variante: p.varianteClave }).from(p).where(and(
    eq(p.tenantId, tenant), eq(p.status, "active"), isNull(p.reemplazadoPorAlegraId), ne(p.tipo, "padre"),
    or(inArray(p.code, codigos), inArray(p.alegraId, pedidos)),
  ))
  const faltan = pedidos.filter((x) => resolverProducto(x, vigentes) === null)
  const contenido = conProductos(conClaves, (x) => resolverProducto(x, vigentes) ?? x)
  console.log(`${linea.nombre}: ${linea.escenas.length} escenas, ${linea.familias.length} productos, ${pedidos.length} variantes, ${archivos.size} archivos.`)
  if (faltan.length > 0) console.log(`No están a la venta, o el código se repite: ${faltan.join(", ")}`)
  if (!aplicar) return console.log("Sin --aplicar no se sube ni se guarda nada.")

  if (faltan.length > 0 && !argv.includes("--incompleta")) throw new Error("No se guardó nada. Con --incompleta se carga igual.")

  const r2 = getShopMediaR2()
  const base = basePublicaFotos()
  if (!r2 || !base) throw new Error("Faltan las variables R2_SHOP_MEDIA_*")
  let subidos = 0
  const pendientes = [...archivos]
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let x = pendientes.pop(); x; x = pendientes.pop()) {
      const [key, { ruta, tipo }] = x
      if ((await fetch(`${base}/${key}`, { method: "HEAD" })).ok) continue
      await r2.put(key, new Uint8Array(readFileSync(ruta)), { contentType: tipo })
      subidos += 1
    }
  }))
  await guardarLinea(tenant, contenido, { orden: Number(valor("--orden") ?? 0), activa: !argv.includes("--apagada") })
  console.log(`Listo: ${subidos} archivos subidos, línea «${linea.slug}» guardada.`)
}

main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
