"use client";

import * as React from "react";
import type { Feature, FeatureCollection, LineString, Point } from "geojson";
import { Loader2, MapPinOff } from "lucide-react";
import * as maplibregl from "maplibre-gl";
import { gradeBucketIndex } from "@/lib/analytics/zones";
import { quantile, roundTo } from "@/lib/analytics/math";
import { getPublicEnv, resolveMapStyleUrl } from "@/lib/env";
import { useTheme } from "@/components/theme/theme-provider";
import {
  CONTINUOUS_METRIC_DEFS,
  continuousMetricValue,
  GRADE_BUCKET_COLORS,
  GRADE_LEGEND_ITEMS,
  type MapMetric,
} from "@/lib/map-metrics";
import { cn } from "@/lib/utils";

export interface ActivityMapProps {
  lat: (number | null)[];
  lon: (number | null)[];
  grade: number[];
  vel: number[];
  gapPace: (number | null)[];
  hr: (number | null)[];
  cad: (number | null)[];
  alt: (number | null)[];
  altSmooth: (number | null)[];
  pwr: (number | null)[];
  metric: MapMetric;
  hoverIndex: number | null;
  onHoverIndex: (index: number | null) => void;
  className?: string;
}

type LngLat = [number, number];

interface FeatureProps {
  hoverIndex: number;
  bucket?: number;
  value?: number;
}

type MapFeatureCollection = FeatureCollection<LineString, FeatureProps>;
type PointFeatureCollection = FeatureCollection<Point, Record<string, never>>;

const EMPTY_LINES: MapFeatureCollection = { type: "FeatureCollection", features: [] };
const EMPTY_POINTS: PointFeatureCollection = { type: "FeatureCollection", features: [] };

interface SourceWithSetData {
  setData: (data: unknown) => void;
}

interface MapDataRef {
  lat: (number | null)[];
  lon: (number | null)[];
  validIndices: number[];
}

function isValidPoint(lat: number | null | undefined, lon: number | null | undefined): boolean {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

function coordOf(lat: (number | null)[], lon: (number | null)[], index: number): LngLat {
  return [lon[index] as number, lat[index] as number];
}

function buildFullLine(
  lat: (number | null)[],
  lon: (number | null)[],
  validIndices: number[],
): MapFeatureCollection {
  if (validIndices.length < 2) return EMPTY_LINES;
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { hoverIndex: 0 },
        geometry: {
          type: "LineString",
          coordinates: validIndices.map((index) => coordOf(lat, lon, index)),
        },
      },
    ],
  };
}

type ColorData = Pick<
  ActivityMapProps,
  | "lat"
  | "lon"
  | "grade"
  | "vel"
  | "gapPace"
  | "hr"
  | "cad"
  | "alt"
  | "altSmooth"
  | "pwr"
  | "metric"
>;

function buildColoredFeatures(
  data: ColorData,
  validIndices: number[],
): { collection: MapFeatureCollection; domain: [number, number] | null } {
  if (validIndices.length < 2) return { collection: EMPTY_LINES, domain: null };
  const features: Array<Feature<LineString, FeatureProps>> = [];
  const { lat, lon } = data;

  if (data.metric === "grade") {
    let current: {
      bucket: number;
      coords: LngLat[];
      startOrig: number;
      lastOrig: number;
    } | null = null;

    for (let k = 1; k < validIndices.length; k += 1) {
      const prevOrig = validIndices[k - 1];
      const curOrig = validIndices[k];
      const grade = data.grade[curOrig] ?? 0;
      const bucket = gradeBucketIndex(grade);

      if (current && current.bucket === bucket && current.lastOrig === prevOrig) {
        current.coords.push(coordOf(lat, lon, curOrig));
        current.lastOrig = curOrig;
      } else {
        if (current) {
          features.push({
            type: "Feature",
            properties: {
              bucket: current.bucket,
              hoverIndex: Math.round((current.startOrig + current.lastOrig) / 2),
            },
            geometry: { type: "LineString", coordinates: current.coords },
          });
        }
        current = {
          bucket,
          coords: [coordOf(lat, lon, prevOrig), coordOf(lat, lon, curOrig)],
          startOrig: prevOrig,
          lastOrig: curOrig,
        };
      }
    }

    if (current) {
      features.push({
        type: "Feature",
        properties: {
          bucket: current.bucket,
          hoverIndex: Math.round((current.startOrig + current.lastOrig) / 2),
        },
        geometry: { type: "LineString", coordinates: current.coords },
      });
    }

    return { collection: { type: "FeatureCollection", features }, domain: null };
  }

  const metric = data.metric;
  const chunkSize = 4;
  const values: number[] = [];

  for (let start = 0; start < validIndices.length - 1; start += chunkSize) {
    const end = Math.min(start + chunkSize, validIndices.length - 1);
    const chunkIndices = validIndices.slice(start, end + 1);
    const chunkValues: number[] = [];

    for (const orig of chunkIndices) {
      const value = continuousMetricValue(metric, {
        vel: data.vel[orig] ?? 0,
        gapPace: data.gapPace[orig] ?? null,
        hr: data.hr[orig] ?? null,
        cad: data.cad[orig] ?? null,
        elevation: data.altSmooth[orig] ?? data.alt[orig] ?? null,
        pwr: data.pwr[orig] ?? null,
      });
      if (value !== null && Number.isFinite(value)) chunkValues.push(value);
    }

    if (chunkValues.length < Math.ceil(chunkIndices.length / 2)) continue;

    const average = chunkValues.reduce((sum, value) => sum + value, 0) / chunkValues.length;
    values.push(average);
    features.push({
      type: "Feature",
      properties: {
        value: roundTo(average, 3),
        hoverIndex: Math.round((validIndices[start] + validIndices[end]) / 2),
      },
      geometry: {
        type: "LineString",
        coordinates: chunkIndices.map((orig) => coordOf(lat, lon, orig)),
      },
    });
  }

  if (values.length === 0) {
    return { collection: { type: "FeatureCollection", features }, domain: null };
  }

  const sorted = [...values].sort((a, b) => a - b);
  let low = quantile(sorted, 0.05) ?? sorted[0];
  let high = quantile(sorted, 0.95) ?? sorted[sorted.length - 1];
  if (high - low < 1e-6) {
    const pad = Math.max(0.5, Math.abs(high) * 0.02);
    low -= pad;
    high += pad;
  }

  return { collection: { type: "FeatureCollection", features }, domain: [low, high] };
}

