"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  Filter,
  Flame,
  Layers,
  Loader2,
  RefreshCw,
  Route as RouteIcon,
  Sparkles,
} from "lucide-react";
import type { HeatmapViewport } from "@/components/heatmap/heatmap-map-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  EMPTY_HEATMAP,
  HEATMAP_PALETTE_LIST,
  WORLD_BOUNDS,
  getHeatmapPalette,
  type HeatmapBounds,
  type HeatmapFeatureCollection,
  type HeatmapMode,
  type HeatmapPaletteId,
} from "@/lib/heatmap";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useTheme } from "@/components/theme/theme-provider";

const HeatmapMap = dynamic(
  () => import("@/components/heatmap/heatmap-map-client").then((mod) => mod.HeatmapMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-background">
        <Loader2 className="size-5 animate-spin text-primary" />
      </div>
    ),
  },
);

const SPORT_OPTIONS = [
  { value: "running", label: "Carrera" },
  { value: "trail_running", label: "Trail running" },
  { value: "treadmill_running", label: "Cinta" },
  { value: "track_running", label: "Pista" },
  { value: "cycling", label: "Ciclismo" },
  { value: "mountain_biking", label: "BTT" },
  { value: "gravel_cycling", label: "Gravel" },
  { value: "swimming", label: "Natación" },
  { value: "walking", label: "Caminata" },
  { value: "hiking", label: "Senderismo" },
];

const CACHE_LIMIT = 48;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Normaliza el bbox del viewport: clamp, redondeo y tamaño mínimo. */
function normalizeBounds(bounds: HeatmapBounds): HeatmapBounds {
  let minLat = clamp(Math.min(bounds.minLat, bounds.maxLat), -85, 85);
  let maxLat = clamp(Math.max(bounds.minLat, bounds.maxLat), -85, 85);
  let minLon = clamp(Math.min(bounds.minLon, bounds.maxLon), -180, 180);
  let maxLon = clamp(Math.max(bounds.minLon, bounds.maxLon), -180, 180);

  if (maxLat - minLat < 0.002) {
    const center = (minLat + maxLat) / 2;
    minLat = clamp(center - 0.001, -85, 85);
    maxLat = clamp(center + 0.001, -85, 85);
  }
  if (maxLon - minLon < 0.004) {
    const center = (minLon + maxLon) / 2;
    minLon = clamp(center - 0.002, -180, 180);
    maxLon = clamp(center + 0.002, -180, 180);
  }

  return {
    minLat: round4(minLat),
    maxLat: round4(maxLat),
    minLon: round4(minLon),
    maxLon: round4(maxLon),
  };
}

function appendNumberParam(params: URLSearchParams, key: string, raw: string): void {
  const value = Number(raw);
  if (raw.trim() !== "" && Number.isFinite(value) && value >= 0) {
    params.set(key, String(value));
  }
}

function isFeatureCollection(value: unknown): value is HeatmapFeatureCollection {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    (value as { type?: unknown }).type === "FeatureCollection" &&
    Array.isArray((value as { features?: unknown }).features)
  );
}

