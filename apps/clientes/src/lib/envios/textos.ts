/** Textos de los transportistas para el comprador. Puro y neutro (sin trato). */

const dias = (n: number) => (n === 1 ? "1 día hábil" : `${n} días hábiles`);

/** «Demora estimada: de 2 a 5 días hábiles desde el despacho». null = el transportista no la informa. */
export function textoDemora(d: { diasMin: number | null; diasMax: number | null }): string | null {
  const hasta = d.diasMax ?? d.diasMin;
  if (hasta === null) return null;
  const desde = d.diasMin ?? hasta;
  return `Demora estimada: ${desde < hasta ? `de ${desde} a ${dias(hasta)}` : dias(hasta)} desde el despacho`;
}

export const ENTREGA_TRANSPORTISTA = { domicilio: "A domicilio", sucursal: "Retiro en sucursal del correo" } as const;

/** Título de cada opción en el checkout. */
export const TITULO_ENTREGA = { domicilio: "Envío a domicilio", sucursal: ENTREGA_TRANSPORTISTA.sucursal } as const;
