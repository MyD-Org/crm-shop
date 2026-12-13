"use client";

import { useState } from "react";

import { Field, Input, SegmentedControl, Switch } from "@myd-org/ui";
import type {
  CombosContent,
  ItemCombo,
  ItemPuerta,
  ItemReel,
  LineaCombo,
  OfertaSemanaContent,
  PuertasContent,
  RegalosContent,
  ReelsContent,
} from "@/data/home-defaults";
import { aIsoArgentina, deIsoArgentina } from "@/lib/promociones/promo";
import { MAX_VARIANTES_OFERTA } from "@/lib/vidriera/tipos";
import { ListaEditable } from "../ListaEditable";
import { CampoImagen } from "./CampoImagen";
import { CampoVideo } from "./CampoVideo";
import { CamposTitulo } from "./CamposTitulo";
import { SelectorSkusDestacados } from "./SelectorSkusDestacados";
import type { EditorProps } from "./index";

/*
 * Editores de las secciones de vidriera (`lib/vidriera/tipos.ts`). Herramienta interna: textos
 * neutros o de usted (CLAUDE.md, «Registro por marca»). Lo que se carga acá se guarda con
 * «Guardar» del diálogo; los productos se eligen con el mismo buscador de los destacados.
 */

export function CampoFechaFin({
  valor,
  onChange,
  hint,
  label = "Termina",
}: {
  valor?: string;
  onChange: (iso?: string) => void;
  hint: string;
  label?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <Input
        type="datetime-local"
        value={valor ? deIsoArgentina(valor) : ""}
        onChange={(ev) => onChange(ev.target.value ? aIsoArgentina(ev.target.value) : undefined)}
      />
    </Field>
  );
}

// ── Oferta de la semana ───────────────────────────────────────────────────

export function EditorOfertaSemana({ valor, onChange }: EditorProps<OfertaSemanaContent>) {
  const skus = valor.variantes.map((v) => v.sku);
  const etiqueta = (sku: string) => valor.variantes.find((v) => v.sku === sku)?.etiqueta ?? "";
  return (
    <div className="flex flex-col gap-4">
      <CamposTitulo valor={valor} onChange={onChange} conEyebrow />
      <p className="text-sm text-muted">
        Use «Oferta» en el texto superior sólo si el producto tiene precio de oferta (una campaña de precios del CRM):
        en ese caso el precio de antes se muestra tachado solo.
      </p>
      <div>
        <p className="mb-1 text-sm font-semibold text-text">Productos</p>
        <p className="mb-2 text-sm text-muted">
          Hasta {MAX_VARIANTES_OFERTA}. Con más de uno se eligen con pastillas (por ejemplo, las potencias de un mismo
          producto). El primero es el que se ve al entrar.
        </p>
        <SelectorSkusDestacados
          skus={skus}
          onChange={(nuevos) =>
            onChange({
              ...valor,
              variantes: nuevos.slice(0, MAX_VARIANTES_OFERTA).map((sku) => ({ sku, ...(etiqueta(sku) ? { etiqueta: etiqueta(sku) } : {}) })),
            })
          }
        />
      </div>
      {valor.variantes.length > 1 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {valor.variantes.map((v, i) => (
            <Field key={v.sku} label={`Pastilla de ${v.sku}`} hint="Corta: 100 W, Blanco, 5 m. Vacío: el nombre del producto.">
              <Input
                value={v.etiqueta ?? ""}
                maxLength={24}
                onChange={(e) =>
                  onChange({ ...valor, variantes: valor.variantes.map((x, j) => (j === i ? { ...x, etiqueta: e.target.value } : x)) })
                }
              />
            </Field>
          ))}
        </div>
      ) : null}
      <CampoVideo valor={valor.video ?? ""} onChange={(video) => onChange({ ...valor, video: video || undefined })} />
      <CampoImagen
        label="Portada del video"
        hint="El primer cuadro del video. Sin video, se muestra esta imagen; sin ninguna, la foto del producto."
        valor={valor.poster ?? ""}
        onChange={(poster) => onChange({ ...valor, poster: poster || undefined })}
      />
      <CampoFechaFin
        valor={valor.hasta}
        onChange={(hasta) => onChange({ ...valor, hasta })}
        hint="Hora de Argentina. Con fecha se muestra la cuenta regresiva y la oferta se oculta sola al terminar."
      />
    </div>
  );
}

