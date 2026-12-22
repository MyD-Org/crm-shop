import type { TransportePedidoVista } from "@/lib/envios/vista-pedido";

/** Envío por transportista en el detalle del pedido: quién lo lleva, el número y los movimientos que informa. */
export function SeguimientoEnvio({ transporte: t }: { transporte: TransportePedidoVista }) {
  const s = t.seguimiento;
  return (
    <div className="mt-2 text-sm" data-envio-transportista>
      <p className="text-text">
        {t.nombre} · {t.entrega}
      </p>
      {!s && <p className="text-muted">{t.demora ? `${t.demora}. ` : ""}El número de seguimiento aparece acá cuando se despacha.</p>}
      {s && (
        <>
          <p className="mt-1 text-text">
            Número de seguimiento: <span className="font-semibold tabular-nums">{s.numero}</span>
          </p>
          {s.url && (
            <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
              Consultar en la web del transportista
            </a>
          )}
          {s.eventos.length > 0 && (
            <ol className="mt-3 flex flex-col gap-2 border-l border-border pl-3">
              {s.eventos.map((e, i) => (
                <li key={`${e.fecha}-${i}`}>
                  <p className="text-text">{e.evento}</p>
                  <p className="text-xs text-muted">{[e.fecha, e.lugar].filter(Boolean).join(" · ")}</p>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}
