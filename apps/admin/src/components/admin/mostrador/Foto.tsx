import { Package } from "lucide-react"

/** Miniatura cuadrada; sin foto, un ícono. Decorativa: el nombre del producto va al lado. */
export function Foto({ url, lado }: { url: string | null; lado: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-lg"
      style={{ width: lado, height: lado, border: "1px solid var(--border)", color: "var(--ink-faint)" }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- el host es R2, fuera de los dominios de next/image
        <img src={url} alt="" width={lado} height={lado} loading="lazy" className="h-full w-full object-contain" />
      ) : (
        <Package size={lado / 3} strokeWidth={1.4} aria-hidden />
      )}
    </span>
  )
}
