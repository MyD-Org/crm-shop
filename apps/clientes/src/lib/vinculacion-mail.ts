/**
 * Mail con el código para vincular la cuenta de cliente.
 *
 * Mismo esqueleto que el mail de comprobantes (`comprobantes/mail.ts`: tarjeta
 * de 440px, franja arriba, nombre de la tienda como sobretítulo), pero con los
 * colores del tema azul de la tienda (`[data-theme="calido-azul"]` en
 * globals.css): lo recibe el cliente, no el backoffice. Se renderiza en clientes de correo: tablas y
 * estilos inline, fuera del DS.
 *
 * Decisiones:
 *  - El código es lo único que la persona viene a buscar: va grande, en una
 *    caja propia, con cifras tabulares y separado en dos grupos de 3 para
 *    leerlo y tipearlo sin perderse. En el texto plano y el asunto va entero,
 *    sin espacio, para que el autocompletado del celular lo tome.
 *  - Preheader oculto con el código y el vencimiento: es lo que se ve en la
 *    bandeja sin abrir el mail.
 *  - "Cuenta de cliente" y no "cuenta corriente": el mail también les llega a
 *    los clientes de contado.
 */

import { escapeHtml } from "./escape-html";
import type { Marca } from "./marca-base";
import { COLORES_MAIL_DEFAULT, FUENTE_MAIL, pieTexto, RUTA_LOGO_MAIL, tarjetaMail, type ColoresMail } from "./mail-layout";
import { textosDe, type Registro } from "./registro";

export interface MailCodigoVinculacion {
  subject: string;
  html: string;
  text: string;
}

/** "123456" → "123 456". Otros largos quedan como vienen. */
function agrupar(codigo: string): string {
  return /^\d{6}$/.test(codigo) ? `${codigo.slice(0, 3)} ${codigo.slice(3)}` : codigo;
}

/** Ruta del logo para mails de Central (vive en `mail-layout.ts`, que la reconoce para fijarle el tamaño). */
export { RUTA_LOGO_MAIL };

/**
 * Logo de los mails de una marca: el `logoMailUrl` que cargó (PNG/JPG absoluto) o, sólo si es la
 * tienda de Central (`recursosCentral`), el de siempre (URL absoluta: un mail no puede usar rutas
 * relativas, y el dominio no va escrito en el repo; null sin `sitio`). Una marca propia sin logo de mail va sin logo (el mail pone su nombre en
 * texto) y NUNCA con el de Central.
 */
export function urlLogoMarca(
  marca: Pick<Marca, "recursosCentral" | "logoMailUrl">,
  sitio = process.env.NEXT_PUBLIC_SITE_URL,
): string | null {
  if (marca.logoMailUrl) return marca.logoMailUrl;
  if (!marca.recursosCentral || !sitio) return null;
  try {
    return new URL(RUTA_LOGO_MAIL, sitio).toString();
  } catch {
    return null;
  }
}

export function armarMailCodigoVinculacion(input: {
  codigo: string;
  /** Trato de la marca (`lib/registro.ts`): sale de la misma marca que da el logo y el nombre. */
  registro: Registro;
  vigenciaMin: number;
  tienda: string;
  /** null = sin logo: va el nombre de la tienda en texto, como antes. */
  logoUrl?: string | null;
  /** Colores de la marca del sitio (`getColoresMail()`); default, los de Central. */
  colores?: ColoresMail;
  /** `urlSitioMail()`: si está, el pie lleva un link al sitio. */
  sitioUrl?: string | null;
}): MailCodigoVinculacion {
  const e = escapeHtml;
  const c = input.colores ?? COLORES_MAIL_DEFAULT;
  const { codigo, vigenciaMin, tienda, logoUrl, sitioUrl } = input;
  const r = textosDe(input.registro);
  const vence = `Vence en ${vigenciaMin} minutos.`;
  const aviso = r(
    "Si no lo pidió, ignore este mensaje: nadie puede acceder a su cuenta sin este código.",
    "Si no lo pediste, ignorá este mensaje: nadie puede entrar a tu cuenta sin este código.",
  );

  const subject = r(`${codigo} es su código para vincular su cuenta`, `${codigo} es tu código para vincular tu cuenta`);

  const cuerpoHtml = `
      <tr><td style="padding:20px 32px 0;font-family:${FUENTE_MAIL};color:#1c2733">
        <p style="margin:0 0 8px;font-size:20px;line-height:1.3;font-weight:700">${e(r("Vincule su cuenta", "Vinculá tu cuenta"))}</p>
        <p style="margin:0;font-size:15px;line-height:1.55;color:#77808a">${e(
          r(
            "Use este código para asociar su cuenta de cliente a su usuario de la tienda.",
            "Usá este código para asociar tu cuenta de cliente a tu usuario de la tienda.",
          ),
        )}</p>
      </td></tr>
      <tr><td style="padding:24px 32px 0">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${c.cajaFondo};border:1px solid ${c.cajaBorde};border-radius:10px">
          <tr><td align="center" style="padding:20px 16px 18px">
            <div style="font-family:${FUENTE_MAIL};font-size:34px;line-height:1;font-weight:700;letter-spacing:0.12em;color:${c.cajaTexto};font-variant-numeric:tabular-nums;white-space:nowrap">${e(agrupar(codigo))}</div>
            <div style="font-family:${FUENTE_MAIL};font-size:13px;line-height:1.4;color:#77808a;margin-top:12px">${e(vence)}</div>
          </td></tr>
        </table>
      </td></tr>`;

  const html = tarjetaMail({
    preheader: `${r("Su código es", "Tu código es")} ${codigo}. ${vence}`,
    logoUrl,
    nombreComercio: tienda,
    colores: c,
    cuerpoHtml,
    pie: [aviso],
    sitioUrl,
  });

  const text = [
    r(
      `Su código para vincular su cuenta en la tienda de ${tienda} es ${codigo}.`,
      `Tu código para vincular tu cuenta en la tienda de ${tienda} es ${codigo}.`,
    ),
    vence,
    ``,
    ...pieTexto(tienda, sitioUrl, [aviso]),
  ].join("\n");

  return { subject, html, text };
}
