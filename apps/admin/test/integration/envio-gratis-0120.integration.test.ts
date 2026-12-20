import { describe, it, expect, beforeEach, afterAll } from "vitest"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { sql } from "drizzle-orm"
import { getDb } from "@/db"
import { activarRegla, borrarRegla, guardarRegla, listarReglas } from "@/lib/envio-gratis-repo"
import { seedTenant, truncateAll } from "./helpers"

/**
 * Migración 0120 y repo de reglas de envío gratis por zona (change `envio-gratis-por-zona`, R1)
 * contra la base real de test: copia desde `reglas_venta`, CHECK, UNIQUE parciales, cascada, GRANT a
 * `shop_app`, y el repo (CRUD, proyección D9 en la misma transacción, geodatos best-effort y 23505).
 *
 * La migración corre UNA vez en el global-setup sobre una base vacía: los bloques de copia y de
 * GRANT se leen del .sql y se vuelven a correr acá sobre datos sembrados. Datos inventados.
 */

const MIGRACION = fileURLToPath(new URL("../../drizzle/0120_envio_gratis_reglas.sql", import.meta.url))
const bloques = readFileSync(MIGRACION, "utf8").split("--> statement-breakpoint")
const bloque = (marca: RegExp) => {
  const b = bloques.find((x) => marca.test(x))
  if (!b) throw new Error(`0120: no encontré el bloque ${marca}`)
  return b
}
const COPIA = bloque(/-- copia:/)
const GRANTS = bloque(/DO \$\$/)

const A = "tenant-a"
const B = "tenant-b"

beforeEach(async () => {
  await truncateAll()
  await seedTenant(A)
  await seedTenant(B)
})
afterAll(async () => {
  await truncateAll()
})

const db = () => getDb()
const ejecutar = (texto: string) => db().execute(sql.raw(texto))

async function configurarViejo(tenant: string, set: string) {
  await db().execute(sql`insert into reglas_venta (tenant_id) values (${tenant}) on conflict do nothing`)
  await ejecutar(`update reglas_venta set ${set} where tenant_id = '${tenant}'`)
}

const columnasGratis = async (tenant: string) =>
  (
    await db().execute(
      sql`select envio_gratis_activo, envio_gratis_alcance, envio_gratis_provincias, envio_gratis_minimo_modo, envio_gratis_minimo from reglas_venta where tenant_id = ${tenant}`,
    )
  )[0]

async function reglaCruda(tenant: string, nombre = "R"): Promise<string> {
  const r = await db().execute(sql`insert into envio_gratis_reglas (tenant_id, nombre) values (${tenant}, ${nombre}) returning id`)
  return (r[0] as { id: string }).id
}

const destinoLocalidad = (regla: string, tenant: string, georef: string) =>
  db().execute(
    sql`insert into envio_gratis_regla_destinos (regla_id, tenant_id, tipo, provincia_clave, georef_id, etiqueta, nombre_norm) values (${regla}, ${tenant}, 'localidad', 'buenosaires', ${georef}, 'Mar del Plata — Buenos Aires', 'mardelplata')`,
  )

describe("0120: copia desde reglas_venta", () => {
  it("país + desde 50000 → una regla «Envío gratis» con un destino país", async () => {
    await configurarViejo(A, "envio_gratis_activo = true, envio_gratis_alcance = 'pais', envio_gratis_minimo_modo = 'desde', envio_gratis_minimo = 50000")
    const antes = await columnasGratis(A)
    await ejecutar(COPIA)
    const reglas = await listarReglas(A)
    expect(reglas).toEqual([
      { id: expect.any(String), nombre: "Envío gratis", activo: true, orden: 0, minimo: 50000, destinos: [{ tipo: "pais", provinciaClave: null, georefId: null, etiqueta: null, abreviaturas: [] }] },
    ])
    expect(await columnasGratis(A)).toEqual(antes)
  })

  it("provincias + sin mínimo → mínimo null y un destino por provincia", async () => {
    await configurarViejo(A, "envio_gratis_activo = true, envio_gratis_alcance = 'provincias', envio_gratis_provincias = '{buenosaires,cordoba}', envio_gratis_minimo_modo = 'sin_minimo'")
    await ejecutar(COPIA)
    const [r] = await listarReglas(A)
    expect(r.minimo).toBeNull()
    expect(r.destinos.map((d) => [d.tipo, d.provinciaClave])).toEqual([
      ["provincia", "buenosaires"],
      ["provincia", "cordoba"],
    ])
  })

  it("gratis apagado → sin reglas y columnas intactas", async () => {
    await configurarViejo(A, "envio_gratis_alcance = 'pais', envio_gratis_minimo_modo = 'desde', envio_gratis_minimo = 1000")
    const antes = await columnasGratis(A)
    await ejecutar(COPIA)
    expect(await listarReglas(A)).toEqual([])
    expect(await columnasGratis(A)).toEqual(antes)
  })

  it("GRANT SELECT de las dos tablas a shop_app", async () => {
    await ejecutar(GRANTS)
    const r = await db().execute(
      sql`select has_table_privilege('shop_app', 'public.envio_gratis_reglas', 'SELECT') as a, has_table_privilege('shop_app', 'public.envio_gratis_regla_destinos', 'SELECT') as b, has_table_privilege('shop_app', 'public.envio_gratis_reglas', 'INSERT') as c`,
    )
    expect(r[0]).toEqual({ a: true, b: true, c: false })
  })
})

