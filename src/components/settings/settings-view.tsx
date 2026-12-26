"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  HeartPulse,
  Info,
  Loader2,
  RefreshCw,
  Save,
  Settings2,
  Timer,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  AnalyticsSettings,
  HrZoneDefinition,
  PaceZoneDefinition,
  Units,
} from "@/lib/analytics/types";
import {
  formatClock,
  formatPaceValue,
  parsePaceToSecondsPerKm,
} from "@/lib/format";
import {
  buildHrZones,
  HR_ZONE_NAMES,
  resolveEngineSettings,
} from "@/lib/settings";
import { cn } from "@/lib/utils";

interface SettingsViewProps {
  settings: AnalyticsSettings;
  isDemo: boolean;
}

interface SettingsFormState {
  maxHr: string;
  restHr: string;
  thresholdPace: string;
  units: Units;
  minMovingSpeed: string;
  elevSmoothWindow: string;
  elevHysteresis: string;
  gradeWindow: string;
  hrZoneStarts: string[];
}

interface ParsedSettings {
  settings: AnalyticsSettings | null;
  errors: Record<string, string>;
}

const ZONE_COLORS = ["#38bdf8", "#34d399", "#facc15", "#fb923c", "#f43f5e"] as const;

function settingsToForm(settings: AnalyticsSettings): SettingsFormState {
  const resolved = resolveEngineSettings(settings);
  const zones = resolved.hrZones ?? buildHrZones(resolved.maxHr, resolved.restHr);
  return {
    maxHr: String(Math.round(resolved.maxHr)),
    restHr: String(Math.round(resolved.restHr)),
    thresholdPace: formatClock(resolved.thresholdPaceSPerKm),
    units: resolved.units,
    minMovingSpeed: String(resolved.minMovingSpeedMs),
    elevSmoothWindow: String(resolved.elevSmoothWindow),
    elevHysteresis: String(resolved.elevHysteresisM),
    gradeWindow: String(resolved.gradeWindowM),
    hrZoneStarts: zones.map((zone) => String(Math.round(zone.min))),
  };
}

function numericValue(raw: string): number {
  return Number(raw.trim().replace(",", "."));
}

function parseIntegerField(
  raw: string,
  min: number,
  max: number,
  message: string,
): { value: number | null; error: string | null } {
  const value = numericValue(raw);
  if (raw.trim() === "" || !Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max) {
    return { value: null, error: message };
  }
  return { value, error: null };
}

function parseDecimalField(
  raw: string,
  min: number,
  max: number,
  message: string,
): { value: number | null; error: string | null } {
  const value = numericValue(raw);
  if (raw.trim() === "" || !Number.isFinite(value) || value < min || value > max) {
    return { value: null, error: message };
  }
  return { value, error: null };
}

/**
 * Valida y transforma el formulario a ajustes del motor. Todos los campos se
 * comprueban en cliente; el servidor vuelve a validar con Zod.
 */