// ── Videos de Instagram ───────────────────────────────────────────────────

const nuevoReel = (): ItemReel => ({ video: "" });

/** Los códigos del video para el campo de texto: «A, B, C». */
const textoCodigos = (i: ItemReel): string => (i.skus ?? (i.sku ? [i.sku] : [])).join(", ");

/** Guarda los códigos escritos en `skus` (sin vacíos) y deja de usar el `sku` de antes. */
function conCodigos(i: ItemReel, texto: string): ItemReel {
  const resto: ItemReel = { ...i };
  delete resto.sku;
  delete resto.skus;
  const skus = texto.split(",").map((s) => s.trim()).filter(Boolean);
  return skus.length > 0 ? { ...resto, skus } : resto;
}

/** El texto se guarda tal cual se escribe (con la coma del final) y los códigos, ya limpios. */
function CampoCodigos({ item, onItem }: { item: ItemReel; onItem: (i: ItemReel) => void }) {
  const [texto, setTexto] = useState(() => textoCodigos(item));
  return (
    <Input
      value={texto}
      onChange={(e) => {
        setTexto(e.target.value);
        onItem(conCodigos(item, e.target.value));
      }}
    />
  );
}

/** Enlace de un video sin producto: vacío del todo, no se guarda. */
const enlaceReel = (label: string, href: string): ItemReel["enlace"] => (label || href ? { label, href } : undefined);

export function EditorReels({ valor, onChange }: EditorProps<ReelsContent>) {
  return (
    <div className="flex flex-col gap-4">
      <CamposTitulo valor={valor} onChange={onChange} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Texto del enlace al perfil" hint="Por ejemplo: Seguinos en @tienda. Vacío: sin enlace.">
          <Input
            value={valor.perfil?.label ?? ""}
            onChange={(e) => onChange({ ...valor, perfil: { label: e.target.value, href: valor.perfil?.href ?? "" } })}
          />
        </Field>
        <Field label="Enlace al perfil" hint="URL https del perfil (Instagram, TikTok, YouTube)">
          <Input
            value={valor.perfil?.href ?? ""}
            onChange={(e) => onChange({ ...valor, perfil: { label: valor.perfil?.label ?? "", href: e.target.value } })}
          />
        </Field>
      </div>
      <Field label="Círculos de historias en el celular" hint="Arriba de los videos, como en Instagram.">
        <Switch checked={valor.historias !== false} onCheckedChange={(v) => onChange({ ...valor, historias: v ? undefined : false })} />
      </Field>
      <div>
        <p className="mb-2 text-sm font-semibold text-text">Videos</p>
        <ListaEditable
          items={valor.items}
          onChange={(items) => onChange({ ...valor, items })}
          nuevo={nuevoReel}
          conVisibilidad
          nombreItem="video"
          etiquetaAgregar="Agregar video"
          renderItem={(item, onItem) => (
            <div className="flex flex-col gap-3">
              <CampoVideo valor={item.video} onChange={(video) => onItem({ ...item, video })} />
              <CampoImagen label="Portada" valor={item.poster ?? ""} onChange={(poster) => onItem({ ...item, poster: poster || undefined })} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Códigos de los productos" hint="Los que se ven en el video, separados por coma (hasta 6). Vacío: el video va solo.">
                  <CampoCodigos item={item} onItem={onItem} />
                </Field>
                <Field label="Nombre del círculo" hint="Hasta 16 letras: Galpón, Neón, Patio.">
                  <Input value={item.etiqueta ?? ""} maxLength={16} onChange={(e) => onItem({ ...item, etiqueta: e.target.value || undefined })} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Texto del enlace" hint="Opcional: lleva al catálogo filtrado. Por ejemplo: Ver todos los protectores.">
                    <Input
                      value={item.enlace?.label ?? ""}
                      maxLength={40}
                      onChange={(e) => onItem({ ...item, enlace: enlaceReel(e.target.value, item.enlace?.href ?? "") })}
                    />
                  </Field>
                  <Field label="Enlace" hint="Ruta interna (por ejemplo /catalogo?q=solar) o URL https.">
                    <Input
                      value={item.enlace?.href ?? ""}
                      onChange={(e) => onItem({ ...item, enlace: enlaceReel(item.enlace?.label ?? "", e.target.value) })}
                    />
                  </Field>
              </div>
            </div>
          )}
        />
      </div>
    </div>
  );
}