describe("0120: CHECK, UNIQUE y cascada", () => {
  it("una localidad repetida entre reglas del mismo tenant se rechaza", async () => {
    const r1 = await reglaCruda(A, "Uno")
    const r2 = await reglaCruda(A, "Dos")
    await destinoLocalidad(r1, A, "0642008001")
    await expect(destinoLocalidad(r2, A, "0642008001")).rejects.toThrow()
  })

  it("«Todo el país» en otro tenant se acepta; dos veces en el mismo, no", async () => {
    const ra = await reglaCruda(A)
    const rb = await reglaCruda(B)
    await db().execute(sql`insert into envio_gratis_regla_destinos (regla_id, tenant_id, tipo) values (${ra}, ${A}, 'pais')`)
    await db().execute(sql`insert into envio_gratis_regla_destinos (regla_id, tenant_id, tipo) values (${rb}, ${B}, 'pais')`)
    const ra2 = await reglaCruda(A, "Otra")
    await expect(db().execute(sql`insert into envio_gratis_regla_destinos (regla_id, tenant_id, tipo) values (${ra2}, ${A}, 'pais')`)).rejects.toThrow()
  })

  it("destinos mal formados violan el CHECK", async () => {
    const r = await reglaCruda(A)
    await expect(db().execute(sql`insert into envio_gratis_regla_destinos (regla_id, tenant_id, tipo, provincia_clave) values (${r}, ${A}, 'pais', 'cordoba')`)).rejects.toThrow()
    await expect(db().execute(sql`insert into envio_gratis_regla_destinos (regla_id, tenant_id, tipo) values (${r}, ${A}, 'provincia')`)).rejects.toThrow()
    await expect(
      db().execute(sql`insert into envio_gratis_regla_destinos (regla_id, tenant_id, tipo, provincia_clave, georef_id, etiqueta, nombre_norm) values (${r}, ${A}, 'localidad', 'buenosaires', 'abc', 'X', 'x')`),
    ).rejects.toThrow()
    await expect(db().execute(sql`insert into envio_gratis_regla_destinos (regla_id, tenant_id, tipo) values (${r}, ${A}, 'barrio')`)).rejects.toThrow()
    await expect(db().execute(sql`insert into envio_gratis_reglas (tenant_id, nombre, minimo) values (${A}, 'X', 0)`)).rejects.toThrow()
    await expect(db().execute(sql`insert into envio_gratis_reglas (tenant_id, nombre) values (${A}, '  ')`)).rejects.toThrow()
  })

  it("borrar la regla borra sus destinos", async () => {
    const r = await reglaCruda(A)
    await destinoLocalidad(r, A, "0642008001")
    await db().execute(sql`delete from envio_gratis_reglas where id = ${r}`)
    const n = await db().execute(sql`select count(*)::int as n from envio_gratis_regla_destinos`)
    expect(n[0]).toEqual({ n: 0 })
  })
})

const MDP = { tipo: "localidad", georefId: "0642008001", etiqueta: "Mar del Plata — Buenos Aires", abreviaturas: ["MDP"] }
const BBOX = { sur: -38.1, oeste: -57.7, norte: -37.9, este: -57.5 }
const conGeo = async (locs: { georefId: string }[]) => locs.map((l) => ({ ...l, centro: { lat: -38, lon: -57.55 }, bbox: BBOX }))
const sinGeo = async (locs: { georefId: string }[]) => locs.map((l) => ({ ...l, centro: null, bbox: null }))
const caido = async (): Promise<never> => {
  throw new Error("georef caído")
}

