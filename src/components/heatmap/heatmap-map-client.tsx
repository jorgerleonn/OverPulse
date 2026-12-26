"use client";

import * as React from "react";
import { Camera, Loader2, MapPinOff, RefreshCw } from "lucide-react";
import * as maplibregl from "maplibre-gl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getPublicEnv, resolveMapStyleUrl } from "@/lib/env";
import { useTheme } from "@/components/theme/theme-provider";
import {
  EMPTY_HEATMAP,
  getHeatmapPalette,
  smoothHeatmapCollection,
  type HeatmapBounds,
  type HeatmapFeatureCollection,
  type HeatmapMode,
  type HeatmapPaletteId,
} from "@/lib/heatmap";
import { cn } from "@/lib/utils";

export interface HeatmapViewport {
  bbox: HeatmapBounds;
  zoom: number;
}

export interface HeatmapMapProps {
  features: HeatmapFeatureCollection;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  mode: HeatmapMode;
  paletteId: HeatmapPaletteId;
  lineOpacity: number;
  heatRadius: number;
  heatIntensity: number;
  heatOpacity: number;
  onViewportChange: (viewport: HeatmapViewport) => void;
  className?: string;
}

type SourceWithSetData = { setData: (data: unknown) => void };

const MADRID_CENTER: [number, number] = [-3.7038, 40.4168];

/**
 * Con capas `line` cada vértice de cada ruta alimenta el acumulador del
 * heatmap; con decenas de rutas superpuestas la densidad se dispara. El slider
 * de UI (×0.2–×2.5) se escala a este factor para obtener un gradiente legible.
 */
const HEATMAP_INTENSITY_FACTOR = 0.02;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readViewport(map: InstanceType<typeof maplibregl.Map>): HeatmapViewport {
  const bounds = map.getBounds();
  const south = clamp(bounds.getSouth(), -85, 85);
  const north = clamp(bounds.getNorth(), -85, 85);
  let west = clamp(bounds.getWest(), -180, 180);
  let east = clamp(bounds.getEast(), -180, 180);
  if (west > east) {
    west = -180;
    east = 180;
  }
  return {
    bbox: {
      minLat: Math.min(south, north),
      maxLat: Math.max(south, north),
      minLon: west,
      maxLon: east,
    },
    zoom: map.getZoom(),
  };
}