// ── Combos ────────────────────────────────────────────────────────────────

const nuevoCombo = (): ItemCombo => ({ titulo: "", lineas: [{ sku: "", cantidad: 1 }] });
const nuevaLinea = (): LineaCombo => ({ sku: "", cantidad: 1 });

export function EditorCombos({ valor, onChange }: EditorProps<CombosContent>) {
  return (
    <div className="flex flex-col gap-4">
      <CamposTitulo valor={valor} onChange={onChange} />
      <Field label="Enlace de 'Ver todos'" hint="Ruta interna (por ejemplo /catalogo) o URL https. Vacío: no se muestra.">
        <Input value={valor.linkTodos ?? ""} onChange={(e) => onChange({ ...valor, linkTodos: e.target.value || undefined })} />
      </Field>
      <p className="text-sm text-muted">
        El precio del combo es la suma de los productos (con el descuento por cantidad de la campaña, si corresponde): es
        el mismo que cobra el carrito. Si a un combo le falta un producto o uno se queda sin stock, ese combo no se muestra.
      </p>
      <ListaEditable
        items={valor.items}
        onChange={(items) => onChange({ ...valor, items })}
        nuevo={nuevoCombo}
        conVisibilidad
        nombreItem="combo"
        etiquetaAgregar="Agregar combo"
        renderItem={(item, onItem) => (
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Texto superior" hint="Para durlock, Para el patio">
                <Input value={item.eyebrow ?? ""} onChange={(e) => onItem({ ...item, eyebrow: e.target.value || undefined })} />
              </Field>
              <Field label="Título">
                <Input value={item.titulo} onChange={(e) => onItem({ ...item, titulo: e.target.value })} />
              </Field>
            </div>
            <Field label="Descripción">
              <Input value={item.bajada ?? ""} onChange={(e) => onItem({ ...item, bajada: e.target.value || undefined })} />
            </Field>
            <CampoImagen
              label="Foto del combo"
              hint="Opcional. Sin foto se muestran las de los productos."
              valor={item.imagen ?? ""}
              onChange={(imagen) => onItem({ ...item, imagen: imagen || undefined })}
            />
            <div>
              <p className="mb-2 text-sm font-semibold text-text">Productos del combo</p>
              <ListaEditable
                items={item.lineas}
                onChange={(lineas) => onItem({ ...item, lineas })}
                nuevo={nuevaLinea}
                min={1}
                nombreItem="producto"
                etiquetaAgregar="Agregar producto"
                renderItem={(linea, onLinea) => (
                  <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-3">
                    <Field label="Código del producto">
                      <Input value={linea.sku} onChange={(e) => onLinea({ ...linea, sku: e.target.value })} />
                    </Field>
                    <Field label="Cantidad">
                      <Input
                        type="number"
                        min={1}
                        max={99}
                        value={linea.cantidad}
                        onChange={(e) => onLinea({ ...linea, cantidad: Number(e.target.value) || 1 })}
                      />
                    </Field>
                  </div>
                )}
              />
            </div>
          </div>
        )}
      />
    </div>
  );
}

// ── Repisa por presupuesto ────────────────────────────────────────────────

