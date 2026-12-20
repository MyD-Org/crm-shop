import { connection } from "next/server";
import { minimoGratisDeLocalidad, textoEnvioFicha, type ConfigEnvio } from "@/lib/envio";
import { envioFichaSegunUbicacion, textosUbicacion } from "@/lib/ubicacion";
import { getMarca } from "@/lib/marca";
import { textosDe } from "@/lib/registro";
import { ubicacionDelVisitante } from "@/lib/ubicacion-servidor";
import { ubicacionExactaVerificada } from "@/lib/ubicacion-exacta";
import { claveProvincia } from "@/lib/sucursales";
import {
  estimarEnvioPorLocalidad,
  estimarEnvioPorPunto,
  gratisDesdeConIva,
  textoGratisDesde,
  type OrigenEnvio,
} from "@/lib/envio-zona-textos";
import { fmtPesosEnteros } from "@/lib/format";
import { CartelEnvioRapido } from "@/components/envio/CartelEnvioRapido";
import { SelectorUbicacion } from "@/components/ubicacion/SelectorUbicacion";
import { CLASE_TONO } from "@/components/producto/EntregaProducto";
import type { LineaDisponibilidad } from "@/lib/disponibilidad-textos";

/**
 * Texto de la fila "Envío a domicilio" de la ficha según dónde está el visitante. Componente de
 * servidor dentro de un `<Suspense>` (slot de `EntregaProducto`): lee la cookie y la dirección
 * guardada sin volver dinámica la ficha entera.
 *
 * - Sin ubicación y con envío gratis por provincias: "Ingrese su localidad" / "Ingresá tu localidad",
 *   con el trato de la marca (abre el modal).
 * - Sin envío gratis o gratis en todo el país: la regla general (la ubicación no cambia nada).
 * - Con ubicación: el texto de `textoEnvioFicha` para su provincia y localidad (regla de envío gratis por
 *   localidad); si en la provincia hay reglas por localidad y falta la localidad, se la pide.
 * - Con envío por zona y una regla por localidad con mínimo: «Gratis desde $ Y» bajo la llegada.
 * - Con retiro elegido: la regla general (sin plazo).
 * Si la lectura falla, la regla general: la ficha no se rompe.
 */
export async function EnvioProductoUbicacion({
  configEnvio,
  plazo = null,
  origen = null,
}: {
  configEnvio: ConfigEnvio;
  /** Plazo del envío (flag `disponibilidad-sucursal`): sólo se muestra si se sabe dónde está. */
  plazo?: LineaDisponibilidad | null;
  /**
   * Origen del envío de este producto (`origenDeEnvioProducto`, flag `disponibilidad-sucursal`): un método por
   * zona que despacha desde otra sucursal, o un producto que hay que traer, no se anticipa (el checkout tampoco
   * lo cobraría). null = no se conoce: la estimación de siempre.
   */
  origen?: OrigenEnvio;
}) {
  await connection();
  let resuelta;
  try {
    resuelta = await ubicacionDelVisitante();
  } catch (err) {
    console.error("[ficha] no se pudo leer la ubicación:", err);
    return <>{textoEnvioFicha(configEnvio)}</>;
  }
  // Con retiro elegido la fila de envío sigue la regla general: la ubicación derivada del local no
  // es un destino de envío y el plazo (de la zona del local) tampoco aplica.
  if (resuelta.eleccion.tipo === "retiro") return <>{textoEnvioFicha(configEnvio)}</>;
  // Envío por zona (flag `envio-por-zona`; sin él `configEnvio.metodos` no existe y esto no hace nada): con la
  // localidad del visitante se anticipa la tarifa («desde $X» si la localidad toca más de una zona) y cuándo
  // llega. La geometría no sale del servidor.
  // Con «Usar mi ubicación» (punto firmado y vigente) la tarifa es la EXACTA de su zona; si el punto no cae en
  // ninguna, queda lo de siempre (sin «desde»: la ubicación ya es exacta). Sin punto vigente, por localidad.
  const exacta = configEnvio.metodos?.length
    ? ubicacionExactaVerificada(resuelta.eleccion, claveProvincia(resuelta.ubicacion?.provincia) || null)
    : null;
  const zona = exacta
    ? estimarEnvioPorPunto(configEnvio.metodos, exacta.destino, new Date(), origen)
    : estimarEnvioPorLocalidad(configEnvio.metodos, resuelta.ubicacion, new Date(), origen);
  if (zona) {
    // Regla de envío gratis POR LOCALIDAD con mínimo (change `envio-gratis-por-zona`): «Gratis desde $ Y» (precio
    // final) debajo de la llegada. La ficha no conoce el total del carrito: siempre se muestra el mínimo.
    const minimo = resuelta.ubicacion
      ? minimoGratisDeLocalidad(configEnvio, {
          provinciaClave: resuelta.ubicacion.provincia,
          localidad: resuelta.ubicacion.localidad,
          georefId: resuelta.ubicacion.id ?? null,
        })
      : null;
    return (
      <>
        <span className="block">
          <CartelEnvioRapido nombre={zona.metodo} />
        </span>
        <span className="block font-semibold text-text">{zona.texto}</span>
        {zona.zonas && zona.zonas.length > 1 &&
          zona.zonas.map((z) => (
            <span key={z.nombre} className="block text-text">
              {z.nombre}: {fmtPesosEnteros(z.precio)}
            </span>
          ))}
        {minimo !== null && <span className="block text-success">{textoGratisDesde(gratisDesdeConIva(minimo))}</span>}
        {zona.llegada.condicion && <span className="block text-success">{zona.llegada.condicion}</span>}
        {zona.avisoFeriados && <span className="block text-xs">{zona.avisoFeriados}</span>}
        {/* Sin el plazo de despacho genérico («Despacho dentro de las 24 h hábiles»): la llegada del método
            ya dice cuándo llega y las dos líneas juntas se contradicen. */}
      </>
    );
  }
  const envio = envioFichaSegunUbicacion(configEnvio, resuelta.ubicacion);
  if (!envio) return null;
  if (envio.tipo === "texto")
    return (
      <>
        {envio.texto}
        {plazo && <span className={`block font-semibold ${CLASE_TONO[plazo.tono]}`}>{plazo.texto}</span>}
      </>
    );
  const T = textosUbicacion(textosDe((await getMarca()).registro));
  return (
    <SelectorUbicacion className="font-semibold text-accent underline underline-offset-2 hover:no-underline">
      {T.pedirEnvio}
    </SelectorUbicacion>
  );
}