export function HeatmapMap({
  features,
  loading,
  error,
  onRetry,
  mode,
  paletteId,
  lineOpacity,
  heatRadius,
  heatIntensity,
  heatOpacity,
  onViewportChange,
  className,
}: HeatmapMapProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<InstanceType<typeof maplibregl.Map> | null>(null);
  const onViewportRef = React.useRef(onViewportChange);
  const [ready, setReady] = React.useState(false);
  const [mapError, setMapError] = React.useState(false);
  const { theme, accentOption } = useTheme();
  const accentHex = theme === "dark" ? accentOption.dark : accentOption.light;
  const styleUrl = resolveMapStyleUrl(theme, getPublicEnv().mapStyleUrl);
  const palette = getHeatmapPalette(paletteId, accentHex, theme);
  const featureCount = features.features.length;
  // En Trazados se suavizan las polilíneas (~2× puntos) para que las esquinas
  // de la geometría simplificada no se vean como segmentos rectos. En
  // Densidad se mantiene la geometría original para no alterar la intensidad
  // calibrada del acumulador de vértices.
  const tracksFeatures = React.useMemo(
    () => smoothHeatmapCollection(features),
    [features],
  );
  const sourceFeatures = mode === "tracks" ? tracksFeatures : features;

  React.useEffect(() => {
    onViewportRef.current = onViewportChange;
  }, [onViewportChange]);

  /* ------------------------------ Crear mapa ----------------------------- */
  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let map: InstanceType<typeof maplibregl.Map>;
    try {
      maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
      map = new maplibregl.Map({
        container,
        style: styleUrl,
        center: MADRID_CENTER,
        zoom: 12,
        attributionControl: false,
        canvasContextAttributes: { preserveDrawingBuffer: true },
      });
    } catch {
      queueMicrotask(() => setMapError(true));
      return;
    }
    mapRef.current = map;
    let loaded = false;

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 96 }), "bottom-left");

    map.on("load", () => {
      if (mapRef.current !== map) return;
      loaded = true;

      map.addSource("routes", { type: "geojson", data: EMPTY_HEATMAP });
      map.addLayer({
        id: "heat-glow",
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#fc5200",
          "line-opacity": 0.08,
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 2.5, 12, 4, 15, 8, 18, 14],
          "line-blur": 3.5,
        },
      });
      map.addLayer({
        id: "heat-lines",
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ff7a33",
          "line-opacity": 0.2,
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.8, 12, 1.3, 15, 2.4, 18, 4.5],
        },
      });
      map.addLayer({
        id: "heat-density",
        type: "heatmap",
        source: "routes",
        layout: { visibility: "none" },
        paint: {
          "heatmap-weight": 1,
          "heatmap-intensity": 0.6 * HEATMAP_INTENSITY_FACTOR,
          "heatmap-radius": 22,
          "heatmap-opacity": 0.85,
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0,
            "rgba(252,82,0,0)",
            0.2,
            "rgba(124,45,18,0.55)",
            0.4,
            "rgba(220,70,10,0.82)",
            0.6,
            "rgba(251,146,60,0.93)",
            0.8,
            "rgba(253,224,71,0.97)",
            1,
            "rgba(255,255,255,1)",
          ],
        },
      });

      const emit = () => {
        if (mapRef.current !== map) return;
        onViewportRef.current(readViewport(map));
      };
      map.on("moveend", emit);
      map.on("zoomend", emit);

      setMapError(false);
      setReady(true);
      emit();
    });

    map.on("error", () => {
      if (!loaded) setMapError(true);
    });

    return () => {
      mapRef.current = null;
      map.remove();
    };
  }, [styleUrl]);

  /* --------------------------- Datos de las rutas ------------------------ */
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const source = map.getSource("routes") as unknown as SourceWithSetData | undefined;
    if (!source) return;
    source.setData(sourceFeatures);
  }, [ready, sourceFeatures]);

  /* ------------------------ Estilo según modo/paleta --------------------- */
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const bus = map as unknown as {
      setPaintProperty: (layer: string, name: string, value: unknown) => void;
      setLayoutProperty: (layer: string, name: string, value: unknown) => void;
    };
    const active = getHeatmapPalette(paletteId, accentHex, theme);

    try {
      if (mode === "tracks") {
        bus.setLayoutProperty("heat-density", "visibility", "none");
        bus.setLayoutProperty("heat-glow", "visibility", "visible");
        bus.setLayoutProperty("heat-lines", "visibility", "visible");

        bus.setPaintProperty("heat-glow", "line-color", active.glowColor);
        bus.setPaintProperty("heat-glow", "line-opacity", Math.max(0.04, lineOpacity * 0.42));
        bus.setPaintProperty("heat-glow", "line-width", [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          2.5,
          12,
          4,
          15,
          8,
          18,
          14,
        ]);
        bus.setPaintProperty("heat-glow", "line-blur", 3.5);

        bus.setPaintProperty("heat-lines", "line-color", active.lineColor);
        bus.setPaintProperty("heat-lines", "line-opacity", lineOpacity);
        bus.setPaintProperty("heat-lines", "line-width", [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          0.8,
          12,
          1.3,
          15,
          2.4,
          18,
          4.5,
        ]);
      } else {
        bus.setLayoutProperty("heat-glow", "visibility", "none");
        bus.setLayoutProperty("heat-lines", "visibility", "none");
        bus.setLayoutProperty("heat-density", "visibility", "visible");

        bus.setPaintProperty(
          "heat-density",
          "heatmap-intensity",
          heatIntensity * HEATMAP_INTENSITY_FACTOR,
        );
        bus.setPaintProperty("heat-density", "heatmap-radius", heatRadius);
        bus.setPaintProperty("heat-density", "heatmap-opacity", heatOpacity);
        bus.setPaintProperty("heat-density", "heatmap-color", [
          "interpolate",
          ["linear"],
          ["heatmap-density"],
          0,
          active.heatRamp[0],
          0.2,
          active.heatRamp[1],
          0.4,
          active.heatRamp[2],
          0.6,
          active.heatRamp[3],
          0.8,
          active.heatRamp[4],
          1,
          active.heatRamp[5],
        ]);
      }
    } catch {
      // El estilo puede estar recargándose; el siguiente efecto lo reaplica.
    }
  }, [
    ready,
    mode,
    paletteId,
    accentHex,
    theme,
    lineOpacity,
    heatRadius,
    heatIntensity,
    heatOpacity,
  ]);

  /* ------------------------------ Export PNG ----------------------------- */
  const handleExport = () => {
    const map = mapRef.current;
    if (!map) return;
    try {
      map.triggerRepaint();
      const canvas = map.getCanvas();
      const dataUrl = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = `overpulse-heatmap-${mode}-${new Date().toISOString().slice(0, 10)}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success("Mapa exportado como PNG");
    } catch {
      toast.error("No se pudo exportar el PNG del mapa");
    }
  };

  const showEmpty = ready && !loading && !error && featureCount === 0;

  return (
    <div className={cn("relative h-full w-full overflow-hidden bg-background", className)}>
      <div className="absolute inset-0">
        <div
          ref={containerRef}
          className="h-full w-full"
          style={{ width: "100%", height: "100%" }}
          aria-label="Mapa de calor de rutas"
        />
      </div>

      {/* Exportar PNG */}
      <div className="absolute top-3 left-3 z-10">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={handleExport}
          disabled={!ready}
          className="border border-border bg-card text-foreground shadow-xl backdrop-blur-md hover:bg-[#141d29]"
        >
          <Camera className="size-3.5" /> Exportar PNG
        </Button>
      </div>

      {/* Leyenda */}
      {ready && (
        <div className="pointer-events-none absolute bottom-9 left-3 z-10 max-w-[240px] rounded-xl border border-border bg-card px-3 py-2 shadow-2xl backdrop-blur-md">
          {mode === "tracks" ? (
            <>
              <div className="flex items-center gap-2">
                <span className="relative flex h-3 w-7 items-center">
                  <span
                    className="absolute inset-x-0 h-[5px] rounded-full opacity-30 blur-[3px]"
                    style={{ backgroundColor: palette.glowColor }}
                  />
                  <span
                    className="relative h-[2px] w-full rounded-full"
                    style={{ backgroundColor: palette.lineColor }}
                  />
                </span>
                <span className="font-mono text-[9px] tracking-[0.14em] text-foreground/80 uppercase">
                  Trazados · {palette.label}
                </span>
              </div>
              <p className="mt-1 text-[10px] text-muted-foreground">
                Opacidad {Math.round(lineOpacity * 100)} % · las rutas repetidas brillan más
              </p>
            </>
          ) : (
            <>
              <p className="font-mono text-[9px] tracking-[0.14em] text-foreground/80 uppercase">
                Densidad · {palette.label}
              </p>
              <div
                className="mt-1.5 h-2 w-full rounded-full ring-1 ring-border"
                style={{ background: palette.gradientCss }}
              />
              <div className="mt-1 flex justify-between font-mono text-[9px] text-muted-foreground">
                <span>baja</span>
                <span>alta</span>
              </div>
            </>
          )}
          <p className="mt-1.5 border-t border-border pt-1.5 font-mono text-[9px] text-muted-foreground">
            {featureCount} {featureCount === 1 ? "ruta" : "rutas"} en el mapa
          </p>
        </div>
      )}

      {/* Cargando rutas */}
      {loading && (
        <div className="pointer-events-none absolute top-16 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-[11px] whitespace-nowrap text-foreground shadow-xl backdrop-blur-md">
          <Loader2 className="size-3.5 animate-spin text-primary" /> Cargando rutas…
        </div>
      )}

      {/* Error de carga de datos */}
      {error && !loading && (
        <div
          role="alert"
          className="absolute top-16 left-1/2 z-20 w-[min(92%,390px)] -translate-x-1/2 rounded-xl border border-negative/30 bg-card p-3.5 text-center shadow-2xl backdrop-blur-md"
        >
          <p className="text-[12.5px] font-medium text-negative">{error}</p>
          <Button type="button" size="sm" variant="outline" onClick={onRetry} className="mt-2.5">
            <RefreshCw className="size-3.5" /> Reintentar
          </Button>
        </div>
      )}

      {/* Sin resultados */}
      {showEmpty && (
        <div className="pointer-events-none absolute top-1/2 left-1/2 z-10 w-[min(88%,340px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-4 text-center shadow-2xl backdrop-blur-md">
          <MapPinOff className="mx-auto size-5 text-muted-foreground" />
          <p className="mt-2 text-[12.5px] font-medium text-foreground">
            Sin rutas en esta zona con los filtros actuales
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            Aleja el mapa, desactiva «Solo zona visible» o amplía los filtros del panel.
          </p>
        </div>
      )}

      {/* Cargando mapa base */}
      {!ready && !mapError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-background">
          <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-2 text-xs text-foreground/80 shadow-xl backdrop-blur">
            <Loader2 className="size-3.5 animate-spin text-primary" /> Cargando mapa…
          </div>
        </div>
      )}

      {/* Error del mapa base */}
      {mapError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-card px-6 text-center">
          <MapPinOff className="size-5 text-muted-foreground" />
          <p className="text-[13px] font-medium text-foreground/80">No se pudo cargar el mapa base</p>
          <p className="max-w-sm text-[11px] leading-relaxed text-muted-foreground">
            Comprueba tu conexión o la variable{" "}
            <code className="font-mono text-muted-foreground">NEXT_PUBLIC_MAP_STYLE_URL</code>.
          </p>
        </div>
      )}
    </div>
  );
}