function colorExpression(metric: MapMetric, domain: [number, number] | null): unknown {
  if (metric === "grade") {
    return [
      "match",
      ["get", "bucket"],
      0,
      GRADE_BUCKET_COLORS[0],
      1,
      GRADE_BUCKET_COLORS[1],
      2,
      GRADE_BUCKET_COLORS[2],
      3,
      GRADE_BUCKET_COLORS[3],
      4,
      GRADE_BUCKET_COLORS[4],
      5,
      GRADE_BUCKET_COLORS[5],
      "#94a3b8",
    ];
  }
  if (!domain) return "#94a3b8";
  const palette = CONTINUOUS_METRIC_DEFS[metric].palette;
  const [low, high] = domain;
  const stops: unknown[] = [];
  for (let i = 0; i < palette.length; i += 1) {
    const ratio = palette.length === 1 ? 0 : i / (palette.length - 1);
    stops.push(low + (high - low) * ratio, palette[i]);
  }
  return ["interpolate", ["linear"], ["get", "value"], ...stops];
}

function setLineColor(
  map: InstanceType<typeof maplibregl.Map>,
  metric: MapMetric,
  domain: [number, number] | null,
): void {
  try {
    (
      map as unknown as {
        setPaintProperty: (layerId: string, name: string, value: unknown) => void;
      }
    ).setPaintProperty("activity-line", "line-color", colorExpression(metric, domain));
  } catch {
    // La capa aún no existe o el estilo se está recargando.
  }
}

/* -------------------------------------------------------------------------- */
/* Leyendas                                                                   */
/* -------------------------------------------------------------------------- */

