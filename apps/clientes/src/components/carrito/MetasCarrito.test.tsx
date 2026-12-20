import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MetasCarrito } from "./MetasCarrito";
import type { MetaCarrito } from "@/lib/metas-carrito";

const meta = (id: MetaCarrito["id"], soloEn?: MetaCarrito["soloEn"]): MetaCarrito => ({
  id,
  texto: `meta ${id}`,
  pct: 50,
  alcanzada: false,
  aria: id,
  ...(soloEn ? { soloEn } : {}),
});

/** Las clases de cada elemento con `data-meta`, y las del recuadro que las apila. */
function clases(html: string) {
  const recuadro = /^<div class="([^"]*)"/.exec(html)?.[1] ?? "";
  const porMeta = Object.fromEntries([...html.matchAll(/<div class="([^"]*)" data-meta="([^"]+)"/g)].map((m) => [m[2], m[1]]));
  return { recuadro, porMeta };
}

describe("MetasCarrito: dónde se ve cada meta", () => {
  it("una meta sólo de celular se oculta en computadora y una sólo de computadora en celular", () => {
    const { recuadro, porMeta } = clases(
      renderToStaticMarkup(<MetasCarrito metas={[meta("envio"), meta("compra-0", "mobile"), meta("compra-1", "desktop")]} />),
    );
    expect(porMeta.envio).not.toMatch(/hidden/);
    expect(porMeta["compra-0"]).toMatch(/(^|\s)md:hidden/);
    expect(porMeta["compra-1"]).toMatch(/max-md:hidden/);
    // Hay una que se ve siempre: el recuadro no se oculta.
    expect(recuadro).not.toMatch(/hidden/);
  });

  it("si todas se ocultan en el mismo tamaño, el recuadro también (no queda un recuadro vacío)", () => {
    const { recuadro } = clases(renderToStaticMarkup(<MetasCarrito metas={[meta("compra-0", "desktop"), meta("compra-1", "desktop")]} />));
    expect(recuadro).toMatch(/max-md:hidden/);
  });
});
