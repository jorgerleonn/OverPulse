"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  DatabaseZap,
  FileArchive,
  FileText,
  Fingerprint,
  FlaskConical,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AnalyticsSettings } from "@/lib/analytics/types";
import {
  addExistingActivities,
  classifyImportedBatch,
  DUPLICATE_REASON_LABELS,
  emptyExistingIndex,
  ImportCancelledError,
  runFitParsing,
  type DuplicateInfo,
  type DuplicateReason,
  type ExistingActivityLite,
  type FitRowError,
} from "@/lib/fit/import-client";
import type { ParsedActivityPayload } from "@/lib/fit/types";
import {
  formatClock,
  formatDateShort,
  formatDistance,
  formatElevation,
  formatPaceValue,
  sportLabel,
} from "@/lib/format";
import { cn } from "@/lib/utils";

/* -------------------------------------------------------------------------- */
/* Tipos y utilidades                                                         */
/* -------------------------------------------------------------------------- */

type ImportPhase = "idle" | "parsing" | "review" | "saving" | "complete";

type RowStatus = "new" | "duplicate" | "error" | "saving" | "saved" | "failed";

interface ImportRow {
  key: string;
  status: RowStatus;
  fileName: string;
  archiveName: string | null;
  name: string;
  sportType: string;
  startedAt: string | null;
  distanceM: number;
  durationS: number;
  paceSPerKm: number | null;
  elevationGainM: number;
  error?: string;
  duplicateReason?: DuplicateReason;
  duplicateLabel?: string;
  existingActivityId?: string;
  payload?: ParsedActivityPayload;
  savedActivityId?: string;
}

interface ProgressState {
  processed: number;
  total: number;
  currentName: string;
}

interface SaveProgressState {
  done: number;
  total: number;
  currentName: string;
}

const EMPTY_PROGRESS: ProgressState = { processed: 0, total: 0, currentName: "" };
const EMPTY_SAVE_PROGRESS: SaveProgressState = { done: 0, total: 0, currentName: "" };

const STEPS = [
  { id: "files", label: "Archivos" },
  { id: "review", label: "Revisión" },
  { id: "save", label: "Guardado" },
] as const;

function isSupportedFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith(".fit") ||
    lower.endsWith(".fit.gz") ||
    lower.endsWith(".gz") ||
    lower.endsWith(".zip")
  );
}

function payloadToRow(payload: ParsedActivityPayload): ImportRow {
  return {
    key: payload.rowId,
    status: "new",
    fileName: payload.fileName,
    archiveName: payload.archiveName,
    name: payload.name,
    sportType: payload.sportType,
    startedAt: payload.startedAt,
    distanceM: payload.summary.distanceM,
    durationS: payload.summary.movingTimeS,
    paceSPerKm: payload.summary.avgPaceSPerKm,
    elevationGainM: payload.summary.elevationGainM,
    payload,
  };
}

function rowErrorToRow(error: FitRowError): ImportRow {
  return {
    key: error.rowId,
    status: "error",
    fileName: error.fileName,
    archiveName: null,
    name: error.fileName,
    sportType: "",
    startedAt: null,
    distanceM: 0,
    durationS: 0,
    paceSPerKm: null,
    elevationGainM: 0,
    error: error.error,
  };
}

function fatalRow(message: string): ImportRow {
  return {
    key: "fatal",
    status: "error",
    fileName: "Procesamiento",
    archiveName: null,
    name: "No se pudo procesar el lote",
    sportType: "",
    startedAt: null,
    distanceM: 0,
    durationS: 0,
    paceSPerKm: null,
    elevationGainM: 0,
    error: message,
  };
}

function sourceLabel(row: ImportRow): string | null {
  if (!row.payload) return row.archiveName && row.archiveName !== row.fileName ? row.archiveName : null;
  return row.archiveName ? `${row.archiveName} › ${row.fileName}` : row.fileName;
}

function isStoredUuid(value: string | undefined): value is string {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Error inesperado. Inténtalo de nuevo.";
}

/* -------------------------------------------------------------------------- */
/* Subcomponentes visuales                                                    */
/* -------------------------------------------------------------------------- */

