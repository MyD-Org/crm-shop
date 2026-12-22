import { afterAll, beforeAll, describe, expect, it } from "vitest"
import postgres from "postgres"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { TEST_DATABASE_URL, assertLocalTestDb } from "./db-url"
import { eliminarTransportista, guardarTransportista, listarTransportistas } from "@/lib/transportistas-repo"
import { guardarValoresTipicos, listarValoresTipicos } from "@/lib/categoria-datos-envio-repo"
import { eliminarMetodo, listarMetodos } from "@/lib/metodos-envio-repo"
import type { TransportistaParaGuardar } from "@/lib/transportistas"

// Migración 0122 contra Postgres real: CHECKs, permisos de `shop_app` y los repos nuevos. Datos inventados.

const TA = "tenant-transp-a"
const TB = "tenant-transp-b"
let sql: postgres.Sql

const valor = (over: Partial<TransportistaParaGuardar> = {}): TransportistaParaGuardar => ({
  proveedor: "correo-argentino", sucursalOrigen: "aaa", servicios: ["CP"], entregas: ["domicilio"], recargoPct: 0, recargoFijo: 0,
  activo: false, orden: 10, gratisAplica: true, itemAlegraId: null, itemAlegraIva: 21, ...over,
})

async function limpiar() {
  for (const t of ["catalog_datos_envio", "catalog_overlay", "categoria_datos_envio", "shop_categories", "metodos_envio", "sucursales"]) {
    await sql`DELETE FROM ${sql(t)} WHERE tenant_id IN (${TA}, ${TB})`
  }
  await sql`DELETE FROM tenants WHERE id IN (${TA}, ${TB})`
}

beforeAll(async () => {
  assertLocalTestDb(TEST_DATABASE_URL)
  sql = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
  const partes = readFileSync(fileURLToPath(new URL("../../drizzle/0122_envios_transportistas.sql", import.meta.url)), "utf8").split("--> statement-breakpoint")
  await sql.unsafe(partes[partes.length - 1])
  await limpiar()
  for (const t of [TA, TB]) {
    await sql`INSERT INTO tenants (id, name, logo_path, resend_from) VALUES (${t}, ${t}, '/logos/test.svg', 'no-responder@plataforma.example')`
    await sql`INSERT INTO sucursales (tenant_id, slug, nombre) VALUES (${t}, 'aaa', 'Sucursal A')`
  }
})
afterAll(async () => {
  if (!sql) return
  await limpiar()
  await sql.end()
})

describe("metodos_envio con transportista", () => {
  it("CHECK: cada tipo exige lo suyo", async () => {
    const insertar = (tipo: string, proveedor: string | null, provincia: string | null, origen: string | null) =>
      sql`INSERT INTO metodos_envio (tenant_id, slug, nombre, tipo, proveedor, provincia_clave, sucursal_origen)
          VALUES (${TB}, 'x', 'x', ${tipo}, ${proveedor}, ${provincia}, ${origen})`
    await expect(insertar("transportista", null, null, "aaa")).rejects.toThrow(/metodos_envio_tipo_chk/)
    await expect(insertar("transportista", "correo-argentino", null, null)).rejects.toThrow(/metodos_envio_tipo_chk/)
    await expect(insertar("tarifa_zona", null, null, null)).rejects.toThrow(/metodos_envio_tipo_chk/)
    await expect(insertar("tarifa_zona", "correo-argentino", "buenosaires", null)).rejects.toThrow(/metodos_envio_tipo_chk/)
    await expect(insertar("otro", null, "buenosaires", null)).rejects.toThrow(/metodos_envio_tipo_chk/)
  })

  it("alta, activación con CP, duplicado y borrado; invisible para el editor por zona", async () => {
    expect(await guardarTransportista(TA, null, valor({ sucursalOrigen: "zzz" }))).toMatchObject({ kind: "invalid", campo: "sucursalOrigen" })
    const alta = await guardarTransportista(TA, null, valor())
    if (alta.kind !== "ok") throw new Error("no se creó")
    const id = alta.transportista.id
    expect(await guardarTransportista(TA, null, valor())).toMatchObject({ kind: "conflict" })
    expect(await guardarTransportista(TA, id, valor({ activo: true, itemAlegraId: "9001" }))).toMatchObject({ kind: "invalid" })
    await sql`UPDATE sucursales SET cp = '7600' WHERE tenant_id = ${TA}`
    expect(await guardarTransportista(TA, id, valor({ activo: true, itemAlegraId: "9001", recargoPct: 5 }))).toMatchObject({ kind: "ok" })
    expect(await listarTransportistas(TA)).toMatchObject([{ id, activo: true, recargoPct: 5, servicios: ["CP"] }])

    expect(await listarMetodos(TA)).toEqual([])
    expect(await eliminarMetodo(TA, id)).toEqual({ kind: "not_found" })
    expect(await guardarTransportista(TB, id, valor())).toEqual({ kind: "not_found" })
    expect(await eliminarTransportista(TB, id)).toEqual({ kind: "not_found" })
    expect(await eliminarTransportista(TA, id)).toMatchObject({ kind: "conflict" })
    await guardarTransportista(TA, id, valor())
    expect(await eliminarTransportista(TA, id)).toEqual({ kind: "ok" })
  })

  it("CP de 4 dígitos", async () => {
    await expect(sql`UPDATE sucursales SET cp = 'B7600' WHERE tenant_id = ${TA}`).rejects.toThrow(/sucursales_cp_chk/)
  })
})

