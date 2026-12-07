"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@myd-org/ui";
import { guardarEleccion } from "@/lib/enviar-a";
import { useTextosUbicacion } from "@/components/ubicacion/useTextosUbicacion";

/** "Cambiar": elige ese local como retiro (POST /api/ubicacion) y refresca la ficha. */
export function CambiarRetiro({ sucursal }: { sucursal: string }) {
  const T = useTextosUbicacion();
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  return (
    <Button
      variant="link"
      size="inline"
      loading={enviando}
      onClick={async () => {
        setEnviando(true);
        const r = await guardarEleccion(fetch, { tipo: "retiro", sucursal }, T);
        setEnviando(false);
        if (r.ok) router.refresh();
      }}
    >
      {T.cambiarLocal}
    </Button>
  );
}
