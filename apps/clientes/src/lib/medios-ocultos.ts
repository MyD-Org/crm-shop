/**
 * Medios de pago ocultos por tienda (`SHOP_MEDIOS_OCULTOS`, variable de entorno del proyecto de Vercel,
 * sólo servidor): lista de slugs separados por coma. Un medio oculto no se ofrece (checkout, crear o
 * cambiar medio, cotizar, precios públicos), pero lo que pasa después de elegirlo (cobro de un pedido
 * ya creado, webhook, conciliación, Mi cuenta) sigue andando: así una tienda deja de ofrecer un
 * procesador sin cortar los pagos en curso. Se aplica en `mediosSegunComprador`/`mediosSegunPublico`.
 *
 * Valores esperados: Luz Atlántica `mercadopago`, Central Led `nave`. Sin la variable, nada se oculta.
 * Lo que no parece un slug se descarta; un slug que no existe no coincide con ningún medio.
 */
const SLUG = /^[a-z0-9_-]{1,40}$/;

export function mediosOcultos(env: Record<string, string | undefined> = process.env): ReadonlySet<string> {
  const crudo = env.SHOP_MEDIOS_OCULTOS;
  if (!crudo) return new Set();
  return new Set(
    crudo
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => SLUG.test(s)),
  );
}
