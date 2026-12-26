import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * Marca de OverPulse: símbolo circular (arco naranja + pulso cian) recortado
 * de `public/favicon.jpeg` y exportado a `public/brand/overpulse-symbol.png`.
 * Sirve en Server y Client Components.
 */
export function OverPulseMark({ className }: { className?: string }) {
  return (
    <Image
      src="/brand/overpulse-symbol.png"
      alt=""
      width={128}
      height={128}
      aria-hidden="true"
      className={cn("shrink-0 rounded-[22%]", className)}
    />
  );
}