describe("valores típicos por categoría", () => {
  it("guarda, hereda, cuenta los productos sin datos y respeta el tenant", async () => {
    const [raiz] = await sql`INSERT INTO shop_categories (tenant_id, nombre, slug) VALUES (${TA}, 'Raíz', 'raiz') RETURNING id`
    const [hoja] = await sql`INSERT INTO shop_categories (tenant_id, nombre, slug, parent_id) VALUES (${TA}, 'Hoja', 'hoja', ${raiz.id}) RETURNING id`
    for (const [alegraId, visible] of [["1", true], ["2", true], ["3", false]] as const) {
      await sql`INSERT INTO catalog_overlay (tenant_id, alegra_id, categoria_id, visible) VALUES (${TA}, ${alegraId}, ${hoja.id}, ${visible})`
    }
    const v = { pesoKg: 1.5, altoCm: 10, anchoCm: 20, largoCm: 30 }
    expect(await guardarValoresTipicos(TB, raiz.id, v)).toBe(false)
    expect(await guardarValoresTipicos(TA, raiz.id, { ...v, pesoKg: 9 })).toBe(true)
    expect(await guardarValoresTipicos(TA, raiz.id, v)).toBe(true)
    expect(await listarValoresTipicos(TA)).toEqual([
      { id: raiz.id, ruta: "Raíz", propio: v, heredadoDe: null, sinDatos: 0 },
      { id: hoja.id, ruta: "Raíz › Hoja", propio: null, heredadoDe: "Raíz", sinDatos: 2 },
    ])
    await guardarValoresTipicos(TA, raiz.id, null)
    expect((await listarValoresTipicos(TA))[1].heredadoDe).toBeNull()
  })
})

it("shop_app lee lo necesario y no escribe", async () => {
  const como = async (stmt: string) => {
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe("SET LOCAL ROLE shop_app")
        await tx.unsafe(stmt)
      })
      return "ok"
    } catch (e) {
      return (e as { code?: string }).code
    }
  }
  expect(await como("SELECT * FROM public.categoria_datos_envio LIMIT 1")).toBe("ok")
  expect(await como("SELECT cp FROM public.sucursales LIMIT 1")).toBe("ok")
  expect(await como("SELECT tenant_id, alegra_id, peso_kg, alto_cm, ancho_cm, largo_cm FROM public.catalog_datos_envio LIMIT 1")).toBe("ok")
  expect(await como("DELETE FROM public.categoria_datos_envio")).toBe("42501")
  expect(await como("UPDATE public.catalog_datos_envio SET peso_kg = 1")).toBe("42501")
})