export function EditorRegalos({ valor, onChange }: EditorProps<RegalosContent>) {
  return (
    <div className="flex flex-col gap-4">
      <CamposTitulo valor={valor} onChange={onChange} conEyebrow />
      <p className="text-sm text-muted">
        En el texto superior, <code>{"{dias}"}</code> se reemplaza por los días que faltan para la fecha de la ocasión:
        «Faltan {"{dias}"} para Navidad» se ve «Faltan 18 días para Navidad». Sirve para cualquier ocasión: Navidad, Día del Padre, Hot Sale.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Fecha de la ocasión" hint="Para {dias}. Por ejemplo, el 24 de diciembre.">
          <Input type="date" value={valor.fecha ?? ""} onChange={(e) => onChange({ ...valor, fecha: e.target.value || undefined })} />
        </Field>
        <CampoFechaFin valor={valor.hasta} onChange={(hasta) => onChange({ ...valor, hasta })} hint="Hora de Argentina. A esa hora la sección se oculta sola." />
      </div>
      <Field label="Cortes de precio" hint="Montos en pesos separados por coma: 30000, 80000 arma «Hasta $ 30.000», «$ 30.000 a $ 80.000» y «Más de $ 80.000».">
        <Input
          value={valor.cortes.join(", ")}
          onChange={(e) =>
            onChange({
              ...valor,
              cortes: e.target.value
                .split(",")
                .map((x) => Number.parseInt(x.replace(/[.\s$]/g, ""), 10))
                .filter((n) => Number.isFinite(n) && n > 0),
            })
          }
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Enlace del botón de abajo" hint="Ruta interna o URL https. Vacío: sin botón.">
          <Input value={valor.linkTodos ?? ""} onChange={(e) => onChange({ ...valor, linkTodos: e.target.value || undefined })} />
        </Field>
        <Field label="Texto del botón" hint="Vacío: «Ver más».">
          <Input value={valor.linkTodosTexto ?? ""} onChange={(e) => onChange({ ...valor, linkTodosTexto: e.target.value || undefined })} />
        </Field>
      </div>
      <CampoImagen
        label="Foto de fondo"
        valor={valor.fondo ?? ""}
        onChange={(fondo) => onChange({ ...valor, fondo: fondo || undefined })}
      />
      <p className="-mt-2 text-sm text-muted">
        La ambientación de la ocasión (luces de Navidad, una mesa de asado). Se oscurece con el color de la marca para que el texto se lea. Vacío: el color de la marca solo.
      </p>
      <div>
        <p className="mb-2 text-sm font-semibold text-text">Productos</p>
        <p className="mb-2 text-sm text-muted">Se reparten solos por rango según su precio de hoy. Los que no tienen stock no se muestran.</p>
        <SelectorSkusDestacados skus={valor.skus} onChange={(skus) => onChange({ ...valor, skus })} />
      </div>
    </div>
  );
}

// ── Entradas por tipo de cliente ──────────────────────────────────────────

const nuevaPuerta = (): ItemPuerta => ({ titulo: "", imagen: "", href: "/catalogo" });
const TONOS = [
  { value: "clara", label: "Clara" },
  { value: "oscura", label: "Oscura" },
];

export function EditorPuertas({ valor, onChange }: EditorProps<PuertasContent>) {
  return (
    <div className="flex flex-col gap-4">
      <CamposTitulo valor={valor} onChange={onChange} />
      <ListaEditable
        items={valor.items}
        onChange={(items) => onChange({ ...valor, items })}
        nuevo={nuevaPuerta}
        conVisibilidad
        nombreItem="entrada"
        etiquetaAgregar="Agregar entrada"
        renderItem={(item, onItem) => (
          <div className="flex flex-col gap-3">
            <CampoImagen valor={item.imagen} alt={item.imagenAlt} onAltChange={(imagenAlt) => onItem({ ...item, imagenAlt: imagenAlt || undefined })} onChange={(imagen) => onItem({ ...item, imagen })} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Título">
                <Input value={item.titulo} onChange={(e) => onItem({ ...item, titulo: e.target.value })} />
              </Field>
              <Field label="Enlace" hint="Ruta interna (por ejemplo /catalogo?categoria=…) o URL https">
                <Input value={item.href} onChange={(e) => onItem({ ...item, href: e.target.value })} />
              </Field>
            </div>
            <Field label="Bajada">
              <Input value={item.bajada ?? ""} onChange={(e) => onItem({ ...item, bajada: e.target.value || undefined })} />
            </Field>
            <Field label="Tono">
              <SegmentedControl
                size="sm"
                ariaLabel="Tono de la tarjeta"
                options={TONOS}
                value={item.oscura ? "oscura" : "clara"}
                onValueChange={(v) => onItem({ ...item, oscura: v === "oscura" ? true : undefined })}
              />
            </Field>
          </div>
        )}
      />
    </div>
  );
}