function MapLegend({
  metric,
  domain,
}: {
  metric: MapMetric;
  domain: [number, number] | null;
}) {
  if (metric === "grade") {
    return (
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[265px] rounded-xl border border-border bg-card p-2.5 shadow-2xl backdrop-blur-md">
        <p className="mb-1.5 font-mono text-[9px] tracking-[0.18em] text-muted-foreground uppercase">
          Pendiente
        </p>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
          {GRADE_LEGEND_ITEMS.map((item) => (
            <div key={item.key} className="flex items-center gap-1.5">
              <span
                className="size-2 shrink-0 rounded-[2px]"
                style={{ backgroundColor: item.color }}
              />
              <span className="text-[10px] leading-tight text-foreground/80">
                {item.label}
                <span className="ml-1 font-mono text-[9px] text-muted-foreground">{item.range}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const def = CONTINUOUS_METRIC_DEFS[metric];
  const gradient = `linear-gradient(90deg, ${def.palette.join(", ")})`;

  return (
    <div className="pointer-events-none absolute bottom-3 left-3 z-10 w-[230px] rounded-xl border border-border bg-card p-2.5 shadow-2xl backdrop-blur-md">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="font-mono text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
          {def.title}
        </p>
        <span className="font-mono text-[9px] text-faint">
          {def.lowWord} → {def.highWord}
        </span>
      </div>
      {domain ? (
        <>
          <div
            className="h-2 w-full rounded-full ring-1 ring-border"
            style={{ background: gradient }}
          />
          <div className="font-numeric mt-1 flex items-center justify-between text-[10px] text-foreground/80">
            <span>{def.labelFor(domain[0])}</span>
            <span>{def.labelFor(domain[1])}</span>
          </div>
        </>
      ) : (
        <p className="text-[10px] text-muted-foreground">
          Sin datos de {def.title.toLowerCase()} en esta actividad.
        </p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Componente                                                                 */
/* -------------------------------------------------------------------------- */

export function ActivityMap({
  lat,
  lon,
  grade,
  vel,
  gapPace,
  hr,
  cad,
  alt,
  altSmooth,
  pwr,
  metric,
  hoverIndex,
  onHoverIndex,
  className,
}: ActivityMapProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<InstanceType<typeof maplibregl.Map> | null>(null);
  const hoverRef = React.useRef(onHoverIndex);
  const [ready, setReady] = React.useState(false);
  const [mapError, setMapError] = React.useState(false);
  const { theme } = useTheme();
  const styleUrl = resolveMapStyleUrl(theme, getPublicEnv().mapStyleUrl);

  const validIndices = React.useMemo(() => {
    const indices: number[] = [];
    const count = Math.min(lat.length, lon.length);
    for (let i = 0; i < count; i += 1) {
      if (isValidPoint(lat[i], lon[i])) indices.push(i);
    }
    return indices;
  }, [lat, lon]);

  const hasGps = validIndices.length >= 2;

  const dataRef = React.useRef<MapDataRef>({ lat, lon, validIndices });

  React.useEffect(() => {
    hoverRef.current = onHoverIndex;
  }, [onHoverIndex]);

  React.useEffect(() => {
    dataRef.current = { lat, lon, validIndices };
  }, [lat, lon, validIndices]);

  const fullLine = React.useMemo(
    () => buildFullLine(lat, lon, validIndices),
    [lat, lon, validIndices],
  );

  const colored = React.useMemo(
    () =>
      buildColoredFeatures(
        { lat, lon, grade, vel, gapPace, hr, cad, alt, altSmooth, pwr, metric },
        validIndices,
      ),
    [lat, lon, grade, vel, gapPace, hr, cad, alt, altSmooth, pwr, metric, validIndices],
  );

  /* Crear mapa (se remonta por actividad gracias a `key` en el padre) */
  React.useEffect(() => {
    if (!hasGps) return;
    const container = containerRef.current;
    if (!container) return;

    let map: InstanceType<typeof maplibregl.Map>;
    try {
      // El worker hermano de MapLibre se sirve desde /public (ver
      // scripts/copy-maplibre-worker.mjs); sin esto Turbopack no lo encuentra.
      maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      map = new maplibregl.Map({
        container,
        style: styleUrl,
        center: [-3.677, 40.415],
        zoom: 13,
        attributionControl: false,
      });
    } catch {
      queueMicrotask(() => setMapError(true));
      return;
    }
    mapRef.current = map;
    let loaded = false;

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 90 }), "bottom-left");

    map.on("load", () => {
      if (mapRef.current !== map) return;
      loaded = true;

      const current = dataRef.current;
      const bounds = new maplibregl.LngLatBounds();
      for (const index of current.validIndices) {
        bounds.extend([current.lon[index] as number, current.lat[index] as number]);
      }
      if (current.validIndices.length >= 2) {
        map.fitBounds(bounds, {
          padding: { top: 52, bottom: 64, left: 44, right: 44 },
          maxZoom: 16,
          duration: 0,
        });
      }

      map.addSource("activity-halo", { type: "geojson", data: EMPTY_LINES });
      map.addSource("activity-base", { type: "geojson", data: EMPTY_LINES });
      map.addSource("activity-line", { type: "geojson", data: EMPTY_LINES });
      map.addSource("activity-point", { type: "geojson", data: EMPTY_POINTS });

      map.addLayer({
        id: "activity-halo",
        type: "line",
        source: "activity-halo",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#04070b",
          "line-opacity": 0.72,
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, 7, 16, 12],
          "line-blur": 0.6,
        },
      });
      map.addLayer({
        id: "activity-base",
        type: "line",
        source: "activity-base",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#93a4b8",
          "line-opacity": 0.32,
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2.4, 16, 4],
        },
      });
      map.addLayer({
        id: "activity-line",
        type: "line",
        source: "activity-line",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#94a3b8",
          "line-opacity": 0.98,
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, 3.4, 16, 6.5],
        },
      });
      map.addLayer({
        id: "activity-point",
        type: "circle",
        source: "activity-point",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 5, 16, 7.5],
          "circle-color": "#ffffff",
          "circle-stroke-color": "#fc5200",
          "circle-stroke-width": 3,
          "circle-stroke-opacity": 1,
          "circle-pitch-alignment": "map",
        },
      });

      map.on("mousemove", "activity-line", (event) => {
        const features = map.queryRenderedFeatures(event.point, {
          layers: ["activity-line"],
        });
        const hoverValue = features[0]?.properties?.hoverIndex;
        const index = Number(hoverValue);
        if (Number.isFinite(index)) hoverRef.current(index);
      });
      map.on("mouseenter", "activity-line", () => {
        map.getCanvas().style.cursor = "crosshair";
      });
      map.on("mouseleave", "activity-line", () => {
        map.getCanvas().style.cursor = "";
        hoverRef.current(null);
      });

      setMapError(false);
      setReady(true);
    });

    map.on("error", () => {
      if (!loaded) setMapError(true);
    });

    return () => {
      mapRef.current = null;
      map.remove();
    };
  }, [hasGps, styleUrl]);

  /* Aplicar datos y color cuando cambia la métrica o la actividad */
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const halo = map.getSource("activity-halo") as unknown as SourceWithSetData | undefined;
    const base = map.getSource("activity-base") as unknown as SourceWithSetData | undefined;
    const line = map.getSource("activity-line") as unknown as SourceWithSetData | undefined;
    if (!halo || !base || !line) return;

    base.setData(fullLine);
    halo.setData(colored.collection);
    line.setData(colored.collection);
    setLineColor(map, metric, colored.domain);
  }, [ready, metric, colored, fullLine]);

  /* Marcador sincronizado con el hover de la gráfica o del mapa */
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const pointSource = map.getSource("activity-point") as unknown as SourceWithSetData | undefined;
    if (!pointSource) return;

    if (
      hoverIndex !== null &&
      hoverIndex >= 0 &&
      hoverIndex < lat.length &&
      isValidPoint(lat[hoverIndex], lon[hoverIndex])
    ) {
      const feature: Feature<Point, Record<string, never>> = {
        type: "Feature",
        properties: {},
        geometry: {
          type: "Point",
          coordinates: [lon[hoverIndex] as number, lat[hoverIndex] as number],
        },
      };
      pointSource.setData({ type: "FeatureCollection", features: [feature] });
    } else {
      pointSource.setData(EMPTY_POINTS);
    }
  }, [hoverIndex, ready, lat, lon]);

  if (!hasGps) {
    return (
      <div
        className={cn(
          "flex h-full w-full flex-col items-center justify-center gap-2 bg-card px-6 text-center",
          className,
        )}
      >
        <span className="flex size-11 items-center justify-center rounded-xl border border-border bg-surface-subtle text-muted-foreground">
          <MapPinOff className="size-5" />
        </span>
        <p className="text-[13px] font-medium text-foreground/80">Sin datos GPS</p>
        <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">
          Esta actividad no incluye posiciones válidas (por ejemplo, una cinta de correr o un FIT
          sin señal GPS).
        </p>
      </div>
    );
  }

  return (
    <div className={cn("relative h-full w-full overflow-hidden bg-background", className)}>
      {/* El CSS de MapLibre define `.maplibregl-map { position: relative }` sin
          capa y pisa las utilidades de Tailwind; por eso el contenedor real va
          dentro de un wrapper ya posicionado y con tamaño explícito. */}
      <div className="absolute inset-0">
        <div
          ref={containerRef}
          className="h-full w-full"
          style={{ width: "100%", height: "100%" }}
          aria-label="Mapa de la actividad"
        />
      </div>

      {!ready && !mapError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-background">
          <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-2 text-xs text-foreground/80 shadow-xl backdrop-blur">
            <Loader2 className="size-3.5 animate-spin text-primary" /> Cargando mapa…
          </div>
        </div>
      )}

      {mapError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-card px-6 text-center">
          <MapPinOff className="size-5 text-muted-foreground" />
          <p className="text-[13px] font-medium text-foreground/80">No se pudo cargar el mapa base</p>
          <p className="max-w-sm text-[11px] leading-relaxed text-muted-foreground">
            Comprueba tu conexión o la variable{" "}
            <code className="font-mono text-muted-foreground">NEXT_PUBLIC_MAP_STYLE_URL</code>. Los datos
            de la actividad siguen disponibles en la gráfica y las tablas.
          </p>
        </div>
      )}

      {ready && <MapLegend metric={metric} domain={colored.domain} />}
    </div>
  );
}
