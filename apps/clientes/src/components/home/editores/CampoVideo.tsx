"use client";

import { useState } from "react";
import { Alert, Button, Field, FileDropZone, Spinner } from "@myd-org/ui";
import { firmarSubidaVideoHome } from "@/lib/home-acciones";
import { useUltimo } from "@/hooks/useUltimo";

const ERROR_SUBIDA = "No se pudo subir el video. Verifique la configuración de CORS del bucket e inténtelo de nuevo.";

/**
 * Campo de video del editor de la home (oferta de la semana, videos de Instagram): pide una URL
 * PUT prefirmada (`firmarSubidaVideoHome`) y sube el archivo tal cual, directo a R2. El valor es la
 * URL pública. No se recodifica en el navegador: conviene exportarlo vertical (9:16), sin audio
 * si no hace falta y comprimido para la web (un reel de 30 s pesa 3 a 10 MB).
 */
export function CampoVideo({
  valor,
  onChange,
  label = "Video",
  hint = "MP4 o WebM vertical (9:16), de hasta 40 MB.",
}: {
  valor: string;
  onChange: (url: string) => void;
  label?: string;
  hint?: string;
}) {
  const [previa, setPrevia] = useState<string | null>(null);
  const onChangeUltimo = useUltimo(onChange);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function subir(file: File | null) {
    if (!file) return;
    setError(null);
    setSubiendo(true);
    try {
      const firma = await firmarSubidaVideoHome({ tipo: file.type, bytes: file.size });
      if (!firma.ok) {
        setError(firma.errores.join(" "));
        return;
      }
      const res = await fetch(firma.url, { method: "PUT", headers: firma.headers, body: file });
      if (!res.ok) throw new Error(`PUT ${res.status}`);
      setPrevia(URL.createObjectURL(file));
      // El onChange del último render: el de cuando empezó la subida pisaría lo cargado mientras tanto.
      onChangeUltimo.current(firma.urlPublica);
    } catch {
      setError(ERROR_SUBIDA);
    } finally {
      setSubiendo(false);
    }
  }

  const fuente = previa ?? valor;
  return (
    <div className="flex flex-col gap-3">
      <Field label={label}>
        <div className="flex items-center gap-3">
          {fuente ? (
            <video src={fuente} muted playsInline loop autoPlay className="h-24 w-[54px] shrink-0 rounded-md bg-black object-cover" />
          ) : (
            <div className="h-24 w-[54px] shrink-0 rounded-md border border-dashed border-border" />
          )}
          <FileDropZone
            size="sm"
            className="min-w-0 flex-1"
            file={null}
            onChange={subir}
            accept="video/mp4,video/webm"
            title={valor ? "Cambiar video" : "Subir video"}
            orLabel=""
            browseLabel="Arrastre o seleccione un archivo"
            hint={hint}
          />
          {subiendo ? <Spinner /> : null}
        </div>
      </Field>
      {valor && !subiendo ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => {
            setPrevia(null);
            onChange("");
          }}
        >
          Quitar el video
        </Button>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