describe("repo de reglas de envío gratis", () => {
  it("crea, proyecta en la misma transacción y lista; las localidades no se proyectan", async () => {
    const prov = await guardarRegla(A, null, { nombre: "Provincia", minimo: 50000, destinos: [{ tipo: "provincia", provincia: "Buenos Aires" }] }, sinGeo)
    expect(prov).toMatchObject({ kind: "ok", regla: { nombre: "Provincia", minimo: 50000 } })
    expect(await columnasGratis(A)).toEqual({
      envio_gratis_activo: true,
      envio_gratis_alcance: "provincias",
      envio_gratis_provincias: ["buenosaires"],
      envio_gratis_minimo_modo: "desde",
      envio_gratis_minimo: "50000.00",
    })

    const mdp = await guardarRegla(A, null, { nombre: "Mar del Plata", minimo: "82644,63", destinos: [MDP] }, conGeo)
    expect(mdp).toMatchObject({ kind: "ok", regla: { minimo: 82644.63, destinos: [{ tipo: "localidad", provinciaClave: "buenosaires", abreviaturas: ["mdp"] }] } })
    expect((await columnasGratis(A)).envio_gratis_minimo).toBe("50000.00")

    const fila = await db().execute(sql`select tenant_id, nombre_norm, bbox_sur, centro_lat from envio_gratis_regla_destinos where tipo = 'localidad'`)
    expect(fila[0]).toEqual({ tenant_id: A, nombre_norm: "mardelplata", bbox_sur: "-38.100000", centro_lat: "-38.000000" })
    expect((await listarReglas(A)).map((r) => r.nombre)).toEqual(["Mar del Plata", "Provincia"])
    expect(await listarReglas(B)).toEqual([])
  })

  it("editar con los geodatos caídos conserva el rectángulo previo; una localidad nueva queda sin él", async () => {
    const r = await guardarRegla(A, null, { nombre: "Costa", destinos: [MDP] }, conGeo)
    if (r.kind !== "ok") throw new Error("no se creó")
    const BATAN = { tipo: "localidad", georefId: "0642008002", etiqueta: "Batán — Buenos Aires" }
    const e = await guardarRegla(A, r.regla.id, { nombre: "Costa", destinos: [MDP, BATAN] }, caido)
    expect(e.kind).toBe("ok")
    const filas = await db().execute(sql`select georef_id, bbox_sur from envio_gratis_regla_destinos order by georef_id`)
    expect([...filas]).toEqual([
      { georef_id: "0642008001", bbox_sur: "-38.100000" },
      { georef_id: "0642008002", bbox_sur: null },
    ])
  })

  it("una localidad que ya está en otra regla → conflict (409) sin cambios", async () => {
    await guardarRegla(A, null, { nombre: "Costa", destinos: [MDP] }, sinGeo)
    const r = await guardarRegla(A, null, { nombre: "Otra", destinos: [MDP] }, sinGeo)
    expect(r).toEqual({ kind: "conflict", campo: "destinos", error: "La localidad «Mar del Plata» ya está en la regla «Costa». Quítela de una de las dos." })
    expect(await listarReglas(A)).toHaveLength(1)
  })

  it("formato inválido → invalid (400)", async () => {
    expect(await guardarRegla(A, null, { nombre: "", destinos: [MDP] }, sinGeo)).toMatchObject({ kind: "invalid", campo: "nombre" })
  })

  it("23505 de la base (destino ajeno por drift de tenant) → conflict tipado", async () => {
    const ajena = await reglaCruda(B)
    await destinoLocalidad(ajena, A, "0642008001")
    const r = await guardarRegla(A, null, { nombre: "Costa", destinos: [MDP] }, sinGeo)
    expect(r).toMatchObject({ kind: "conflict", campo: "destinos" })
    expect(await listarReglas(A)).toEqual([])
  })

  it("una regla de otro tenant: editar, activar y borrar → not_found sin cambios", async () => {
    const r = await guardarRegla(B, null, { nombre: "Ajena", destinos: [{ tipo: "pais" }] }, sinGeo)
    if (r.kind !== "ok") throw new Error("no se creó")
    expect(await guardarRegla(A, r.regla.id, { nombre: "Mía", destinos: [{ tipo: "pais" }] }, sinGeo)).toEqual({ kind: "not_found" })
    expect(await activarRegla(A, r.regla.id, false)).toEqual({ kind: "not_found" })
    expect(await borrarRegla(A, r.regla.id)).toEqual({ kind: "not_found" })
    expect(await listarReglas(B)).toMatchObject([{ nombre: "Ajena", activo: true }])
  })

  it("desactivar y borrar reescriben la proyección", async () => {
    const r = await guardarRegla(A, null, { nombre: "Nacional", minimo: null, destinos: [{ tipo: "pais" }] }, sinGeo)
    if (r.kind !== "ok") throw new Error("no se creó")
    expect(await columnasGratis(A)).toMatchObject({ envio_gratis_activo: true, envio_gratis_alcance: "pais", envio_gratis_minimo_modo: "sin_minimo" })

    expect(await activarRegla(A, r.regla.id, false)).toMatchObject({ kind: "ok", regla: { activo: false } })
    expect(await columnasGratis(A)).toMatchObject({ envio_gratis_activo: false, envio_gratis_alcance: null })

    await activarRegla(A, r.regla.id, true)
    expect(await borrarRegla(A, r.regla.id)).toEqual({ kind: "ok" })
    expect(await columnasGratis(A)).toMatchObject({ envio_gratis_activo: false })
    expect(await db().execute(sql`select count(*)::int as n from envio_gratis_regla_destinos`)).toEqual([{ n: 0 }])
  })
})
