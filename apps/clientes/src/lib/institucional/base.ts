/**
 * Texto base de las páginas institucionales: genérico, con el trato de la marca (vos o usted,
 * `marca.registro`; CLAUDE.md «Registro por marca»), sin datos de ninguna empresa (ni nombres propios, ni teléfonos, domicilios, montos
 * o plazos). La marca entra solo por `marca.nombre`; el correo y el WhatsApp, solo
 * si el comercio los cargó. Función pura, así los tests cubren el texto sin DOM.
 *
 * Borrador sujeto a revisión: cada comercio debe reemplazarlo con su información
 * real desde `/editar-paginas` antes de publicar. No agregar plazos, beneficios ni
 * promesas legales acá.
 */
import type { DatosLegales } from "@/data/home-defaults";
import { hrefWhatsapp } from "@/data/footer";
import type { Bloque } from "@/lib/legales/comun";
import { textosDe, type Registro } from "@/lib/registro";
import type { SlugInstitucional } from "./paginas";

const aviso = (nombre: string): Bloque => ({
  titulo: "Aviso",
  parrafos: [
    `Este texto es un borrador sujeto a revisión. ${nombre} puede reemplazarlo en cualquier momento con su información propia.`,
  ],
});

export function base(
  slug: SlugInstitucional,
  marca: { nombre: string; registro: Registro },
  datos: Pick<DatosLegales, "email">,
  whatsapp: string,
): Bloque[] {
  const nombre = marca.nombre;
  const r = textosDe(marca.registro);
  switch (slug) {
    case "preguntas-frecuentes":
      return [
        {
          titulo: "¿Cómo realizo una compra?",
          parrafos: [
            r(
              "Seleccione los productos que le interesan, agréguelos al carrito y siga los pasos del pedido. Al finalizar recibirá la confirmación de su compra.",
              "Elegí los productos que te interesan, sumalos al carrito y seguí los pasos del pedido. Al finalizar vas a recibir la confirmación de tu compra.",
            ),
          ],
        },
        {
          titulo: "¿Qué medios de pago puedo usar?",
          parrafos: [
            r(
              "Los medios de pago disponibles se muestran al momento de confirmar el pedido. Elija el que le resulte más conveniente.",
              "Los medios de pago disponibles se muestran al momento de confirmar el pedido. Elegí el que te resulte más conveniente.",
            ),
          ],
        },
        {
          titulo: "¿Cómo recibo mi pedido?",
          parrafos: [
            r(
              "Puede elegir la entrega o el retiro, según las opciones disponibles para su pedido. Consulte la sección de envíos y devoluciones para conocer los detalles.",
              "Podés elegir la entrega o el retiro, según las opciones disponibles para tu pedido. Consultá la sección de envíos y devoluciones para conocer los detalles.",
            ),
          ],
        },
        {
          titulo: "¿Qué hago si tengo una consulta?",
          parrafos: [
            r(
              `Comuníquese con ${nombre} por los medios de contacto indicados en este sitio y le responderemos a la brevedad.`,
              `Escribile a ${nombre} por los medios de contacto indicados en este sitio y te respondemos a la brevedad.`,
            ),
          ],
        },
        aviso(nombre),
      ];
    case "garantia":
      return [
        {
          titulo: "Garantía de los productos",
          parrafos: [
            `Los productos comercializados por ${nombre} cuentan con la garantía legal que corresponde a cada caso, según la normativa vigente y las condiciones del fabricante.`,
          ],
        },
        {
          titulo: "Cómo hacer valer la garantía",
          parrafos: [
            r(
              "Conserve el comprobante de su compra y comuníquese con nosotros indicando el producto y el motivo del reclamo. Evaluaremos su caso y le indicaremos los pasos a seguir.",
              "Guardá el comprobante de tu compra y escribinos indicando el producto y el motivo del reclamo. Vamos a evaluar tu caso y te indicamos los pasos a seguir.",
            ),
          ],
        },
        {
          titulo: "Qué no cubre la garantía",
          parrafos: [
            "La garantía no cubre daños causados por un uso o una instalación inadecuados, ni el desgaste normal del producto.",
          ],
        },
        aviso(nombre),
      ];
    case "envios-y-devoluciones":
      return [
        {
          titulo: "Envíos",
          parrafos: [
            r(
              "Las opciones de entrega y su costo se informan al confirmar el pedido, según el destino que usted indique.",
              "Las opciones de entrega y su costo se informan al confirmar el pedido, según el destino que indiques.",
            ),
          ],
        },
        {
          titulo: "Retiro en el local",
          parrafos: [
            r(
              "Cuando esta opción esté disponible, podrá retirar su pedido en el local una vez que se le avise que está listo.",
              "Cuando esta opción esté disponible, vas a poder retirar tu pedido en el local una vez que te avisemos que está listo.",
            ),
          ],
        },
        {
          titulo: "Cambios y devoluciones",
          parrafos: [
            r(
              "Si necesita cambiar o devolver un producto, comuníquese con nosotros y le indicaremos cómo proceder. Conserve el producto en su estado original y su comprobante de compra.",
              "Si necesitás cambiar o devolver un producto, escribinos y te indicamos cómo seguir. Conservá el producto en su estado original y el comprobante de compra.",
            ),
            r(
              "Recuerde que también puede ejercer su derecho de arrepentimiento desde el botón disponible en el pie de página.",
              "Recordá que también podés ejercer tu derecho de arrepentimiento desde el botón disponible en el pie de página.",
            ),
          ],
        },
        aviso(nombre),
      ];
    case "nosotros":
      return [
        {
          titulo: `Quiénes somos`,
          parrafos: [
            `${nombre} es una tienda que ofrece sus productos a través de este sitio, con atención personalizada antes y después de la compra.`,
          ],
        },
        {
          titulo: "Nuestro compromiso",
          parrafos: [
            r(
              "Trabajamos para ofrecerle productos de calidad, información clara y una atención cordial en cada etapa de su compra.",
              "Trabajamos para ofrecerte productos de calidad, información clara y una atención cordial en cada etapa de tu compra.",
            ),
          ],
        },
        aviso(nombre),
      ];
    case "contacto": {
      const medios: Bloque = {
        titulo: "Medios de contacto",
        parrafos: [
          r(
            `Puede comunicarse con ${nombre} por los medios que se detallan a continuación.`,
            `Podés comunicarte con ${nombre} por los medios que se detallan a continuación.`,
          ),
          ...(datos.email ? [`Correo electrónico: ${datos.email}`] : []),
        ],
        ...(whatsapp ? { enlaces: [{ label: "Escribir por WhatsApp", href: hrefWhatsapp(whatsapp), external: true }] } : {}),
      };
      return [
        medios,
        {
          titulo: "Consultas",
          parrafos: [
            r(
              "Indique su consulta con el mayor detalle posible y le responderemos a la brevedad.",
              "Contanos tu consulta con el mayor detalle posible y te respondemos a la brevedad.",
            ),
          ],
        },
        aviso(nombre),
      ];
    }
  }
}