function parseSettingsForm(
  form: SettingsFormState,
  existing: AnalyticsSettings,
): ParsedSettings {
  const errors: Record<string, string> = {};

  const maxHr = parseIntegerField(form.maxHr, 120, 240, "Introduce un entero entre 120 y 240 ppm.");
  if (maxHr.error) errors.maxHr = maxHr.error;

  const restHr = parseIntegerField(form.restHr, 30, 200, "Introduce un entero entre 30 y 200 ppm.");
  if (restHr.error) {
    errors.restHr = restHr.error;
  } else if (maxHr.value !== null && restHr.value !== null && restHr.value > maxHr.value - 20) {
    errors.restHr = "La FC en reposo debe ser al menos 20 ppm menor que la FC máxima.";
  }

  const thresholdRaw = parsePaceToSecondsPerKm(form.thresholdPace);
  let thresholdPace: number | null = null;
  if (thresholdRaw === null || thresholdRaw < 150 || thresholdRaw > 900) {
    errors.thresholdPace = "Usa formato m:ss (por ejemplo 4:30), entre 2:30 y 15:00.";
  } else {
    thresholdPace = thresholdRaw;
  }

  const minMovingSpeed = parseDecimalField(
    form.minMovingSpeed,
    0.1,
    3,
    "Introduce un valor entre 0,10 y 3,00 m/s.",
  );
  if (minMovingSpeed.error) errors.minMovingSpeed = minMovingSpeed.error;

  const elevSmoothWindow = parseIntegerField(
    form.elevSmoothWindow,
    1,
    51,
    "Introduce un entero impar entre 1 y 51.",
  );
  if (elevSmoothWindow.error) {
    errors.elevSmoothWindow = elevSmoothWindow.error;
  } else if (elevSmoothWindow.value !== null && elevSmoothWindow.value % 2 === 0) {
    errors.elevSmoothWindow = "La ventana debe ser impar (por ejemplo 3, 5 o 7).";
  }

  const elevHysteresis = parseDecimalField(
    form.elevHysteresis,
    0,
    20,
    "Introduce un valor entre 0 y 20 m.",
  );
  if (elevHysteresis.error) errors.elevHysteresis = elevHysteresis.error;

  const gradeWindow = parseDecimalField(
    form.gradeWindow,
    5,
    250,
    "Introduce una distancia entre 5 y 250 m.",
  );
  if (gradeWindow.error) errors.gradeWindow = gradeWindow.error;

  const units: Units = form.units === "mi" ? "mi" : "km";

  let zoneStarts: number[] | null = null;
  if (form.hrZoneStarts.length !== 5) {
    errors.hrZones = "Deben existir exactamente 5 zonas de FC.";
  } else {
    const parsedStarts = form.hrZoneStarts.map((raw) => parseIntegerField(raw, 60, 250, "Entre 60 y 250 ppm."));
    const firstError = parsedStarts.find((entry) => entry.error)?.error;
    if (firstError) {
      errors.hrZones = firstError;
    } else {
      const starts = parsedStarts.map((entry) => entry.value as number);
      let increasing = true;
      for (let i = 1; i < starts.length; i += 1) {
        if (starts[i] <= starts[i - 1]) increasing = false;
      }
      if (!increasing) {
        errors.hrZones = "Los inicios de zona deben ser estrictamente crecientes (Z1 < Z2 < Z3 < Z4 < Z5).";
      } else if (maxHr.value !== null && starts[4] > maxHr.value) {
        errors.hrZones = "El inicio de la Z5 no puede superar la FC máxima.";
      } else {
        zoneStarts = starts;
      }
    }
  }

  if (
    Object.keys(errors).length > 0 ||
    maxHr.value === null ||
    restHr.value === null ||
    thresholdPace === null ||
    minMovingSpeed.value === null ||
    elevSmoothWindow.value === null ||
    elevHysteresis.value === null ||
    gradeWindow.value === null ||
    zoneStarts === null
  ) {
    return { settings: null, errors };
  }

  const hrZones: HrZoneDefinition[] = zoneStarts.map((min, index) => ({
    name: HR_ZONE_NAMES[index],
    min,
    max: index < zoneStarts.length - 1 ? zoneStarts[index + 1] : null,
  }));

  const settings = resolveEngineSettings({
    maxHr: maxHr.value,
    restHr: restHr.value,
    thresholdPaceSPerKm: thresholdPace,
    minMovingSpeedMs: minMovingSpeed.value,
    elevSmoothWindow: elevSmoothWindow.value,
    elevHysteresisM: elevHysteresis.value,
    gradeWindowM: gradeWindow.value,
    units,
    hrZones,
    paceZones: null,
    gradeClamp: existing.gradeClamp ?? 0.3,
  });

  return { settings, errors: {} };
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-[10.5px] leading-relaxed text-negative">
      {message}
    </p>
  );
}

function hrRangeLabel(zone: HrZoneDefinition): string {
  return zone.max === null ? `${zone.min}+ ppm` : `${zone.min}–${zone.max} ppm`;
}

