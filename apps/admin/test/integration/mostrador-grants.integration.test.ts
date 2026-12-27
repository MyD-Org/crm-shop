import { afterAll, describe, expect, it } from "vitest"
import postgres from "postgres"
import { TEST_DATABASE_URL, assertLocalTestDb } from "./db-url"

// Migraciones 0123 a 0128 contra Postgres real: la configuración, los pedidos y el espejo son sólo
// del CRM. El rol de la tienda (`shop_app`) no lee ni escribe (42501).
assertLocalTestDb(TEST_DATABASE_URL)
const sql = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} })

afterAll(async () => {
  await sql.end()
})

const comoShop = (consulta: string) =>
  sql.begin(async (tx) => {
    await tx.unsafe("SET LOCAL ROLE shop_app")
    return tx.unsafe(consulta)
  })

describe("shop_app y las tablas del Mostrador", () => {
  it.each([
    "SELECT * FROM public.mostrador_config",
    "DELETE FROM public.mostrador_config",
    "UPDATE public.mostrador_config SET activo = true",
    "SELECT * FROM public.mostrador_pedidos",
    "DELETE FROM public.mostrador_pedidos",
    "SELECT * FROM public.mostrador_codigos",
    "INSERT INTO public.mostrador_codigos SELECT * FROM public.mostrador_codigos",
    "SELECT * FROM public.mostrador_lineas",
    "SELECT * FROM public.mostrador_clientes",
    "INSERT INTO public.mostrador_clientes SELECT * FROM public.mostrador_clientes",
    "SELECT codigo_barras, iva_porcentaje, unidad FROM public.catalog_alegra_precios_cuenta",
  ])("%s → 42501", async (consulta) => {
    await expect(comoShop(consulta)).rejects.toMatchObject({ code: "42501" })
  })
})
