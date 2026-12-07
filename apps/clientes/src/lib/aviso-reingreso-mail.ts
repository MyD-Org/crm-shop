/**
 * Mail «Volvió a estar disponible» del aviso de reingreso. Puro (sin red): el cron lo arma y lo manda
 * con `enviarEmail`. Usa el layout común (`mail-layout.ts`); todo dato variable pasa por `escapeHtml`.
 * Texto con el trato de la marca (`registro`, `lib/registro.ts`): la versión de usted sale tal cual
 * de `MAIL` (`aviso-reingreso-textos.ts`) y la de vos va al lado, en `r(…)`. Lleva el enlace de baja en el pie y las cabeceras `List-Unsubscribe` y
 * `List-Unsubscribe-Post` (RFC 8058, baja de un clic). No incluye datos de otras personas.
 */
import { escapeHtml as e } from "./escape-html";
import { MAIL } from "./aviso-reingreso-textos";
import { COLORES_MAIL_DEFAULT, FUENTE_MAIL, pieTexto, tarjetaMail, type ColoresMail } from "./mail-layout";
import { textosDe, type Registro } from "./registro";

export interface MailAviso {
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
}

/** Enlace a la página de baja (confirma con un botón) y al endpoint de un clic. */
export function enlacesBaja(sitio: string, token: string): { pagina: string; unClic: string } {
  const t = encodeURIComponent(token);
  return { pagina: `${sitio}/baja-aviso/${t}`, unClic: `${sitio}/api/aviso-reingreso/baja?token=${t}` };
}

export function armarMailAviso(i: {
  /** Nombre del producto (con la opción, si es una variante). */
  nombreProducto: string;
  /** Ficha absoluta del producto (de la variante, si la hay). */
  urlProducto: string;
  /** URL absoluta de la raíz del sitio (`urlSitioMail()`), sin barra final. */
  sitioUrl: string;
  tokenBaja: string;
  comercio: string;
  /** Trato de la marca del sitio (`lib/registro.ts`). */
  registro: Registro;
  logoUrl?: string | null;
  /** Colores de la marca del sitio (`getColoresMail()`); default, los de Central. */
  colores?: ColoresMail;
}): MailAviso {
  const { pagina, unClic } = enlacesBaja(i.sitioUrl, i.tokenBaja);
  const c = i.colores ?? COLORES_MAIL_DEFAULT;
  const r = textosDe(i.registro);
  const bajada = r(
    MAIL.bajada(i.nombreProducto),
    `El producto que nos consultaste volvió a estar disponible: ${i.nombreProducto}.`,
  );
  const pieMotivo = r(
    MAIL.pieMotivo,
    "Recibís este mensaje porque pediste que te avisáramos cuando este producto volviera a estar disponible.",
  );
  const pieUnaVez = r(MAIL.pieUnaVez, "Te lo mandamos una sola vez.");
  const pieBaja = r(MAIL.pieBaja, "Si ya no querés recibir este aviso, podés darte de baja:");

  const cuerpoHtml = `
      <tr><td style="padding:20px 32px 0;font-family:${FUENTE_MAIL};color:#1c2733">
        <p style="margin:0 0 8px;font-size:20px;line-height:1.3;font-weight:700">${e(MAIL.titulo)}</p>
        <p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#1c2733">${e(bajada)}</p>
        <p style="margin:0;font-size:14px;line-height:1.55;color:#77808a">${e(MAIL.aclaracion)}</p>
      </td></tr>
      <tr><td align="center" style="padding:24px 32px 0">
        <a href="${e(i.urlProducto)}" style="display:inline-block;background:${c.marca};color:${c.sobreMarca};font-family:${FUENTE_MAIL};font-size:15px;font-weight:600;text-decoration:none;padding:12px 24px;border-radius:8px">${e(MAIL.boton)}</a>
      </td></tr>
      <tr><td style="padding:16px 32px 0;font-family:${FUENTE_MAIL};font-size:12px;line-height:1.55;color:#77808a">
        ${e(pieBaja)} <a href="${e(pagina)}" style="color:#77808a;text-decoration:underline">${e(pagina.replace(/^https?:\/\//, ""))}</a>
      </td></tr>`;

  const html = tarjetaMail({
    preheader: MAIL.preheader(i.nombreProducto),
    logoUrl: i.logoUrl,
    nombreComercio: i.comercio,
    colores: c,
    cuerpoHtml,
    pie: [pieMotivo, pieUnaVez],
    sitioUrl: i.sitioUrl,
  });

  const text = [
    MAIL.titulo,
    "",
    bajada,
    MAIL.aclaracion,
    "",
    `${MAIL.boton}: ${i.urlProducto}`,
    "",
    `${pieBaja} ${pagina}`,
    "",
    ...pieTexto(i.comercio, i.sitioUrl, [pieMotivo, pieUnaVez]),
  ].join("\n");

  return {
    subject: MAIL.asunto(i.nombreProducto),
    html,
    text,
    headers: {
      "List-Unsubscribe": `<${unClic}>, <${pagina}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}