function paceRangeLabel(zone: PaceZoneDefinition): string {
  if (zone.minPaceSPerKm === null && zone.maxPaceSPerKm !== null) {
    return `< ${formatPaceValue(zone.maxPaceSPerKm, "km")} /km`;
  }
  if (zone.maxPaceSPerKm === null && zone.minPaceSPerKm !== null) {
    return `> ${formatPaceValue(zone.minPaceSPerKm, "km")} /km`;
  }
  if (zone.minPaceSPerKm !== null && zone.maxPaceSPerKm !== null) {
    return `${formatPaceValue(zone.minPaceSPerKm, "km")}–${formatPaceValue(zone.maxPaceSPerKm, "km")} /km`;
  }
  return "abierta";
}

interface RecalcState {
  active: boolean;
  processed: number;
  total: number | null;
  updated: number;
  failed: number;
  finished: boolean;
}

const INITIAL_RECALC: RecalcState = {
  active: false,
  processed: 0,
  total: null,
  updated: 0,
  failed: 0,
  finished: false,
};

interface SettingsPutResponse {
  error?: string;
  settings?: Partial<AnalyticsSettings>;
}

interface RecalcBatchResponse {
  error?: string;
  updated?: number;
  failed?: number;
  nextOffset?: number;
  total?: number;
  done?: boolean;
}

