/** Mail «Ya puede seguir su envío», con el número que anotó el operador. Puro. Trato de la marca (`registro`). */
import { escapeHtml as e } from "../escape-html";
import { COLORES_MAIL_DEFAULT, FUENTE_MAIL, pieTexto, tarjetaMail, type ColoresMail } from "../mail-layout";
import { textosDe, type Registro } from "../registro";

export function armarMailSeguimiento(i: {
  numero: string;
  transportista: string;
  tracking: string;
  /** Seguimiento público del transportista; null = sin botón. */
  url: string | null;
  comercio: string;
  registro: Registro;
  sitioUrl: string | null;
  logoUrl?: string | null;
  colores?: ColoresMail;
}): { subject: string; html: string; text: string } {
  const r = textosDe(i.registro);
  const c = i.colores ?? COLORES_MAIL_DEFAULT;
  const titulo = r("Ya puede seguir su envío", "Ya podés seguir tu envío");
  const bajada = r(
    `Preparamos su pedido ${i.numero} para enviarlo por ${i.transportista}.`,
    `Preparamos tu pedido ${i.numero} para enviarlo por ${i.transportista}.`,
  );
  const aclaracion = "El seguimiento puede tardar unas horas en mostrar el primer movimiento.";
  const boton = "Seguir el envío";
  const cuerpoHtml = `
      <tr><td style="padding:20px 32px 0;font-family:${FUENTE_MAIL};color:#1c2733">
        <p style="margin:0 0 8px;font-size:20px;line-height:1.3;font-weight:700">${e(titulo)}</p>
        <p style="margin:0 0 12px;font-size:15px;line-height:1.55">${e(bajada)}</p>
        <p style="margin:0 0 12px;font-size:15px;line-height:1.55">Número de seguimiento: <strong>${e(i.tracking)}</strong></p>
        <p style="margin:0;font-size:14px;line-height:1.55;color:#77808a">${e(aclaracion)}</p>
      </td></tr>${
        i.url
          ? `
      <tr><td align="center" style="padding:24px 32px 0">
        <a href="${e(i.url)}" style="display:inline-block;background:${c.marca};color:${c.sobreMarca};font-family:${FUENTE_MAIL};font-size:15px;font-weight:600;text-decoration:none;padding:12px 24px;border-radius:8px">${e(boton)}</a>
      </td></tr>`
          : ""
      }`;
  return {
    subject: `${titulo}: pedido ${i.numero}`,
    html: tarjetaMail({ preheader: bajada, logoUrl: i.logoUrl, nombreComercio: i.comercio, colores: c, cuerpoHtml, pie: [], sitioUrl: i.sitioUrl }),
    text: [titulo, "", bajada, `Número de seguimiento: ${i.tracking}`, aclaracion, ...(i.url ? ["", `${boton}: ${i.url}`] : []), "", ...pieTexto(i.comercio, i.sitioUrl)].join("\n"),
  };
}