function FieldLabel({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return (
    <Label htmlFor={htmlFor} className="text-[10.5px] text-muted-foreground">
      {children}
    </Label>
  );
}

function SectionTitle({
  icon: Icon,
  children,
  badge,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-2">
      <p className="inline-flex items-center gap-1.5 font-mono text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
        <Icon className="size-3.5 text-primary/80" />
        {children}
      </p>
      {badge}
    </div>
  );
}

export function HeatmapView({ isDemo }: { isDemo: boolean }) {
  const { theme, accentOption } = useTheme();
  const accentHex = theme === "dark" ? accentOption.dark : accentOption.light;
  const paletteList = React.useMemo(
    () => HEATMAP_PALETTE_LIST.map((item) => getHeatmapPalette(item.id, accentHex, theme)),
    [accentHex, theme],
  );
  const [mode, setMode] = React.useState<HeatmapMode>("tracks");
  const [paletteId, setPaletteId] = React.useState<HeatmapPaletteId>("orange");
  const [lineOpacity, setLineOpacity] = React.useState(0.21);
  const [heatRadius, setHeatRadius] = React.useState(17);
  const [heatIntensity, setHeatIntensity] = React.useState(0.6);
  const [heatOpacity, setHeatOpacity] = React.useState(0.82);

  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [sport, setSport] = React.useState("all");
  const [minDist, setMinDist] = React.useState("");
  const [maxDist, setMaxDist] = React.useState("");
  const [minElev, setMinElev] = React.useState("");
  const [maxElev, setMaxElev] = React.useState("");
  const [onlyVisible, setOnlyVisible] = React.useState(true);

  const [viewport, setViewport] = React.useState<HeatmapViewport | null>(null);
  const [cache, setCache] = React.useState<Map<string, HeatmapFeatureCollection>>(() => new Map());
  const [lastFeatures, setLastFeatures] = React.useState<HeatmapFeatureCollection>(EMPTY_HEATMAP);
  const [errorState, setErrorState] = React.useState<{ key: string; message: string } | null>(null);
  const [retryTick, setRetryTick] = React.useState(0);

  const handleViewportChange = React.useCallback((next: HeatmapViewport) => {
    setViewport((previous) => {
      if (previous) {
        const a = normalizeBounds(previous.bbox);
        const b = normalizeBounds(next.bbox);
        if (
          Math.abs(a.minLat - b.minLat) < 1e-4 &&
          Math.abs(a.maxLat - b.maxLat) < 1e-4 &&
          Math.abs(a.minLon - b.minLon) < 1e-4 &&
          Math.abs(a.maxLon - b.maxLon) < 1e-4 &&
          Math.abs(previous.zoom - next.zoom) < 0.01
        ) {
          return previous;
        }
      }
      return next;
    });
  }, []);

  /* --------------------------- URL de la consulta ------------------------ */
  const requestUrl = React.useMemo(() => {
    let bounds: HeatmapBounds;
    if (onlyVisible) {
      if (!viewport) return null;
      bounds = normalizeBounds(viewport.bbox);
    } else {
      bounds = normalizeBounds(WORLD_BOUNDS);
    }

    const params = new URLSearchParams();
    params.set("minLat", bounds.minLat.toFixed(4));
    params.set("maxLat", bounds.maxLat.toFixed(4));
    params.set("minLon", bounds.minLon.toFixed(4));
    params.set("maxLon", bounds.maxLon.toFixed(4));
    params.set("limit", "1000");

    if (dateFrom) params.set("from", dateFrom);
    if (dateTo) params.set("to", dateTo);
    appendNumberParam(params, "minDistKm", minDist);
    appendNumberParam(params, "maxDistKm", maxDist);
    appendNumberParam(params, "minElevM", minElev);
    appendNumberParam(params, "maxElevM", maxElev);
    if (sport !== "all") params.set("sport", sport);

    return `/api/heatmap?${params.toString()}`;
  }, [onlyVisible, viewport, dateFrom, dateTo, minDist, maxDist, minElev, maxElev, sport]);

  const fetchKey = requestUrl ? `${requestUrl}#${retryTick}` : null;
  const cached = requestUrl ? cache.get(requestUrl) : undefined;
  const effectiveError = errorState && errorState.key === fetchKey ? errorState.message : null;
  const waitingForMap = onlyVisible && requestUrl === null;
  const loading = Boolean(requestUrl) && !cached && !effectiveError;
  const features = cached ?? lastFeatures;

  /* ------------------------------- Fetch -------------------------------- */
  React.useEffect(() => {
    if (!requestUrl || !fetchKey) return;
    if (cache.has(requestUrl)) return;

    const controller = new AbortController();

    const run = async () => {
      try {
        const response = await fetch(requestUrl, {
          signal: controller.signal,
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        let body: unknown = null;
        try {
          body = await response.json();
        } catch {
          body = null;
        }
        if (!response.ok) {
          const message =
            body &&
            typeof body === "object" &&
            typeof (body as { error?: unknown }).error === "string"
              ? (body as { error: string }).error
              : `No se pudieron cargar las rutas (HTTP ${response.status}).`;
          throw new Error(message);
        }
        if (!isFeatureCollection(body)) {
          throw new Error("La respuesta del mapa de calor no es una colección GeoJSON válida.");
        }
        const collection = body;
        setCache((previous) => {
          const next = new Map(previous);
          next.set(requestUrl, collection);
          if (next.size > CACHE_LIMIT) {
            const oldest = next.keys().next().value;
            if (oldest && oldest !== requestUrl) next.delete(oldest);
          }
          return next;
        });
        setLastFeatures(collection);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setErrorState({
          key: fetchKey,
          message:
            error instanceof Error && error.message
              ? error.message
              : "No se pudieron cargar las rutas del mapa.",
        });
      }
    };

    void run();
    return () => controller.abort();
  }, [requestUrl, fetchKey, cache]);

  const handleRetry = () => {
    setErrorState(null);
    setRetryTick((value) => value + 1);
  };

  const activeFilterCount = [
    dateFrom,
    dateTo,
    minDist,
    maxDist,
    minElev,
    maxElev,
    sport !== "all" ? sport : "",
  ].filter((value) => value !== "").length;

  const clearFilters = () => {
    setDateFrom("");
    setDateTo("");
    setSport("all");
    setMinDist("");
    setMaxDist("");
    setMinElev("");
    setMaxElev("");
    setOnlyVisible(true);
  };

  const palette = paletteList.find((item) => item.id === paletteId) ?? paletteList[0];

  return (
    <div className="relative flex min-h-[calc(100dvh-6.5rem)] w-full flex-col-reverse overflow-hidden bg-background lg:h-[calc(100dvh-4rem)] lg:min-h-0 lg:flex-row">
      {/* Panel de filtros */}
      <aside className="flex w-full shrink-0 flex-col border-t border-border bg-card lg:h-full lg:w-[340px] lg:border-t-0 lg:border-r">
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-foreground">
                  Mapa de calor
                </h1>
              </div>
              {isDemo ? (
                <Badge variant="warning" className="mt-1">
                  Demo
                </Badge>
              ) : (
                <Badge variant="secondary" className="mt-1">
                  PostGIS
                </Badge>
              )}
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
              Trazados simplificados a ~11 m en PostGIS y suavizados al dibujar. Las rutas
              repetidas se superponen y ganan intensidad.
            </p>
          </div>

          {/* Modo */}
          <div>
            <SectionTitle icon={Layers}>Modo de visualización</SectionTitle>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Modo del mapa de calor">
              {(
                [
                  {
                    id: "tracks" as const,
                    label: "Trazados",
                    hint: "Líneas neón",
                    icon: RouteIcon,
                  },
                  {
                    id: "density" as const,
                    label: "Densidad",
                    hint: "Heatmap WebGL",
                    icon: Flame,
                  },
                ] as const
              ).map((option) => {
                const Icon = option.icon;
                const active = mode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMode(option.id)}
                    className={cn(
                      "flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      active
                        ? "border-primary/50 bg-primary/[0.11] shadow-none"
                        : "border-border bg-surface-subtle hover:border-border-strong hover:bg-surface-hover",
                    )}
                  >
                    <Icon
                      className={cn("size-4", active ? "text-primary" : "text-muted-foreground")}
                    />
                    <span
                      className={cn(
                        "text-[12.5px] font-semibold",
                        active ? "text-primary" : "text-foreground",
                      )}
                    >
                      {option.label}
                    </span>
                    <span className="text-[10px] text-muted-foreground">{option.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Estilo */}
          <div className="border-t border-border pt-4">
            <SectionTitle icon={Sparkles}>Estilo</SectionTitle>
            <div className="mb-3">
              <p className="mb-1.5 text-[10.5px] text-muted-foreground">Paleta</p>
              <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Paleta de colores">
                {paletteList.map((item) => {
                  const active = paletteId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      title={item.label}
                      onClick={() => setPaletteId(item.id)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[10.5px] font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                        active
                          ? "border-primary/45 bg-primary/10 text-foreground"
                          : "border-border bg-surface-subtle text-muted-foreground hover:border-border-strong hover:text-foreground",
                      )}
                    >
                      <span
                        className="size-2.5 shrink-0 rounded-full ring-1 ring-border"
                        style={{ backgroundColor: item.swatch }}
                      />
                      <span className="truncate">{item.label.split(" ")[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {mode === "tracks" ? (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                  <span className="text-muted-foreground">Opacidad de trazados</span>
                  <span className="font-numeric text-foreground/80">
                    {formatNumber(lineOpacity * 100, 0)} %
                  </span>
                </div>
                <Slider
                  min={0.12}
                  max={0.28}
                  step={0.01}
                  value={[lineOpacity]}
                  onValueChange={(value) => setLineOpacity(value[0] ?? lineOpacity)}
                  aria-label="Opacidad de los trazados"
                />
                <p className="mt-1.5 text-[10px] leading-relaxed text-faint">
                  Rango 12–28 %. Más opacidad = rutas más intensas; el halo neón se ajusta solo.
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                    <span className="text-muted-foreground">Radio del heatmap</span>
                    <span className="font-numeric text-foreground/80">{Math.round(heatRadius)} px</span>
                  </div>
                  <Slider
                    min={4}
                    max={48}
                    step={1}
                    value={[heatRadius]}
                    onValueChange={(value) => setHeatRadius(value[0] ?? heatRadius)}
                    aria-label="Radio del heatmap"
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                    <span className="text-muted-foreground">Intensidad</span>
                    <span className="font-numeric text-foreground/80">
                      ×{formatNumber(heatIntensity, 1)}
                    </span>
                  </div>
                  <Slider
                    min={0.2}
                    max={2.5}
                    step={0.1}
                    value={[heatIntensity]}
                    onValueChange={(value) => setHeatIntensity(value[0] ?? heatIntensity)}
                    aria-label="Intensidad del heatmap"
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                    <span className="text-muted-foreground">Opacidad</span>
                    <span className="font-numeric text-foreground/80">
                      {formatNumber(heatOpacity * 100, 0)} %
                    </span>
                  </div>
                  <Slider
                    min={0.3}
                    max={1}
                    step={0.01}
                    value={[heatOpacity]}
                    onValueChange={(value) => setHeatOpacity(value[0] ?? heatOpacity)}
                    aria-label="Opacidad del heatmap"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Filtros */}
          <div className="border-t border-border pt-4">
            <SectionTitle
              icon={Filter}
              badge={
                activeFilterCount > 0 ? (
                  <Badge variant="default" className="normal-case tracking-normal">
                    {activeFilterCount} {activeFilterCount === 1 ? "activo" : "activos"}
                  </Badge>
                ) : undefined
              }
            >
              Filtros
            </SectionTitle>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <FieldLabel htmlFor="heat-from">Desde</FieldLabel>
                  <Input
                    id="heat-from"
                    type="date"
                    value={dateFrom}
                    onChange={(event) => setDateFrom(event.target.value)}
                    className="h-8 px-2 text-[11px]"
                  />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel htmlFor="heat-to">Hasta</FieldLabel>
                  <Input
                    id="heat-to"
                    type="date"
                    value={dateTo}
                    onChange={(event) => setDateTo(event.target.value)}
                    className="h-8 px-2 text-[11px]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <FieldLabel htmlFor="heat-sport">Deporte</FieldLabel>
                <Select value={sport} onValueChange={setSport}>
                  <SelectTrigger id="heat-sport" className="h-9 w-full text-[12px]">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos los deportes</SelectItem>
                    {SPORT_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <FieldLabel htmlFor="heat-min-dist">Dist. mín. (km)</FieldLabel>
                  <Input
                    id="heat-min-dist"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={0.5}
                    placeholder="0"
                    value={minDist}
                    onChange={(event) => setMinDist(event.target.value)}
                    className="h-8 px-2 text-[11px]"
                  />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel htmlFor="heat-max-dist">Dist. máx. (km)</FieldLabel>
                  <Input
                    id="heat-max-dist"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={0.5}
                    placeholder="Sin límite"
                    value={maxDist}
                    onChange={(event) => setMaxDist(event.target.value)}
                    className="h-8 px-2 text-[11px]"
                  />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel htmlFor="heat-min-elev">D+ mín. (m)</FieldLabel>
                  <Input
                    id="heat-min-elev"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={10}
                    placeholder="0"
                    value={minElev}
                    onChange={(event) => setMinElev(event.target.value)}
                    className="h-8 px-2 text-[11px]"
                  />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel htmlFor="heat-max-elev">D+ máx. (m)</FieldLabel>
                  <Input
                    id="heat-max-elev"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={10}
                    placeholder="Sin límite"
                    value={maxElev}
                    onChange={(event) => setMaxElev(event.target.value)}
                    className="h-8 px-2 text-[11px]"
                  />
                </div>
              </div>

              <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface-subtle p-3">
                <div className="min-w-0">
                  <Label htmlFor="heat-only-visible" className="text-[12px] font-medium text-foreground">
                    Solo zona visible
                  </Label>
                  <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
                    Consulta PostGIS con el bbox del encuadre actual. Desactívalo para cargar todas
                    las rutas que cumplan los filtros (hasta 1000).
                  </p>
                </div>
                <Switch
                  id="heat-only-visible"
                  checked={onlyVisible}
                  onCheckedChange={setOnlyVisible}
                  aria-label="Cargar solo rutas de la zona visible"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Pie del panel */}
        <div className="space-y-2.5 border-t border-border bg-surface-inset px-4 py-3.5 sm:px-5">
          <div className="flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              {loading ? (
                <>
                  <Loader2 className="size-3 animate-spin text-primary" /> Actualizando…
                </>
              ) : (
                <>
                  <span className="size-1.5 rounded-full bg-positive" />
                  {formatNumber(features.features.length)} rutas dibujadas
                </>
              )}
            </span>
            <span className="font-mono text-[9.5px] text-faint">
              caché {cache.size}/{CACHE_LIMIT}
            </span>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={clearFilters}
              disabled={activeFilterCount === 0 && onlyVisible}
            >
              <RefreshCw className="size-3.5" /> Limpiar filtros
            </Button>
          </div>
          <p className="text-[9.5px] leading-relaxed text-faint">
            Paleta activa: <span className="text-muted-foreground">{palette.label}</span> · Pulsa
            «Exportar PNG» sobre el mapa para descargar la vista actual.
          </p>
        </div>
      </aside>

      {/* Mapa */}
      <div className="relative h-[58dvh] min-h-[400px] w-full lg:h-full lg:min-h-0 lg:flex-1">
        <HeatmapMap
          features={features}
          loading={loading || waitingForMap}
          error={effectiveError}
          onRetry={handleRetry}
          mode={mode}
          paletteId={paletteId}
          lineOpacity={lineOpacity}
          heatRadius={heatRadius}
          heatIntensity={heatIntensity}
          heatOpacity={heatOpacity}
          onViewportChange={handleViewportChange}
        />
      </div>
    </div>
  );
}