export function SettingsView({ settings, isDemo }: SettingsViewProps) {
  const router = useRouter();
  const [saved, setSaved] = React.useState<AnalyticsSettings>(() => resolveEngineSettings(settings));
  const [form, setForm] = React.useState<SettingsFormState>(() =>
    settingsToForm(resolveEngineSettings(settings)),
  );
  const [saving, setSaving] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [recalc, setRecalc] = React.useState<RecalcState>(INITIAL_RECALC);

  const parsed = React.useMemo(() => parseSettingsForm(form, saved), [form, saved]);
  const savedForm = React.useMemo(() => settingsToForm(saved), [saved]);
  const isDirty = React.useMemo(
    () => JSON.stringify(form) !== JSON.stringify(savedForm),
    [form, savedForm],
  );

  const errors = parsed.errors;
  const previewSettings = parsed.settings;
  const previewHrZones =
    previewSettings?.hrZones ?? saved.hrZones ?? buildHrZones(saved.maxHr, saved.restHr);
  const previewPaceZones =
    previewSettings?.paceZones ??
    saved.paceZones ??
    resolveEngineSettings({ ...saved, hrZones: previewHrZones }).paceZones ??
    [];

  const update = (patch: Partial<SettingsFormState>) => {
    setServerError(null);
    setForm((previous) => ({ ...previous, ...patch }));
  };

  const updateZoneStart = (index: number, value: string) => {
    setServerError(null);
    setForm((previous) => ({
      ...previous,
      hrZoneStarts: previous.hrZoneStarts.map((current, i) => (i === index ? value : current)),
    }));
  };

  const resetZonesFromKarvonen = () => {
    const maxHr = parsed.settings?.maxHr ?? parseIntegerField(form.maxHr, 120, 240, "").value;
    const restHr = parsed.settings?.restHr ?? parseIntegerField(form.restHr, 30, 200, "").value;
    if (maxHr === null || restHr === null) {
      toast.error("Revisa primero la FC máxima y la FC en reposo.");
      return;
    }
    const zones = buildHrZones(maxHr, restHr);
    update({ hrZoneStarts: zones.map((zone) => String(zone.min)) });
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    if (!parsed.settings) {
      toast.error("Revisa los campos marcados antes de guardar.");
      return;
    }
    if (saving) return;
    setSaving(true);

    const candidate = parsed.settings;

    try {
      if (isDemo) {
        setSaved(candidate);
        setForm(settingsToForm(candidate));
        setRecalc(INITIAL_RECALC);
        toast.success("Ajustes aplicados en modo demo", {
          description: "No se guardan al recargar. Configura DATABASE_URL para persistirlos.",
        });
        return;
      }

      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maxHr: candidate.maxHr,
          restHr: candidate.restHr,
          thresholdPaceSPerKm: candidate.thresholdPaceSPerKm,
          minMovingSpeedMs: candidate.minMovingSpeedMs,
          elevSmoothWindow: candidate.elevSmoothWindow,
          elevHysteresisM: candidate.elevHysteresisM,
          gradeWindowM: candidate.gradeWindowM,
          units: candidate.units,
          hrZones: candidate.hrZones,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as SettingsPutResponse;
      if (!response.ok) {
        throw new Error(payload.error ?? `No se pudieron guardar los ajustes (HTTP ${response.status}).`);
      }
      const next = payload.settings
        ? resolveEngineSettings(payload.settings)
        : candidate;
      setSaved(next);
      setForm(settingsToForm(next));
      setRecalc(INITIAL_RECALC);
      toast.success("Ajustes guardados", {
        description: isDirty
          ? "Puedes recalcular tus actividades existentes para aplicar el nuevo modelo."
          : undefined,
      });
      router.refresh();
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "No se pudieron guardar los ajustes.";
      setServerError(message);
      toast.error("No se pudieron guardar los ajustes", { description: message });
    } finally {
      setSaving(false);
    }
  };

  const handleRecalcAll = async () => {
    if (isDemo || recalc.active || isDirty || !previewSettings) return;
    setRecalc({ active: true, processed: 0, total: null, updated: 0, failed: 0, finished: false });

    let offset = 0;
    let updated = 0;
    let failed = 0;
    let total: number | null = null;

    try {
      for (let guard = 0; guard < 2000; guard += 1) {
        const response = await fetch("/api/settings/recalculate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offset, limit: 6 }),
        });
        const payload = (await response.json().catch(() => ({}))) as RecalcBatchResponse;
        if (!response.ok) {
          throw new Error(
            payload.error ?? `No se pudo recalcular el lote (HTTP ${response.status}).`,
          );
        }
        updated += Number(payload.updated ?? 0);
        failed += Number(payload.failed ?? 0);
        if (typeof payload.total === "number") total = payload.total;
        offset = Number(payload.nextOffset ?? offset);
        setRecalc({
          active: true,
          processed: offset,
          total,
          updated,
          failed,
          finished: false,
        });
        if (payload.done) break;
      }

      setRecalc({
        active: false,
        processed: offset,
        total: total ?? offset,
        updated,
        failed,
        finished: true,
      });
      toast.success("Métricas recalculadas", {
        description: `${updated} actividades actualizadas${failed > 0 ? `, ${failed} con error` : ""}.`,
      });
      router.refresh();
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "No se pudo completar el recálculo.";
      setRecalc((previous) => ({ ...previous, active: false }));
      toast.error("No se pudo completar el recálculo", { description: message });
    }
  };

  const recalcDisabled = isDemo || recalc.active || isDirty || !previewSettings;
  const recalcTitle = isDemo
    ? "Modo demo: el recálculo masivo requiere base de datos (DATABASE_URL)"
    : isDirty
      ? "Guarda los cambios antes de recalcular"
      : !previewSettings
        ? "Corrige los errores del formulario"
        : recalc.active
          ? "Recalculando…"
          : "Recalcula splits, GAP, zonas y carga con los ajustes guardados";

  const recalcPercent =
    recalc.total !== null && recalc.total > 0
      ? Math.min(100, (recalc.processed / recalc.total) * 100)
      : recalc.finished
        ? 100
        : null;

  const zoneRanges = form.hrZoneStarts.map((raw, index) => {
    const start = numericValue(raw);
    const next = index < 4 ? numericValue(form.hrZoneStarts[index + 1]) : null;
    if (raw.trim() === "" || !Number.isFinite(start)) return "—";
    if (index === 4) return `${Math.round(start)}+ ppm`;
    if (next === null || !Number.isFinite(next)) return `${Math.round(start)}+ ppm`;
    return `${Math.round(start)}–${Math.round(next)} ppm`;
  });

  return (
    <div className="relative flex-1">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[380px] bg-[radial-gradient(900px_300px_at_18%_-12%,rgba(252,82,0,0.10),transparent_62%)]" />
      <div className="relative mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <PageHeader
          eyebrow="Configuración"
          title="Ajustes del motor"
          description="Fisiología, zonas y parámetros de suavizado. Los cambios afectan al cálculo de nuevas actividades y al recálculo manual de las existentes."
          actions={
            <>
              {isDemo && <Badge variant="warning">Datos demo</Badge>}
              <Button asChild variant="outline" size="sm">
                <Link href="/settings#recalcular">Recalcular</Link>
              </Button>
            </>
          }
        />

        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_372px]"
        >
          <div className="min-w-0 space-y-5">
            {/* Fisiología y umbral */}
            <Card className="panel overflow-hidden">
              <CardHeader className="pb-0">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                    <HeartPulse className="size-3.5" />
                  </span>
                  <div>
                    <CardTitle>Fisiología y umbral</CardTitle>
                    <CardDescription className="mt-0.5">
                      Base para zonas de FC, TRIMP, rTSS, GAP y aerobic decoupling
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="maxHr">FC máxima (ppm)</Label>
                    <Input
                      id="maxHr"
                      name="maxHr"
                      type="number"
                      inputMode="numeric"
                      min={120}
                      max={240}
                      step={1}
                      value={form.maxHr}
                      onChange={(event) => update({ maxHr: event.target.value })}
                      aria-invalid={Boolean(errors.maxHr)}
                    />
                    <FieldError message={errors.maxHr} />
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                      Referencia para zonas y TRIMP. Rango 120–240.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="restHr">FC en reposo (ppm)</Label>
                    <Input
                      id="restHr"
                      name="restHr"
                      type="number"
                      inputMode="numeric"
                      min={30}
                      max={200}
                      step={1}
                      value={form.restHr}
                      onChange={(event) => update({ restHr: event.target.value })}
                      aria-invalid={Boolean(errors.restHr)}
                    />
                    <FieldError message={errors.restHr} />
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                      Tómalo al despertar. Debe quedar al menos 20 ppm por debajo de la máxima.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="thresholdPace">Ritmo umbral (min/km)</Label>
                    <Input
                      id="thresholdPace"
                      name="thresholdPace"
                      type="text"
                      inputMode="decimal"
                      placeholder="4:30"
                      value={form.thresholdPace}
                      onChange={(event) => update({ thresholdPace: event.target.value })}
                      aria-invalid={Boolean(errors.thresholdPace)}
                      className={cn("font-mono", errors.thresholdPace && "border-destructive")}
                    />
                    <FieldError message={errors.thresholdPace} />
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                      Formato <span className="font-mono">m:ss</span> (4:30 = 270 s/km). Se guarda
                      siempre por kilómetro; las zonas de ritmo se derivan de aquí.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="units">Unidad de distancia</Label>
                    <Select
                      value={form.units}
                      onValueChange={(value) => update({ units: value === "mi" ? "mi" : "km" })}
                    >
                      <SelectTrigger id="units" className="h-9 w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="km">Kilómetros (km)</SelectItem>
                        <SelectItem value="mi">Millas (mi)</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                      Afecta a splits, ritmos mostrados y resúmenes. El umbral sigue en min/km.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Zonas de FC */}
            <Card className="panel overflow-hidden">
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-0">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                    <Activity className="size-3.5" />
                  </span>
                  <div>
                    <CardTitle>Zonas de frecuencia cardíaca</CardTitle>
                    <CardDescription className="mt-0.5">
                      Define dónde empieza cada zona (ppm). El rango superior es el inicio de la
                      siguiente.
                    </CardDescription>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={resetZonesFromKarvonen}
                >
                  <RefreshCw className="size-3.5" /> Karvonen (FC máx/reserva)
                </Button>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="space-y-2">
                  {form.hrZoneStarts.map((value, index) => (
                    <div
                      key={`hr-zone-${index}`}
                      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border bg-surface-subtle px-3 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto_128px]"
                    >
                      <span
                        className="size-2.5 shrink-0 rounded-[3px]"
                        style={{ backgroundColor: ZONE_COLORS[index] }}
                      />
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-medium text-foreground">
                          <span className="font-mono mr-1.5 text-[10.5px] text-muted-foreground">
                            Z{index + 1}
                          </span>
                          {HR_ZONE_NAMES[index]}
                        </p>
                        <p className="font-mono mt-0.5 text-[10px] text-muted-foreground">
                          {zoneRanges[index]}
                        </p>
                      </div>
                      <span className="hidden font-mono text-[9px] tracking-wider text-faint uppercase sm:block">
                        Inicio
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={60}
                          max={250}
                          step={1}
                          value={value}
                          onChange={(event) => updateZoneStart(index, event.target.value)}
                          aria-label={`Inicio de la zona ${index + 1} (${HR_ZONE_NAMES[index]}) en ppm`}
                          aria-invalid={Boolean(errors.hrZones)}
                          className={cn(
                            "h-8 w-[74px] px-2 text-right text-[12px]",
                            errors.hrZones && "border-destructive",
                          )}
                        />
                        <span className="text-[10px] text-muted-foreground">ppm</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-2.5">
                  <FieldError message={errors.hrZones} />
                </div>
                <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">
                  La zona 1 recoge cualquier pulso por debajo de su inicio. Las zonas de ritmo no se
                  editan a mano: se recalculan con el umbral (129 / 114 / 106 / 100 %).
                </p>
              </CardContent>
            </Card>

            {/* Algoritmo */}
            <Card className="panel overflow-hidden">
              <CardHeader className="pb-0">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                    <Settings2 className="size-3.5" />
                  </span>
                  <div>
                    <CardTitle>Algoritmo de métricas</CardTitle>
                    <CardDescription className="mt-0.5">
                      Detección de movimiento, suavizado de elevación, histéresis de D+ y ventana de
                      pendiente
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="minMovingSpeed">Velocidad mínima en movimiento (m/s)</Label>
                    <Input
                      id="minMovingSpeed"
                      name="minMovingSpeed"
                      type="number"
                      inputMode="decimal"
                      min={0.1}
                      max={3}
                      step={0.05}
                      value={form.minMovingSpeed}
                      onChange={(event) => update({ minMovingSpeed: event.target.value })}
                      aria-invalid={Boolean(errors.minMovingSpeed)}
                    />
                    <FieldError message={errors.minMovingSpeed} />
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                      Por debajo de esta velocidad la muestra cuenta como parada. 0,8 m/s equivale a
                      20:50 min/km; súbelo si tus GPS hacen deriva al estar quieto.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="gradeWindow">Ventana de pendiente (m)</Label>
                    <Input
                      id="gradeWindow"
                      name="gradeWindow"
                      type="number"
                      inputMode="decimal"
                      min={5}
                      max={250}
                      step={5}
                      value={form.gradeWindow}
                      onChange={(event) => update({ gradeWindow: event.target.value })}
                      aria-invalid={Boolean(errors.gradeWindow)}
                    />
                    <FieldError message={errors.gradeWindow} />
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                      Distancia sobre la que se calcula la pendiente. Nunca punto a punto: 30 m es
                      un buen equilibrio para GAP y colores del mapa.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="elevSmoothWindow">Ventana de suavizado de elevación</Label>
                    <Input
                      id="elevSmoothWindow"
                      name="elevSmoothWindow"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={51}
                      step={2}
                      value={form.elevSmoothWindow}
                      onChange={(event) => update({ elevSmoothWindow: event.target.value })}
                      aria-invalid={Boolean(errors.elevSmoothWindow)}
                    />
                    <FieldError message={errors.elevSmoothWindow} />
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                      Media móvil centrada sobre las muestras (número impar). 5 suaviza el ruido del
                      altímetro sin borrar colinas cortas.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="elevHysteresis">Histéresis de desnivel (m)</Label>
                    <Input
                      id="elevHysteresis"
                      name="elevHysteresis"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={20}
                      step={0.5}
                      value={form.elevHysteresis}
                      onChange={(event) => update({ elevHysteresis: event.target.value })}
                      aria-invalid={Boolean(errors.elevHysteresis)}
                    />
                    <FieldError message={errors.elevHysteresis} />
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                      Solo se confirma D+ o D− cuando la altitud se aleja este umbral del último
                      extremo. 2 m evita inflar el desnivel por ruido; 0 = sin filtro.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Acciones del formulario */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button type="submit" disabled={saving || !previewSettings} className="sm:min-w-[170px]">
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Guardando…
                  </>
                ) : (
                  <>
                    <Save className="size-4" /> Guardar ajustes
                  </>
                )}
              </Button>
              {isDirty ? (
                <Badge variant="warning">Cambios sin guardar</Badge>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-positive">
                  <CheckCircle2 className="size-3.5" />
                  {isDemo
                    ? "Ajustes aplicados en esta sesión demo"
                    : "Ajustes sincronizados con el servidor"}
                </span>
              )}
              {Object.keys(errors).length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-negative">
                  <AlertTriangle className="size-3.5" /> Corrige los campos marcados
                </span>
              )}
            </div>
            {serverError && (
              <Alert variant="destructive">
                <AlertTriangle />
                <div>
                  <AlertTitle>No se pudieron guardar los ajustes</AlertTitle>
                  <AlertDescription>{serverError}</AlertDescription>
                </div>
              </Alert>
            )}
            {isDemo && (
              <Alert variant="info">
                <Info />
                <div>
                  <AlertTitle>Modo demo</AlertTitle>
                  <AlertDescription>
                    Puedes probar el formulario y ver la previsualización de zonas: los ajustes se
                    aplican solo a esta vista previa local y no se persisten. El recálculo masivo
                    requiere una base de datos PostgreSQL configurada.
                  </AlertDescription>
                </div>
              </Alert>
            )}
          </div>

          {/* Columna lateral */}
          <aside className="space-y-4 xl:sticky xl:top-6">
            <Card className="panel overflow-hidden">
              <CardHeader className="pb-0">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                    <Timer className="size-3.5" />
                  </span>
                  <div>
                    <CardTitle>Zonas resultantes</CardTitle>
                    <CardDescription className="mt-0.5">
                      {previewSettings
                        ? "Previsualización en vivo con los valores del formulario"
                        : "Corrige los errores para actualizar la previsualización"}
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                <div>
                  <p className="mb-2 font-mono text-[9px] tracking-[0.18em] text-muted-foreground uppercase">
                    Frecuencia cardíaca
                  </p>
                  <ul className="space-y-1.5">
                    {previewHrZones.map((zone, index) => (
                      <li
                        key={`preview-hr-${index}`}
                        className="flex items-center justify-between gap-3 text-[11.5px]"
                      >
                        <span className="flex min-w-0 items-center gap-2 text-foreground/80">
                          <span
                            className="size-2 shrink-0 rounded-[2px]"
                            style={{ backgroundColor: ZONE_COLORS[index] }}
                          />
                          <span className="font-mono text-[10px] text-muted-foreground">Z{index + 1}</span>
                          <span className="truncate">{zone.name}</span>
                        </span>
                        <span className="font-numeric shrink-0 text-foreground">
                          {hrRangeLabel(zone)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="h-px bg-surface-subtle" />

                <div>
                  <p className="mb-2 font-mono text-[9px] tracking-[0.18em] text-muted-foreground uppercase">
                    Ritmo y GAP · desde umbral {previewSettings ? formatClock(previewSettings.thresholdPaceSPerKm) : "—"} /km
                  </p>
                  <ul className="space-y-1.5">
                    {previewPaceZones.map((zone, index) => (
                      <li
                        key={`preview-pace-${index}`}
                        className="flex items-center justify-between gap-3 text-[11.5px]"
                      >
                        <span className="flex min-w-0 items-center gap-2 text-foreground/80">
                          <span
                            className="size-2 shrink-0 rounded-[2px]"
                            style={{ backgroundColor: ZONE_COLORS[index] }}
                          />
                          <span className="font-mono text-[10px] text-muted-foreground">Z{index + 1}</span>
                          <span className="truncate">{zone.name}</span>
                        </span>
                        <span className="font-numeric shrink-0 text-foreground">
                          {paceRangeLabel(zone)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[10px] leading-relaxed text-faint">
                    Zonas de ritmo calculadas con los factores 129 / 114 / 106 / 100 % del umbral.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card id="recalcular" className="border-border bg-surface-subtle">
              <CardContent className="space-y-3 p-4">
                <div className="flex items-center gap-2 text-[12.5px] font-semibold text-foreground">
                  <RefreshCw className="size-4 text-primary" />
                  Recalcular actividades existentes
                </div>
                <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                  Aplica los ajustes guardados a todas tus actividades: splits, GAP, zonas,
                  best efforts, TRIMP, rTSS y decoupling. No modifica el FIT original ni los
                  streams crudos.
                </p>

                {isDirty && (
                  <p className="rounded-lg border border-warning/30 bg-warning px-3 py-2 text-[11px] leading-relaxed text-warning">
                    Tienes cambios sin guardar. Guarda primero para recalcular con ellos.
                  </p>
                )}
                {isDemo && (
                  <p className="rounded-lg border border-border bg-surface-subtle px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                    En modo demo el recálculo masivo está desactivado.
                  </p>
                )}

                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => void handleRecalcAll()}
                  disabled={recalcDisabled}
                  title={recalcTitle}
                >
                  <RefreshCw className={cn("size-4", recalc.active && "animate-spin")} />
                  {recalc.active ? "Recalculando…" : "Recalcular todas las métricas"}
                </Button>

                {(recalc.active || recalc.finished) && (
                  <div className="space-y-2 rounded-xl border border-border bg-surface-subtle p-3">
                    <div className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="text-muted-foreground">
                        {recalc.active
                          ? "Procesando actividades…"
                          : recalc.failed > 0
                            ? "Recálculo terminado con incidencias"
                            : "Recálculo completado"}
                      </span>
                      <span className="font-numeric text-foreground/80">
                        {recalc.processed}
                        {recalc.total !== null ? ` / ${recalc.total}` : ""}
                      </span>
                    </div>
                    <Progress value={recalcPercent} aria-label="Progreso del recálculo" />
                    <p className="text-[10.5px] text-muted-foreground">
                      Actualizadas: <span className="font-numeric text-positive">{recalc.updated}</span>
                      {recalc.failed > 0 && (
                        <>
                          {" "}· Con error:{" "}
                          <span className="font-numeric text-negative">{recalc.failed}</span>
                        </>
                      )}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="rounded-xl border border-border bg-surface-subtle p-4 text-[10.5px] leading-relaxed text-muted-foreground">
              <p className="mb-1.5 font-mono text-[9px] tracking-[0.18em] text-muted-foreground uppercase">
                Cómo se calcula
              </p>
              <ul className="space-y-1.5">
                <li>
                  <span className="text-foreground/80">GAP:</span> coste de Minetti normalizado por
                  Cr(0)=3,6, con pendiente limitada a ±45 %.
                </li>
                <li>
                  <span className="text-foreground/80">Pendiente:</span> diferencia de elevación
                  suavizada sobre la ventana de distancia elegida.
                </li>
                <li>
                  <span className="text-foreground/80">Carga:</span> TRIMP = minutos · HRr · 0,64 ·
                  e^(1,92·HRr) (si hay FC) y rTSS = horas · IF² · 100 con IF = velocidad GAP /
                  umbral.
                </li>
                <li>
                  <span className="text-foreground/80">Forma:</span> CTL (EWMA 42 d), ATL (EWMA 7 d),
                  TSB = CTL − ATL.
                </li>
              </ul>
            </div>
          </aside>
        </form>

        <p className="mt-6 text-center text-[10px] text-faint">
          OverPulse · los ajustes se guardan por usuario (filtrados por user_id) en{" "}
          <code className="font-mono text-faint">user_settings</code>
        </p>
      </div>
    </div>
  );
}
