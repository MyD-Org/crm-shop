import { notFound } from "next/navigation"
import { accesoSeccion } from "@/lib/secciones-acceso"

export const dynamic = "force-dynamic"

// Mostrador: consulta de productos en el local. Sin la sección, sin flag o sin configuración activa
// → 404. La búsqueda llega en una próxima versión.
export default async function MostradorPage() {
  if (!(await accesoSeccion("mostrador"))) notFound()

  return (
    <div className="p-4 md:p-6">
      {/* pl-10 md:pl-0: en mobile corre el título para que no lo tape el botón ☰ del sidebar. */}
      <h1 className="pl-10 md:pl-0 text-lg font-semibold" style={{ color: "var(--ink)" }}>Mostrador</h1>
      <p className="mt-4 text-sm" style={{ color: "var(--ink-soft)" }}>
        La consulta de productos estará disponible en una próxima versión.
      </p>
    </div>
  )
}
