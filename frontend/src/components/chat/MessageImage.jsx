import { ImageOff } from "lucide-react"
import { useState } from "react"
import { cn } from "../../lib/utils"

export default function MessageImage({ src, index, onOpen }) {
  const [status, setStatus] = useState("loading")

  if (status === "error") {
    return (
      <div
        role="img"
        aria-label={`Image ${index + 1} unavailable`}
        className="flex h-28 w-40 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-muted/30 px-3 text-center text-[10.5px] leading-tight text-muted-foreground"
      >
        <ImageOff className="size-4" aria-hidden="true" />
        <span>Image unavailable</span>
      </div>
    )
  }

  return (
    <button
      type="button"
      aria-label={`Open image ${index + 1}`}
      onClick={() => onOpen(src)}
      disabled={status !== "loaded"}
      className="relative block overflow-hidden rounded-lg border border-border outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default"
    >
      {status === "loading" && (
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-muted/60"
        />
      )}
      <img
        src={src}
        alt={`Generated image ${index + 1}`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setStatus("loaded")}
        onError={() => setStatus("error")}
        className={cn(
          "h-28 w-40 object-cover transition-opacity duration-200",
          status === "loading" ? "opacity-0" : "opacity-100"
        )}
      />
    </button>
  )
}
