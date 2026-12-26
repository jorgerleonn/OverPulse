import Link from "next/link";
import { ArrowLeft, MapPinOff } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ActivityNotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl border border-border bg-surface-subtle text-muted-foreground">
        <MapPinOff className="size-6" />
      </span>
      <p className="mt-5 font-mono text-[10px] tracking-[0.22em] text-primary uppercase">
        Actividad no encontrada
      </p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
        No existe o no te pertenece
      </h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
        El identificador no corresponde a ninguna actividad de tu historial. Puede que se haya
        borrado o que el enlace esté incompleto.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link href="/">
            <ArrowLeft className="size-4" /> Volver al panel
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/import">Importar actividades</Link>
        </Button>
      </div>
    </div>
  );
}
