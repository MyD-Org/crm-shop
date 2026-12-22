import { ENTREGA_TRANSPORTISTA } from "@/lib/envios/textos";
import { useRegistro } from "@/components/MarcaProvider";
import { fmtPrecio } from "@/lib/format";
import {
  TEXTO_GRATIS,
  llegadaEstimada,
  textoGratisDesde,
  textoLineaLlegada,
  textoLlegadaAntesDeGratis,
  type EstimadoFicha,
} from "@/lib/envio-zona-textos";
import { CartelEnvioRapido } from "@/components/envio/CartelEnvioRapido";

/**
 * Fila «Envío» del resumen del carrito con el envío por zona (flag `envio-por-zona`).
 *
 * - Con costo resuelto por el servidor (la localidad entera cae en una tarifa): el importe, que YA está
 *   sumado al total, con el cartel del método y «Llega … por $X».
 * - Con un estimado «desde $X»: se muestra como orientación y NO suma al total; el costo exacto se calcula
 *   en el checkout con la dirección.
 * - Sin ninguno de los dos no dibuja nada: el resumen queda como siempre.
 * - Con una regla de envío gratis POR LOCALIDAD con mínimo (`gratisDesde`, precio final): debajo de la llegada,
 *   «Gratis desde $ Y» en color de éxito; con el mínimo alcanzado, «Llega … · Gratis» en lugar del precio
 *   (change `envio-gratis-por-zona`).
 */
export function FilaEnvioZona({
  costo,
  gratis,
  estimado,
  metodo,
  gratisDesde,
  opcion,
}: {
  costo: number | undefined;
  gratis: boolean;
  estimado: EstimadoFicha | undefined;
  /** Mínimo final (con IVA) de la regla de envío gratis de la localidad; ausente = sin regla por localidad con mínimo. */
  gratisDesde?: number;
  /** Opción de un transportista que rige: se nombra, porque se puede cambiar en el checkout. */
  opcion?: { nombre: string; entrega: "domicilio" | "sucursal" };
  /** Método resuelto por el servidor (zona exacta de «Usar mi ubicación»): cartel con su nombre y la llegada. */
  metodo?: {
    nombre?: string;
    zona: string;
    horario: { dias: number[]; horaCorte: string; margenMin: number; feriados?: string[] };
    horarioEntrega?: string;
  } | null;
}) {
  const r = useRegistro();
  if (costo !== undefined) {
    const llegada = metodo ? llegadaEstimada(metodo.horario, new Date(), true, metodo.horarioEntrega) : null;
    const sinCargo = gratis || costo === 0;
    return (
      <div data-envio-zona="costo">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Envío</dt>
          <dd className="font-medium tabular-nums text-text">{sinCargo ? "Sin cargo" : fmtPrecio(costo)}</dd>
        </div>
        {opcion && (
          <p className="mt-1 text-xs text-muted">
            {opcion.nombre}: {ENTREGA_TRANSPORTISTA[opcion.entrega].toLowerCase()}. Las demás opciones están al finalizar la compra.
          </p>
        )}
        {llegada && (
          <div className="mt-1 text-xs text-muted">
            {metodo?.nombre && (
              <div className="mb-1">
                <CartelEnvioRapido nombre={metodo.nombre} />
              </div>
            )}
            {gratisDesde !== undefined && gratis ? (
              <LineaLlegadaGratis llegada={llegada.texto} />
            ) : (
              <p>{textoLineaLlegada(llegada.texto, undefined, sinCargo ? undefined : costo)}</p>
            )}
            {gratisDesde !== undefined && !gratis && <p className="text-success">{textoGratisDesde(gratisDesde)}</p>}
            {llegada.condicion && <p className="text-success">{llegada.condicion}</p>}
          </div>
        )}
      </div>
    );
  }
  if (!estimado) return null;
  return (
    <div data-envio-zona="estimado">
      <div className="flex justify-between gap-3">
        <dt className="text-muted">Envío</dt>
        <dd className="font-medium tabular-nums text-text">
          {estimado.tipo === "desde" ? "desde " : ""}
          {fmtPrecio(estimado.precio)}
        </dd>
      </div>
      <div className="mt-1 text-xs text-muted">
        <div className="mb-1">
          <CartelEnvioRapido nombre={estimado.metodo} />
        </div>
        {gratisDesde !== undefined && gratis ? <LineaLlegadaGratis llegada={estimado.llegada.texto} /> : <p>{estimado.texto}</p>}
        {gratisDesde !== undefined && !gratis && <p className="text-success">{textoGratisDesde(gratisDesde)}</p>}
        {estimado.llegada.condicion && <p className="text-success">{estimado.llegada.condicion}</p>}
        <p>
          {estimado.tipo === "desde"
            ? r(
                "No está incluido en el total: se calcula con su dirección al finalizar la compra.",
                "No está incluido en el total: se calcula con tu dirección al finalizar la compra.",
              )
            : r("Se confirma con su dirección al finalizar la compra.", "Se confirma con tu dirección al finalizar la compra.")}
        </p>
        {estimado.avisoFeriados && <p>{estimado.avisoFeriados}</p>}
      </div>
    </div>
  );
}

/** «Llega hoy antes de las 21 hs · Gratis», con «Gratis» en color de éxito. */
function LineaLlegadaGratis({ llegada }: { llegada: string }) {
  return (
    <p>
      {textoLlegadaAntesDeGratis(llegada)}
      <span className="font-medium text-success">{TEXTO_GRATIS}</span>
    </p>
  );
}
