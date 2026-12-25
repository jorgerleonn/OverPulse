"use client";

import * as React from "react";
import { Loader2, Save } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface EditActivityDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName: string;
  initialNotes: string;
  onSave: (values: { name: string; notes: string }) => Promise<void>;
}

const NAME_MAX = 120;
const NOTES_MAX = 2000;

function EditForm({
  initialName,
  initialNotes,
  onSave,
}: {
  initialName: string;
  initialNotes: string;
  onSave: (values: { name: string; notes: string }) => Promise<void>;
}) {
  const [name, setName] = React.useState(initialName.slice(0, NAME_MAX));
  const [notes, setNotes] = React.useState(initialNotes.slice(0, NOTES_MAX));
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanNotes = notes.trim();

    if (!cleanName) {
      setError("El nombre no puede estar vacío.");
      return;
    }
    if (cleanName.length > NAME_MAX) {
      setError(`El nombre no puede superar ${NAME_MAX} caracteres.`);
      return;
    }
    if (cleanNotes.length > NOTES_MAX) {
      setError(`Las notas no pueden superar ${NOTES_MAX} caracteres.`);
      return;
    }

    setError(null);
    setPending(true);
    try {
      await onSave({ name: cleanName, notes: cleanNotes });
    } catch (saveError) {
      setError(
        saveError instanceof Error && saveError.message
          ? saveError.message
          : "No se pudieron guardar los cambios.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="activity-name">Nombre</Label>
          <span className="font-mono text-[10px] text-slate-600">
            {name.length}/{NAME_MAX}
          </span>
        </div>
        <Input
          id="activity-name"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={NAME_MAX}
          placeholder="Rodaje matutino por El Retiro"
          autoComplete="off"
          autoFocus
          required
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="activity-notes">Notas</Label>
          <span className="font-mono text-[10px] text-slate-600">
            {notes.length}/{NOTES_MAX}
          </span>
        </div>
        <Textarea
          id="activity-notes"
          name="notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          maxLength={NOTES_MAX}
          rows={4}
          placeholder="Sensaciones, material, condiciones meteorológicas…"
        />
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription className="opacity-100">{error}</AlertDescription>
        </Alert>
      )}

      <DialogFooter>
        <Button type="submit" disabled={pending}>
          {pending ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Guardando…
            </>
          ) : (
            <>
              <Save className="size-4" /> Guardar cambios
            </>
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Diálogo de edición de nombre y notas. El formulario se monta solo con el
 * diálogo abierto, de modo que siempre parte de los valores actuales.
 */
export function EditActivityDialog({
  open,
  onOpenChange,
  initialName,
  initialNotes,
  onSave,
}: EditActivityDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar actividad</DialogTitle>
          <DialogDescription>
            Cambia el nombre y añade notas personales. Se guardan en la columna{" "}
            <code className="font-mono text-slate-400">metadata</code> de la actividad.
          </DialogDescription>
        </DialogHeader>
        <EditForm initialName={initialName} initialNotes={initialNotes} onSave={onSave} />
      </DialogContent>
    </Dialog>
  );
}
