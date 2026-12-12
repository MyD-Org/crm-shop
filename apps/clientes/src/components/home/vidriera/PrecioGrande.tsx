import { cn } from "@myd-org/ui";
import { partesPrecio } from "@/lib/vidriera/vidriera";

const TAMANOS = {
  sm: { entero: "", centavos: "text-[0.62em]" },
  md: { entero: "font-display text-2xl font-extrabold tracking-[-0.02em]", centavos: "text-[0.5em]" },
  lg: { entero: "font-display text-[clamp(30px,3.4vw,40px)] font-extrabold tracking-[-0.03em]", centavos: "text-[0.45em]" },
} as const;

/**
 * Precio con los centavos chicos arriba («$ 43.153⁹²»), como el precio de la card del DS. El
 * lector de pantalla oye el número entero con coma («$ 43.153,92»).
 */
export function PrecioGrande({ monto, tamano = "md", className }: { monto: number; tamano?: keyof typeof TAMANOS; className?: string }) {
  const { entero, centavos } = partesPrecio(monto);
  const t = TAMANOS[tamano];
  return (
    <span className={cn("tabular-nums leading-none", t.entero, className)}>
      <span className="sr-only">{centavos ? `${entero},${centavos}` : entero}</span>
      <span aria-hidden>
        {entero}
        {centavos ? <sup className={cn("ml-0.5 align-[0.6em] font-bold", t.centavos)}>{centavos}</sup> : null}
      </span>
    </span>
  );
}