function Stepper({ phase }: { phase: ImportPhase }) {
  const active = phase === "idle" || phase === "parsing" ? 0 : phase === "review" ? 1 : 2;
  return (
    <ol className="flex items-center gap-1.5 sm:gap-2" aria-label="Pasos de importación">
      {STEPS.map((step, index) => {
        const done = index < active || phase === "complete";
        const current = index === active && phase !== "complete";
        return (
          <li key={step.id} className="flex items-center gap-1.5 sm:gap-2">
            <div
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors sm:px-3",
                current
                  ? "border-primary/40 bg-primary/10 text-[#ffb38a]"
                  : done
                    ? "border-emerald-400/20 bg-emerald-400/[0.07] text-emerald-300"
                    : "border-white/[0.07] bg-white/[0.02] text-slate-500",
              )}
              aria-current={current ? "step" : undefined}
            >
              <span className="font-mono text-[10px] opacity-80">
                {done ? <CheckCircle2 className="size-3.5" /> : `0${index + 1}`}
              </span>
              {step.label}
            </div>
            {index < STEPS.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  "h-px w-3 sm:w-6",
                  index < active ? "bg-emerald-400/30" : "bg-white/10",
                )}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function StatusBadge({ row }: { row: ImportRow }) {
  switch (row.status) {
    case "new":
      return (
        <Badge variant="info">
          <CheckCircle2 /> Nueva
        </Badge>
      );
    case "saving":
      return (
        <Badge variant="secondary">
          <Loader2 className="animate-spin" /> Guardando
        </Badge>
      );
    case "saved":
      return (
        <Badge variant="success">
          <CheckCircle2 /> Guardada
        </Badge>
      );
    case "duplicate":
      return (
        <Badge variant="warning">
          <AlertTriangle /> Duplicada
        </Badge>
      );
    default:
      return (
        <Badge variant="destructive">
          <XCircle /> Error
        </Badge>
      );
  }
}

function RowStatusDetail({
  row,
  onNavigate,
}: {
  row: ImportRow;
  onNavigate?: () => void;
}) {
  if (row.status === "duplicate") {
    return (
      <div className="mt-1 max-w-[230px] space-y-0.5">
        <p className="text-[11px] leading-snug text-amber-200/85">
          {row.duplicateLabel ?? "Ya existe en tu historial"}
        </p>
        {isStoredUuid(row.existingActivityId) && row.duplicateReason !== "batch_duplicate" && (
          <Link
            href={`/activities/${row.existingActivityId}`}
            onClick={onNavigate}
            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-amber-100 underline decoration-amber-300/30 underline-offset-4 hover:decoration-amber-200"
          >
            Ver actividad existente <ArrowRight className="size-3" />
          </Link>
        )}
      </div>
    );
  }
  if (row.status === "error" || row.status === "failed") {
    return (
      <p className="mt-1 max-w-[260px] text-[11px] leading-snug text-red-300/85">{row.error}</p>
    );
  }
  if (row.status === "saved") {
    return <p className="mt-1 text-[11px] text-emerald-300/70">FIT original guardado en tu servidor</p>;
  }
  return null;
}

function StatCard({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone: "orange" | "green" | "amber" | "red" | "neutral";
}) {
  const toneClass: Record<typeof tone, string> = {
    orange: "border-primary/25 bg-primary/[0.06] text-[#ffb38a]",
    green: "border-emerald-400/20 bg-emerald-400/[0.055] text-emerald-300",
    amber: "border-amber-400/20 bg-amber-400/[0.055] text-amber-300",
    red: "border-red-400/20 bg-red-500/[0.055] text-red-300",
    neutral: "border-white/[0.07] bg-white/[0.025] text-slate-300",
  };
  return (
    <div className={cn("rounded-xl border px-3.5 py-3", toneClass[tone])}>
      <p className="text-[10px] font-medium tracking-[0.12em] text-current/70 uppercase">{label}</p>
      <p className="font-numeric mt-1 text-[22px] leading-none font-semibold text-white">
        {value}
      </p>
      {hint ? <p className="mt-1.5 text-[11px] text-slate-400">{hint}</p> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Componente principal                                                       */
/* -------------------------------------------------------------------------- */

export interface ImportWorkbenchProps {
  isDemo: boolean;
  settings: AnalyticsSettings;
}

export function ImportWorkbench({ isDemo, settings }: ImportWorkbenchProps) {
  const [phase, setPhase] = React.useState<ImportPhase>("idle");
  const [rows, setRows] = React.useState<ImportRow[]>([]);
  const [progress, setProgress] = React.useState<ProgressState>(EMPTY_PROGRESS);
  const [saveProgress, setSaveProgress] = React.useState<SaveProgressState>(EMPTY_SAVE_PROGRESS);
  const [dragActive, setDragActive] = React.useState(false);
  const [duplicateWarning, setDuplicateWarning] = React.useState<string | null>(null);
  const [fatalError, setFatalError] = React.useState<string | null>(null);
  const [sampleLoading, setSampleLoading] = React.useState(false);

  const inputRef = React.useRef<HTMLInputElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const dragDepthRef = React.useRef(0);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const updateRow = React.useCallback((key: string, patch: Partial<ImportRow>) => {
    setRows((previous) => previous.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }, []);

  const resetImport = React.useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase("idle");
    setRows([]);
    setProgress(EMPTY_PROGRESS);
    setSaveProgress(EMPTY_SAVE_PROGRESS);
    setDuplicateWarning(null);
    setFatalError(null);
    setDragActive(false);
    dragDepthRef.current = 0;
    if (inputRef.current) inputRef.current.value = "";
  }, []);

  const handleFiles = React.useCallback(
    async (incoming: File[]) => {
      const accepted = incoming.filter((file) => isSupportedFileName(file.name));
      const skipped = incoming.length - accepted.length;
      if (accepted.length === 0) {
        toast.error("Formato no soportado", {
          description: "Arrastra archivos .fit, .fit.gz o el .zip oficial de exportación de Strava.",
        });
        return;
      }
      if (skipped > 0) {
        toast.warning(`${skipped} archivo(s) ignorado(s) por extensión no soportada.`);
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setRows([]);
      setDuplicateWarning(null);
      setFatalError(null);
      setSaveProgress(EMPTY_SAVE_PROGRESS);
      setProgress({ processed: 0, total: 0, currentName: accepted[0]?.name ?? "" });
      setPhase("parsing");

      try {
        const outcome = await runFitParsing(
          accepted,
          settings,
          {
            onDiscovered: (total) => {
              setProgress((previous) => ({ ...previous, total }));
            },
            onProgress: (update) => {
              setProgress(update);
            },
          },
          controller.signal,
        );

        if (controller.signal.aborted) return;

        let nextRows: ImportRow[] = [
          ...outcome.results.map(payloadToRow),
          ...outcome.errors.map(rowErrorToRow),
        ];
        if (outcome.fatal) {
          setFatalError(outcome.fatal);
          nextRows = [...nextRows, fatalRow(outcome.fatal)];
        }

        // Deduplicación contra la base de datos (vía API) y dentro del lote.
        const existing = emptyExistingIndex();
        if (!isDemo && outcome.results.length > 0) {
          setProgress((previous) => ({
            ...previous,
            processed: previous.total || previous.processed,
            currentName: "Comprobando duplicados en tu historial…",
          }));
          try {
            const response = await fetch("/api/import/existing", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                items: outcome.results.map((result) => ({
                  fileHash: result.fileHash,
                  externalId: result.externalId,
                  startedAtMs: result.startedAtMs,
                })),
              }),
            });
            const data = (await response.json().catch(() => ({}))) as {
              rows?: ExistingActivityLite[];
              error?: string;
            };
            if (!response.ok) {
              throw new Error(data.error || `HTTP ${response.status}`);
            }
            addExistingActivities(existing, Array.isArray(data.rows) ? data.rows : []);
          } catch (error) {
            setDuplicateWarning(
              `No se pudo comprobar duplicados contra la base de datos (${errorText(error)}). Se deduplicó solo dentro del lote.`,
            );
          }
        }

        if (controller.signal.aborted) return;

        const duplicateMap = classifyImportedBatch(outcome.results, existing);
        nextRows = nextRows.map((row) => {
          const duplicate: DuplicateInfo | undefined = duplicateMap.get(row.key);
          if (!duplicate) return row;
          return {
            ...row,
            status: "duplicate",
            duplicateReason: duplicate.reason,
            duplicateLabel: DUPLICATE_REASON_LABELS[duplicate.reason],
            existingActivityId: duplicate.existingId ?? duplicate.existingRowId,
          };
        });

        setRows(nextRows);
        setPhase("review");
        if (nextRows.length > 0) {
          const newCount = nextRows.filter((row) => row.status === "new").length;
          toast.success("Archivos analizados", {
            description:
              newCount > 0
                ? `${newCount} actividad(es) nueva(s) listas para revisar.`
                : "No hay actividades nuevas que guardar.",
          });
        }
      } catch (error) {
        if (error instanceof ImportCancelledError) {
          setPhase("idle");
          setRows([]);
          setProgress(EMPTY_PROGRESS);
          setFatalError(null);
          toast.message("Importación cancelada");
          return;
        }
        const message = errorText(error);
        setFatalError(message);
        setRows([fatalRow(message)]);
        setPhase("review");
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [isDemo, settings],
  );

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length > 0) void handleFiles(picked);
  };

  const handleSample = async () => {
    if (sampleLoading) return;
    setSampleLoading(true);
    try {
      const response = await fetch("/samples/demo-run.fit", { cache: "no-store" });
      if (!response.ok) throw new Error("No se encontró el archivo de ejemplo.");
      const buffer = await response.arrayBuffer();
      const file = new File([buffer], "demo-run.fit", { type: "application/octet-stream" });
      await handleFiles([file]);
    } catch (error) {
      toast.error("No se pudo cargar el archivo de ejemplo", { description: errorText(error) });
    } finally {
      setSampleLoading(false);
    }
  };

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };
  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  };
  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };
  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    const dropped = Array.from(event.dataTransfer?.files ?? []);
    if (dropped.length > 0) void handleFiles(dropped);
  };

  const handleCancelParsing = () => {
    abortRef.current?.abort();
  };

  const handleConfirm = async () => {
    if (isDemo) {
      toast.error("Modo demo activo", {
        description: "Configura DATABASE_URL para guardar actividades y archivos originales.",
      });
      return;
    }
    const targets = rows.filter((row) => row.status === "new" && row.payload);
    if (targets.length === 0) return;

    setPhase("saving");
    setSaveProgress({ done: 0, total: targets.length, currentName: targets[0].fileName });

    let saved = 0;
    let duplicated = 0;
    let failed = 0;

    for (let index = 0; index < targets.length; index += 1) {
      const row = targets[index];
      const displayName = row.archiveName ? `${row.archiveName} › ${row.fileName}` : row.fileName;
      setSaveProgress({ done: index, total: targets.length, currentName: displayName });
      updateRow(row.key, { status: "saving", error: undefined });

      try {
        const payload = row.payload as ParsedActivityPayload;
        const fitBytes = new Uint8Array(payload.fitBytes);
        const { fitBytes: _omitFitBytes, ...payloadJson } = payload;
        void _omitFitBytes;

        const form = new FormData();
        form.append(
          "fit",
          new Blob([fitBytes], { type: "application/octet-stream" }),
          row.fileName || "actividad.fit",
        );
        form.append("payload", JSON.stringify(payloadJson));

        let response: Response;
        try {
          response = await fetch("/api/import/save", { method: "POST", body: form });
        } catch {
          throw new Error("No se pudo contactar con el servidor. Revisa tu conexión.");
        }
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          duplicate?: boolean;
          activityId?: string;
          message?: string;
          error?: string;
        };

        if (response.status === 201 && data.activityId) {
          saved += 1;
          updateRow(row.key, { status: "saved", savedActivityId: data.activityId });
        } else if (response.status === 409 && data.duplicate) {
          duplicated += 1;
          updateRow(row.key, {
            status: "duplicate",
            duplicateReason: "file_hash",
            duplicateLabel: data.message ?? "Ya existía en tu historial",
          });
        } else {
          throw new Error(data.error || `No se pudo guardar (HTTP ${response.status}).`);
        }
      } catch (error) {
        failed += 1;
        updateRow(row.key, { status: "failed", error: errorText(error) });
      }

      setSaveProgress({ done: index + 1, total: targets.length, currentName: displayName });
      // Cede el hilo para que la barra de progreso pinte cada fila.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    setPhase("complete");
    if (saved > 0) {
      toast.success(`${saved} actividad(es) guardada(s)`, {
        description: failed > 0 ? `${failed} con error. Revisa el detalle en la tabla.` : undefined,
      });
    } else if (duplicated > 0) {
      toast.info("Todas las actividades ya estaban guardadas");
    } else {
      toast.error("No se pudo guardar ninguna actividad");
    }
  };

  /* ----------------------------- Derivados ------------------------------ */

  const pendingNew = rows.filter((row) => row.status === "new");
  const duplicateRows = rows.filter((row) => row.status === "duplicate");
  const savedRows = rows.filter((row) => row.status === "saved");
  const errorRows = rows.filter(
    (row) => row.status === "error" || row.status === "failed",
  );
  const queuedRows = rows.filter((row) => row.status === "new" || row.status === "saving");
  const firstSavedId = savedRows[0]?.savedActivityId;

  const pendingDistanceM = pendingNew.reduce((sum, row) => sum + row.distanceM, 0);
  const pendingDurationS = pendingNew.reduce((sum, row) => sum + row.durationS, 0);
  const pendingElevationM = pendingNew.reduce((sum, row) => sum + row.elevationGainM, 0);

  const parsePercent =
    progress.total > 0 ? Math.min(100, (progress.processed / progress.total) * 100) : null;
  const savePercent =
    saveProgress.total > 0 ? Math.min(100, (saveProgress.done / saveProgress.total) * 100) : 0;

  const canSave = phase === "review" && pendingNew.length > 0 && !isDemo;

  const renderReviewStats = () => {
    if (phase === "saving") {
      return (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <StatCard label="Guardadas" value={savedRows.length} tone="green" />
          <StatCard label="En cola" value={queuedRows.length} tone="orange" />
          <StatCard label="Duplicadas" value={duplicateRows.length} tone="amber" />
          <StatCard label="Con errores" value={errorRows.length} tone="red" />
        </div>
      );
    }
    if (phase === "complete") {
      return (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <StatCard label="Guardadas" value={savedRows.length} tone="green" hint="Datos + FIT privado" />
          <StatCard label="Duplicadas" value={duplicateRows.length} tone="amber" />
          <StatCard label="Con errores" value={errorRows.length} tone="red" />
          <StatCard label="Analizadas" value={rows.length} tone="neutral" />
        </div>
      );
    }
    return (
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatCard
          label="Listas para guardar"
          value={pendingNew.length}
          tone="orange"
          hint={
            pendingNew.length > 0
              ? `${formatDistance(pendingDistanceM)} · ${formatElevation(pendingElevationM)}`
              : undefined
          }
        />
        <StatCard label="Duplicadas" value={duplicateRows.length} tone="amber" />
        <StatCard label="Con errores" value={errorRows.length} tone="red" />
        <StatCard
          label="Analizadas"
          value={rows.length}
          tone="neutral"
          hint={pendingNew.length > 0 ? formatClock(pendingDurationS) : undefined}
        />
      </div>
    );
  };

  /* ------------------------------- Render ------------------------------- */

  return (
    <section className="panel overflow-hidden rounded-2xl" aria-label="Importador de actividades">
      {/* Cabecera con pasos */}
      <div className="flex flex-col gap-3 border-b border-white/[0.06] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <Stepper phase={phase} />
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="size-3.5 text-emerald-400/80" />
          Procesado local en tu navegador
        </div>
      </div>

      <div className="p-5 sm:p-6">
        {/* ------------------------------ IDLE ------------------------------ */}
        {phase === "idle" && (
          <div className="space-y-5">
            <div
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={cn(
                "relative overflow-hidden rounded-2xl border border-dashed p-6 text-center transition-all duration-200 sm:p-9",
                dragActive
                  ? "scale-[1.005] border-primary bg-primary/[0.09] shadow-[0_0_0_6px_rgba(252,82,0,0.08),inset_0_0_60px_rgba(252,82,0,0.08)]"
                  : "border-white/12 bg-[radial-gradient(ellipse_at_top,rgba(252,82,0,0.07),transparent_62%),rgba(255,255,255,0.018)] hover:border-primary/45",
              )}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 telemetry-grid opacity-60 [mask-image:radial-gradient(ellipse_at_center,black,transparent_74%)]"
              />
              <div className="relative mx-auto flex max-w-xl flex-col items-center">
                <div className="relative mb-5">
                  <span className="absolute inset-0 -m-3 rounded-2xl border border-white/[0.05]" />
                  <span className="absolute inset-0 -m-6 rounded-3xl border border-white/[0.025]" />
                  <span
                    className={cn(
                      "relative flex size-16 items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-br from-[#1a2330] to-[#0c1118] shadow-[0_24px_50px_-24px_rgba(0,0,0,0.95)] transition-transform duration-200",
                      dragActive && "scale-110",
                    )}
                  >
                    <UploadCloud
                      className={cn(
                        "size-7 transition-colors",
                        dragActive ? "text-primary" : "text-[#ff9a63]",
                      )}
                    />
                  </span>
                </div>

                <h2 className="text-xl font-semibold tracking-tight text-white sm:text-[22px]">
                  {dragActive
                    ? "Suelta para analizar tus actividades"
                    : "Arrastra tus archivos .fit o el ZIP de Strava"}
                </h2>
                <p className="mt-2 max-w-md text-[13px] leading-relaxed text-slate-400">
                  Acepta <span className="font-mono text-[12px] text-slate-200">.fit</span>,{" "}
                  <span className="font-mono text-[12px] text-slate-200">.fit.gz</span> y el{" "}
                  <span className="font-mono text-[12px] text-slate-200">.zip</span> de exportación
                  oficial de Strava. Si el ZIP incluye{" "}
                  <span className="font-mono text-[12px] text-slate-200">activities.csv</span>, se
                  usan los nombres y tipos reales.
                </p>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.025] px-2.5 py-1 text-[11px] text-slate-400">
                    <FileText className="size-3 text-primary" /> .fit
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.025] px-2.5 py-1 text-[11px] text-slate-400">
                    <FileArchive className="size-3 text-primary" /> .fit.gz
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.025] px-2.5 py-1 text-[11px] text-slate-400">
                    <FileArchive className="size-3 text-primary" /> .zip de Strava
                  </span>
                </div>

                <div className="mt-6 flex w-full flex-col items-center gap-2.5 sm:flex-row sm:justify-center">
                  <Button
                    type="button"
                    size="lg"
                    className="w-full sm:w-auto"
                    onClick={() => inputRef.current?.click()}
                  >
                    <UploadCloud className="size-4" /> Seleccionar archivos
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="w-full sm:w-auto"
                    onClick={() => void handleSample()}
                    disabled={sampleLoading}
                  >
                    {sampleLoading ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <FlaskConical className="size-4" />
                    )}
                    Probar con demo-run.fit
                  </Button>
                </div>
                <p className="mt-3 text-[11px] text-slate-600">
                  El archivo de ejemplo contiene una carrera de 5 km con GPS, FC, cadencia y
                  potencia.
                </p>
              </div>
            </div>

            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".fit,.gz,.zip,application/octet-stream,application/zip,application/gzip"
              className="sr-only"
              onChange={handleFileInput}
              tabIndex={-1}
              aria-hidden="true"
            />

            <div className="grid gap-3 sm:grid-cols-3">
              {[
                {
                  icon: ShieldCheck,
                  title: "Privado por diseño",
                  text: "El .fit original se guarda en el disco de tu servidor por usuario; solo tú puedes descargarlo desde tu sesión.",
                },
                {
                  icon: Fingerprint,
                  title: "Deduplicación triple",
                  text: "SHA-256 del archivo, ID de Strava e inicio + distancia redondeada. Nada se sube dos veces.",
                },
                {
                  icon: FileArchive,
                  title: "Lotes grandes sin bloquear",
                  text: "Descomprimir y calcular métricas ocurre dentro de un Web Worker: la interfaz sigue viva.",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-xl border border-white/[0.06] bg-white/[0.018] p-4"
                  >
                    <div className="flex items-center gap-2 text-[12px] font-semibold text-slate-200">
                      <span className="flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.07] text-primary">
                        <Icon className="size-3.5" />
                      </span>
                      {item.title}
                    </div>
                    <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">{item.text}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ----------------------------- PARSING ---------------------------- */}
        {phase === "parsing" && (
          <div className="flex flex-col items-center justify-center px-2 py-12 text-center" aria-live="polite">
            <div className="relative flex size-16 items-center justify-center">
              <span className="absolute inset-0 rounded-full border-2 border-primary/15" />
              <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-primary" />
              <Loader2 className="size-6 animate-spin text-primary" />
            </div>
            <h2 className="mt-5 text-lg font-semibold tracking-tight text-white">
              Procesando en tu navegador…
            </h2>
            <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-slate-400">
              Descomprimiendo, leyendo el FIT con el SDK de Garmin y calculando GAP, splits y
              zonas. Los binarios no salen de tu equipo en este paso.
            </p>

            <div className="mt-7 w-full max-w-xl">
              <div className="mb-2 flex items-center justify-between gap-4 text-[11px] text-slate-400">
                <span className="min-w-0 truncate font-mono text-slate-300" title={progress.currentName}>
                  {progress.currentName || "Preparando archivos…"}
                </span>
                <span className="font-numeric shrink-0 text-slate-400">
                  {progress.total > 0
                    ? `${progress.processed} / ${progress.total}`
                    : "Descubriendo…"}
                </span>
              </div>
              <Progress
                value={parsePercent}
                aria-label="Progreso de importación"
                className="h-2.5"
              />
              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="text-[11px] text-slate-600">
                  Los ZIP grandes pueden tardar unos segundos; puedes cancelar sin dejar residuos.
                </p>
                <Button type="button" variant="outline" size="sm" onClick={handleCancelParsing}>
                  Cancelar
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ------------------------ REVIEW / SAVING / COMPLETE -------------- */}
        {(phase === "review" || phase === "saving" || phase === "complete") && (
          <div className="space-y-5">
            {/* Resumen de estado */}
            {renderReviewStats()}

            {/* Avisos */}
            {phase === "review" && isDemo && pendingNew.length > 0 && (
              <Alert variant="warning">
                <DatabaseZap />
                <div>
                  <AlertTitle>Modo demo: revisión completa, guardado desactivado</AlertTitle>
                  <AlertDescription>
                    El análisis se ha ejecutado de verdad en tu navegador, pero este entorno no
                    tiene base de datos configurada. Añade{" "}
                    <code className="font-mono text-amber-100">DATABASE_URL</code> a{" "}
                    <code className="font-mono text-amber-100">.env.local</code> (y aplica las
                    migraciones con <code className="font-mono text-amber-100">npm run db:migrate</code>
                    ) para persistir actividades y FIT originales.{" "}
                    <Link href="/login" className="font-medium underline underline-offset-4">
                      Ver configuración
                    </Link>
                    .
                  </AlertDescription>
                </div>
              </Alert>
            )}

            {duplicateWarning && (
              <Alert variant="warning">
                <Info />
                <div>
                  <AlertTitle>Deduplicación parcial</AlertTitle>
                  <AlertDescription>{duplicateWarning}</AlertDescription>
                </div>
              </Alert>
            )}

            {fatalError && (
              <Alert variant="destructive">
                <AlertTriangle />
                <div>
                  <AlertTitle>El lote no se pudo procesar</AlertTitle>
                  <AlertDescription>{fatalError}</AlertDescription>
                </div>
              </Alert>
            )}

            {/* Progreso de guardado */}
            {phase === "saving" && (
              <div
                className="rounded-xl border border-primary/20 bg-primary/[0.045] p-4"
                aria-live="polite"
              >
                <div className="mb-2 flex items-center justify-between gap-4 text-xs">
                  <span className="min-w-0 truncate text-slate-200">
                    Guardando{" "}
                    <span className="font-mono text-[11px] text-[#ffb38a]">
                      {saveProgress.currentName}
                    </span>
                  </span>
                  <span className="font-numeric shrink-0 text-slate-400">
                    {saveProgress.done} / {saveProgress.total}
                  </span>
                </div>
                <Progress value={savePercent} aria-label="Progreso de guardado" className="h-2" />
                <p className="mt-2 text-[11px] text-slate-500">
                  Subiendo FIT original al almacenamiento del servidor e insertando actividad,
                  streams y geometría PostGIS.
                </p>
              </div>
            )}

            {phase === "complete" && (
              <div
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-4",
                  savedRows.length > 0
                    ? "border-emerald-400/20 bg-emerald-400/[0.055]"
                    : "border-amber-400/20 bg-amber-400/[0.055]",
                )}
                aria-live="polite"
              >
                {savedRows.length > 0 ? (
                  <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-300" />
                ) : (
                  <Info className="mt-0.5 size-5 shrink-0 text-amber-300" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white">
                    {savedRows.length > 0
                      ? `${savedRows.length} actividad(es) guardada(s) correctamente`
                      : "No se guardó ninguna actividad nueva"}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {savedRows.length > 0
                      ? "Ya puedes verlas en el panel, explorar su detalle o consultar el mapa de calor."
                      : "Revisa los motivos en la tabla: duplicados, errores de red o conexión con la base de datos."}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {firstSavedId && isStoredUuid(firstSavedId) && (
                      <Button asChild size="sm">
                        <Link href={`/activities/${firstSavedId}`}>
                          Ver actividad <ArrowRight className="size-3.5" />
                        </Link>
                      </Button>
                    )}
                    <Button asChild size="sm" variant={firstSavedId ? "outline" : "default"}>
                      <Link href="/">
                        Ir al panel <ArrowRight className="size-3.5" />
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <Link href="/heatmap">Mapa de calor</Link>
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Tabla de vista previa (escritorio) */}
            <div className="hidden overflow-hidden rounded-xl border border-border/70 md:block">
              <div className="max-h-[520px] overflow-auto">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-[#0c121a] shadow-[0_1px_0_rgba(255,255,255,0.06)]">
                    <TableRow className="border-0 hover:bg-transparent">
                      <TableHead className="px-4">Archivo / actividad</TableHead>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Deporte</TableHead>
                      <TableHead className="text-right">Distancia</TableHead>
                      <TableHead className="text-right">Tiempo</TableHead>
                      <TableHead className="text-right">Ritmo /km</TableHead>
                      <TableHead className="text-right">D+</TableHead>
                      <TableHead className="px-4">Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow
                        key={row.key}
                        className={cn(
                          row.status === "error" || row.status === "failed"
                            ? "bg-red-500/[0.025]"
                            : row.status === "duplicate"
                              ? "bg-amber-400/[0.02]"
                              : undefined,
                        )}
                      >
                        <TableCell className="max-w-[280px] px-4 py-3 align-top">
                          <p className="truncate text-[13px] font-medium text-slate-100" title={row.name}>
                            {row.name || row.fileName}
                          </p>
                          {sourceLabel(row) && sourceLabel(row) !== row.name && (
                            <p
                              className="mt-0.5 truncate font-mono text-[10.5px] text-slate-500"
                              title={sourceLabel(row) ?? undefined}
                            >
                              {sourceLabel(row)}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="align-top text-xs text-slate-300">
                          {row.startedAt ? formatDateShort(row.startedAt) : "—"}
                        </TableCell>
                        <TableCell className="align-top text-xs text-slate-300">
                          {row.sportType ? sportLabel(row.sportType) : "—"}
                        </TableCell>
                        <TableCell className="font-numeric align-top text-right text-[12.5px] text-slate-200">
                          {row.distanceM > 0 ? formatDistance(row.distanceM) : "—"}
                        </TableCell>
                        <TableCell className="font-numeric align-top text-right text-[12.5px] text-slate-200">
                          {row.durationS > 0 ? formatClock(row.durationS) : "—"}
                        </TableCell>
                        <TableCell className="font-numeric align-top text-right text-[12.5px] text-slate-200">
                          {row.paceSPerKm !== null ? formatPaceValue(row.paceSPerKm) : "—"}
                        </TableCell>
                        <TableCell className="font-numeric align-top text-right text-[12.5px] text-slate-300">
                          {row.payload ? formatElevation(row.elevationGainM) : "—"}
                        </TableCell>
                        <TableCell className="px-4 py-3 align-top">
                          <StatusBadge row={row} />
                          <RowStatusDetail row={row} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>

            {/* Tarjetas (móvil) */}
            <ul className="space-y-2.5 md:hidden">
              {rows.map((row) => (
                <li
                  key={row.key}
                  className={cn(
                    "rounded-xl border p-3.5",
                    row.status === "error" || row.status === "failed"
                      ? "border-red-400/20 bg-red-500/[0.025]"
                      : row.status === "duplicate"
                        ? "border-amber-400/15 bg-amber-400/[0.02]"
                        : "border-white/[0.07] bg-white/[0.02]",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13px] leading-snug font-medium break-words text-slate-100">
                        {row.name || row.fileName}
                      </p>
                      {sourceLabel(row) && sourceLabel(row) !== row.name && (
                        <p className="mt-0.5 font-mono text-[10.5px] break-all text-slate-500">
                          {sourceLabel(row)}
                        </p>
                      )}
                    </div>
                    <StatusBadge row={row} />
                  </div>
                  {row.payload ? (
                    <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                      {[
                        { label: "Dist.", value: formatDistance(row.distanceM) },
                        { label: "Tiempo", value: formatClock(row.durationS) },
                        { label: "Ritmo", value: formatPaceValue(row.paceSPerKm) },
                        { label: "D+", value: formatElevation(row.elevationGainM) },
                      ].map((item) => (
                        <div key={item.label} className="rounded-lg bg-black/20 px-1 py-1.5">
                          <p className="text-[9px] tracking-wider text-slate-500 uppercase">
                            {item.label}
                          </p>
                          <p className="font-numeric mt-0.5 truncate text-[11.5px] text-slate-200">
                            {item.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div className="mt-2">
                    <RowStatusDetail row={row} />
                    {row.payload && (
                      <p className="mt-2 text-[10.5px] text-slate-500">
                        {formatDateShort(row.startedAt ?? "")} · {sportLabel(row.sportType)}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {/* Barra de acciones */}
            <div className="flex flex-col gap-3 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 text-[12px] leading-relaxed text-slate-400">
                {phase === "review" && pendingNew.length > 0 && (
                  <>
                    <span className="font-semibold text-white">{pendingNew.length}</span>{" "}
                    {pendingNew.length === 1 ? "actividad lista" : "actividades listas"} para
                    guardar
                    <span className="text-slate-600"> · </span>
                    <span className="font-numeric text-slate-300">
                      {formatDistance(pendingDistanceM)} · {formatElevation(pendingElevationM)} ·{" "}
                      {formatClock(pendingDurationS)}
                    </span>
                  </>
                )}
                {phase === "review" && pendingNew.length === 0 && (
                  <>
                    No hay actividades nuevas que guardar
                    <span className="text-slate-600"> · </span>
                    revisa duplicados y errores antes de descartar.
                  </>
                )}
                {phase === "saving" && (
                  <>
                    Guardando <span className="font-semibold text-white">{saveProgress.total}</span>{" "}
                    actividad(es)…
                  </>
                )}
                {phase === "complete" && (
                  <>
                    {savedRows.length} guardada(s)
                    <span className="text-slate-600"> · </span>
                    {duplicateRows.length} duplicada(s)
                    <span className="text-slate-600"> · </span>
                    {errorRows.length} con error
                  </>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {(phase === "review" || phase === "complete") && (
                  <Button type="button" variant="outline" onClick={resetImport}>
                    {phase === "complete" ? (
                      <>
                        <RotateCcw className="size-4" /> Importar más
                      </>
                    ) : (
                      <>
                        <Trash2 className="size-4" /> Descartar
                      </>
                    )}
                  </Button>
                )}
                {phase === "review" && pendingNew.length > 0 && (
                  <Button
                    type="button"
                    onClick={() => void handleConfirm()}
                    disabled={!canSave}
                    title={
                      isDemo
                        ? "Configura DATABASE_URL para activar el guardado"
                        : !canSave
                          ? "No hay actividades nuevas que guardar"
                          : undefined
                    }
                  >
                    <UploadCloud className="size-4" />
                    Guardar {pendingNew.length} {pendingNew.length === 1 ? "actividad" : "actividades"}
                  </Button>
                )}
                {phase === "saving" && (
                  <Button type="button" disabled>
                    <Loader2 className="size-4 animate-spin" /> Guardando…
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
