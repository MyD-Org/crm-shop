"use client";

import { Field, Input } from "@myd-org/ui";
import { MAX_METAS_COMPRA, type MetaCompra, type MetasCompraContent } from "@/lib/metas-compra";
import { ListaEditable } from "../ListaEditable";
import { CampoFechaFin } from "./EditoresVidriera";
import type { EditorProps } from "./index";

/*
 * «Metas del carrito»: comprando desde $ X pasa algo (un sorteo, un regalo por compra). Se ven en el
 * carrito como una barra más, junto a las de envío gratis y cuotas. Herramienta interna: textos de
 * ayuda en usted; los textos de la meta los escribe el comercio con el trato de su tienda.
 */

const nuevaMeta = (): MetaCompra => ({ texto: "", textoAlcanzado: "", monto: 100000 });

export function EditorMetasCompra({ valor, onChange }: EditorProps<MetasCompraContent>) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Una barra en el carrito que muestra cuánto falta para llegar al monto. Se calcula sobre los productos con impuestos
        (subtotal más impuestos del resumen), sin el envío. En el texto, <code>{"{monto}"}</code> se reemplaza por lo que falta: «Faltan{" "}
        {"{monto}"} para participar del sorteo». Hasta {MAX_METAS_COMPRA} metas a la vez.
      </p>
      <ListaEditable
        items={valor.items}
        onChange={(items) => onChange({ ...valor, items })}
        nuevo={nuevaMeta}
        nombreItem="meta"
        etiquetaAgregar="Agregar meta"
        renderItem={(item, onItem) => (
          <div className="flex flex-col gap-3">
            <Field label="Monto mínimo" hint="En pesos, con impuestos. Por ejemplo: 100000.">
              <Input
                type="number"
                min={1}
                step={1000}
                value={item.monto}
                onChange={(e) => onItem({ ...item, monto: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              />
            </Field>
            <Field label="Texto mientras falta" hint="Con {monto} para lo que falta.">
              <Input value={item.texto} onChange={(e) => onItem({ ...item, texto: e.target.value })} />
            </Field>
            <Field label="Texto al llegar al monto">
              <Input value={item.textoAlcanzado} onChange={(e) => onItem({ ...item, textoAlcanzado: e.target.value })} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <CampoFechaFin
                label="Empieza"
                valor={item.desde}
                onChange={(desde) => onItem({ ...item, desde })}
                hint="Hora de Argentina. Vacío: desde ya."
              />
              <CampoFechaFin
                valor={item.hasta}
                onChange={(hasta) => onItem({ ...item, hasta })}
                hint="Hora de Argentina. A esa hora la barra se oculta sola."
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Texto del enlace" hint="Opcional. Por ejemplo: Ver bases y condiciones.">
                <Input
                  value={item.enlace?.label ?? ""}
                  onChange={(e) => onItem(conEnlace(item, e.target.value, item.enlace?.href ?? ""))}
                />
              </Field>
              <Field label="Enlace" hint="Ruta interna (/…) o URL https.">
                <Input
                  value={item.enlace?.href ?? ""}
                  onChange={(e) => onItem(conEnlace(item, item.enlace?.label ?? "", e.target.value))}
                />
              </Field>
            </div>
          </div>
        )}
      />
    </div>
  );
}

/** Con texto y destino vacíos, la meta queda sin enlace (no se guarda un enlace a medias vacío). */
function conEnlace(item: MetaCompra, label: string, href: string): MetaCompra {
  const resto = { ...item };
  delete resto.enlace;
  return label || href ? { ...resto, enlace: { label, href } } : resto;
}
