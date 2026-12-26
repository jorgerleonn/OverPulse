"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addUtcDays } from "@/lib/analytics/math";
import { formatDateShort, formatDateTime, formatNumber, utcDateKey } from "@/lib/format";
import type {
  StravaErrorResponse,
  StravaRateLimit,
  StravaStatus,
  StravaSyncBatchResponse,
} from "@/lib/strava/types";
import { cn } from "@/lib/utils";

interface StravaConnectionCardProps {
  initialStatus: StravaStatus;
}

interface SyncTotals {
  processed: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  page: number;
  errors: string[];
}

const EMPTY_TOTALS: SyncTotals = {
  processed: 0,
  created: 0,
  updated: 0,
  skipped: 0,
  failed: 0,
  page: 1,
  errors: [],
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rateLimitText(rateLimit: StravaRateLimit | null): string | null {
  if (!rateLimit) return null;
  const shortLimit = rateLimit.limit[0];
  const dailyLimit = rateLimit.limit[1];
  const shortUsage = rateLimit.usage[0];
  const dailyUsage = rateLimit.usage[1];
  const parts: string[] = [];
  if (typeof shortLimit === "number" && typeof shortUsage === "number") {
    parts.push(`${formatNumber(shortUsage)}/${formatNumber(shortLimit)} ventana corta`);
  }
  if (typeof dailyLimit === "number" && typeof dailyUsage === "number") {
    parts.push(`${formatNumber(dailyUsage)}/${formatNumber(dailyLimit)} diario`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function StatCell({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface-subtle px-2 py-1.5 text-center">
      <p className={cn("font-numeric text-[15px] leading-none font-semibold text-foreground", tone)}>
        {formatNumber(value)}
      </p>
      <p className="mt-1 text-[9px] tracking-[0.1em] text-muted-foreground uppercase">{label}</p>
    </div>
  );
}

export function StravaConnectionCard({ initialStatus }: StravaConnectionCardProps) {
  const router = useRouter();
  const [status, setStatus] = React.useState<StravaStatus>(initialStatus);
  const [syncing, setSyncing] = React.useState(false);
  const [syncMode, setSyncMode] = React.useState<"incremental" | "range" | null>(null);
  const [summary, setSummary] = React.useState<SyncTotals | null>(null);
  const [rateLimit, setRateLimit] = React.useState<StravaRateLimit | null>(null);
  const [retryInfo, setRetryInfo] = React.useState<{ attempt: number; seconds: number } | null>(
    null,
  );
  const [syncError, setSyncError] = React.useState<string | null>(null);
  const [rangeOpen, setRangeOpen] = React.useState(false);
  const [fromKey, setFromKey] = React.useState(() =>
    addUtcDays(utcDateKey(new Date()), -89),
  );
  const [toKey, setToKey] = React.useState(() => utcDateKey(new Date()));
  const [confirmDisconnect, setConfirmDisconnect] = React.useState(false);
  const [disconnecting, setDisconnecting] = React.useState(false);

  const refreshStatus = React.useCallback(async () => {
    try {
      const response = await fetch("/api/strava/status", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as StravaStatus;
      setStatus(data);
    } catch {
      // El estado local sigue siendo válido aunque falle el refresco.
    }
  }, []);

  const runSync = async (
    mode: "incremental" | "range",
    range?: { after: number; before: number },
  ) => {
    if (syncing || !status.connected) return;

    setSyncing(true);
    setSyncMode(mode);
    setSyncError(null);
    setRetryInfo(null);
    setSummary(EMPTY_TOTALS);

    const totals: SyncTotals = { ...EMPTY_TOTALS, errors: [] };
    let page = 1;
    let offset = 0;
    let retryAttempt = 0;
    let batches = 0;

    try {
      while (batches < 2000) {
        const body = {
          mode,
          page,
          offset,
          batchSize: 4,
          resync: mode === "range",
          hadFailures: totals.failed > 0,
          ...(mode === "range" && range ? { after: range.after, before: range.before } : {}),
        };

        let response: Response;
        try {
          response = await fetch("/api/strava/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
        } catch {
          throw new Error("No se pudo contactar con el servidor. Revisa tu conexión.");
        }

        const payload = (await response.json().catch(() => ({}))) as Partial<StravaSyncBatchResponse> &
          StravaErrorResponse;

        if (response.status === 429) {
          const retryAfterHeader = Number(response.headers.get("retry-after"));
          const waitSecondsRaw = Number(payload.retryAfterSeconds ?? retryAfterHeader);
          const waitSeconds =
            Number.isFinite(waitSecondsRaw) && waitSecondsRaw > 0 ? waitSecondsRaw : null;

          if (retryAttempt >= 3 || (waitSeconds !== null && waitSeconds > 120)) {
            throw new Error(
              waitSeconds !== null
                ? `Límite de peticiones de Strava alcanzado. Reintenta en ${Math.ceil(waitSeconds / 60)} min.`
                : "Límite de peticiones de Strava alcanzado. Reintenta en unos minutos.",
            );
          }

          // Backoff exponencial en cliente (el servidor ya reintenta una vez).
          const delayMs =
            waitSeconds !== null
              ? Math.min(waitSeconds * 1000, 30_000)
              : Math.min(30_000, 1_500 * 2 ** retryAttempt);
          retryAttempt += 1;
          setRetryInfo({ attempt: retryAttempt, seconds: Math.max(1, Math.ceil(delayMs / 1000)) });
          toast.warning(
            `Límite de Strava alcanzado; reintentando en ${Math.max(1, Math.ceil(delayMs / 1000))} s…`,
          );
          await sleep(delayMs);
          continue;
        }

        if (!response.ok) {
          throw new Error(payload.error || `No se pudo sincronizar (HTTP ${response.status}).`);
        }

        retryAttempt = 0;
        setRetryInfo(null);
        batches += 1;

        totals.processed += Number(payload.processed ?? 0);
        totals.created += Number(payload.created ?? 0);
        totals.updated += Number(payload.updated ?? 0);
        totals.skipped += Number(payload.skipped ?? 0);
        totals.failed += Number(payload.failed ?? 0);
        totals.page = Number(payload.page ?? page);
        for (const message of payload.errors ?? []) {
          if (totals.errors.length < 5 && !totals.errors.includes(message)) {
            totals.errors.push(message);
          }
        }
        if (payload.rateLimit) {
          setRateLimit(payload.rateLimit);
        }
        setSummary({ ...totals, errors: [...totals.errors] });

        if (payload.done) {
          await refreshStatus();
          break;
        }
        if (payload.hasMoreOnPage) {
          offset = Number(payload.nextOffset ?? offset);
        } else {
          page += 1;
          offset = 0;
        }
      }

      if (totals.created === 0 && totals.updated === 0 && totals.failed === 0) {
        toast.info("Strava no tenía actividades nuevas", {
          description:
            totals.skipped > 0
              ? `${totals.skipped} ya estaban en tu historial.`
              : "No hay actividades en el rango seleccionado.",
        });
      } else {
        toast.success(mode === "incremental" ? "Sincronización completada" : "Rango re-sincronizado", {
          description: `${totals.created} nuevas · ${totals.updated} actualizadas · ${totals.skipped} omitidas${
            totals.failed > 0 ? ` · ${totals.failed} con error` : ""
          }`,
        });
      }
      router.refresh();
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "No se pudo sincronizar con Strava.";
      setSyncError(message);
      toast.error("No se pudo sincronizar con Strava", { description: message });
    } finally {
      setSyncing(false);
      setSyncMode(null);
      setRetryInfo(null);
    }
  };

  const handleRangeSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (syncing) return;
    const fromMs = Date.parse(`${fromKey}T00:00:00.000Z`);
    const toMs = Date.parse(`${toKey}T23:59:59.000Z`);
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromKey > toKey) {
      toast.error("Rango de fechas no válido", {
        description: "La fecha inicial debe ser anterior o igual a la final.",
      });
      return;
    }
    void runSync("range", {
      after: Math.floor(fromMs / 1000),
      before: Math.floor(toMs / 1000),
    });
  };

  const handleDisconnect = async () => {
    if (disconnecting) return;
    setDisconnecting(true);
    try {
      const response = await fetch("/api/strava/disconnect", { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || `No se pudo desconectar (HTTP ${response.status}).`);
      }
      setStatus((previous) => ({
        ...previous,
        connected: false,
        athleteId: null,
        lastSyncedAt: null,
        expiresAt: null,
        scope: null,
        activityCount: 0,
      }));
      setConfirmDisconnect(false);
      setRangeOpen(false);
      setSummary(null);
      setSyncError(null);
      setRetryInfo(null);
      setRateLimit(null);
      toast.success("Strava desconectado", {
        description: "Tus actividades ya sincronizadas se conservan en OverPulse.",
      });
      router.refresh();
    } catch (error) {
      toast.error("No se pudo desconectar Strava", {
        description: error instanceof Error ? error.message : "Inténtalo de nuevo.",
      });
    } finally {
      setDisconnecting(false);
    }
  };

  const limitText = rateLimitText(rateLimit);
  const rangeInvalid = fromKey > toKey || !fromKey || !toKey;

  /* --------------------------- Cabecera común --------------------------- */
  const header = (
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
          <Link2 className="size-4" />
        </span>
        <div>
          <p className="font-mono text-[9px] tracking-[0.2em] text-primary uppercase">
            OAuth oficial
          </p>
          <p className="mt-0.5 text-[15px] leading-tight font-semibold tracking-tight text-foreground">
            Strava
          </p>
        </div>
      </div>
      {status.connected ? (
        <Badge variant="success">
          <span className="size-1.5 rounded-full bg-positive" /> Conectado
        </Badge>
      ) : (
        <Badge variant="outline">No conectado</Badge>
      )}
    </div>
  );

  return (
    <Card className="panel overflow-hidden">
      <CardContent className="space-y-4 p-4">
        {header}

        {/* Sin configuración de Strava */}
        {!status.configured && (
          <>
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              La sincronización oficial es opcional: sin API key la app funciona al 100 % con
              archivos <code className="font-mono text-[10.5px] text-foreground">.fit</code> y el ZIP
              de Strava.
            </p>
            <div className="rounded-xl border border-border bg-surface-subtle p-3">
              <p className="text-[11px] font-medium text-foreground/80">Para activarla:</p>
              <ol className="mt-1.5 space-y-1 text-[10.5px] leading-relaxed text-muted-foreground">
                <li>
                  <span className="font-mono text-muted-foreground">01</span> Crea una app gratuita en{" "}
                  <a
                    href="https://www.strava.com/settings/api"
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-primary underline decoration-[#ff9a63]/30 underline-offset-2 hover:decoration-[#ff9a63]"
                  >
                    strava.com/settings/api
                  </a>
                  .
                </li>
                <li>
                  <span className="font-mono text-muted-foreground">02</span> Añade a{" "}
                  <code className="font-mono text-muted-foreground">.env.local</code>{" "}
                  <code className="font-mono text-[10px] text-foreground/80">STRAVA_CLIENT_ID</code>,{" "}
                  <code className="font-mono text-[10px] text-foreground/80">STRAVA_CLIENT_SECRET</code>{" "}
                  y la base de datos (
                  <code className="font-mono text-[10px] text-foreground/80">DATABASE_URL</code>).
                </li>
                <li>
                  <span className="font-mono text-muted-foreground">03</span> Callback domain: tu dominio (o{" "}
                  <code className="font-mono text-muted-foreground">localhost</code>).
                </li>
              </ol>
            </div>
            <Button type="button" className="w-full" disabled>
              <ExternalLink className="size-4" /> Conectar con Strava
            </Button>
            <p className="text-[10px] leading-relaxed text-faint">
              Sin cookies de sesión ni scraping: solo se usa la API oficial con OAuth 2.0.
            </p>
          </>
        )}

        {/* Strava configurado pero falta la base de datos */}
        {status.configured && !status.serverReady && (
          <>
            <Alert variant="warning">
              <AlertTriangle />
              <div>
                <AlertTitle>Falta configuración de servidor</AlertTitle>
                <AlertDescription>
                  <code className="font-mono text-warning">STRAVA_CLIENT_ID</code> y{" "}
                  <code className="font-mono text-warning">STRAVA_CLIENT_SECRET</code> están
                  presentes, pero la sincronización necesita PostgreSQL configurado{" "}
                  (<code className="font-mono text-warning">DATABASE_URL</code>) para custodiar los
                  tokens en el servidor.
                </AlertDescription>
              </div>
            </Alert>
            <Button type="button" className="w-full" disabled>
              <ExternalLink className="size-4" /> Conectar con Strava
            </Button>
          </>
        )}

        {/* Configurado, sin conexión */}
        {status.configured && status.serverReady && !status.connected && (
          <>
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              Conecta tu cuenta para importar actividades y streams automáticamente. Solo se piden
              permisos de lectura (<code className="font-mono text-[10.5px] text-foreground/80">read</code>,{" "}
              <code className="font-mono text-[10.5px] text-foreground/80">activity:read_all</code>).
            </p>
            <Button asChild className="w-full">
              <a href="/api/strava/auth">
                <ExternalLink className="size-4" /> Conectar con Strava
              </a>
            </Button>
            <div className="flex items-start gap-2 rounded-lg border border-border bg-surface-subtle p-2.5 text-[10px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-positive" />
              <p>
                Los tokens se guardan en la tabla privada `strava_connections` de tu PostgreSQL,
                accesible solo desde Route Handlers del servidor; el refresh token se renueva
                automáticamente. Puedes desconectar cuando quieras.
              </p>
            </div>
            <p className="text-[10px] leading-relaxed text-faint">
              Strava limita las llamadas por app (aprox. 100 cada 15 min y 1.000 al día). La sync
              va por lotes, respeta HTTP 429 con backoff y cada actividad nueva consume 2 llamadas
              (detalle + streams).
            </p>
          </>
        )}

        {/* Conectado */}
        {status.connected && (
          <>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg border border-border bg-surface-subtle px-2.5 py-2">
                <p className="font-mono text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">
                  Atleta
                </p>
                <p className="font-numeric mt-0.5 truncate text-foreground">
                  {status.athleteId ?? "—"}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface-subtle px-2.5 py-2">
                <p className="font-mono text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">
                  Actividades Strava
                </p>
                <p className="font-numeric mt-0.5 text-foreground">
                  {formatNumber(status.activityCount)}
                </p>
              </div>
              <div className="col-span-2 rounded-lg border border-border bg-surface-subtle px-2.5 py-2">
                <p className="flex items-center gap-1.5 font-mono text-[8.5px] tracking-[0.14em] text-muted-foreground uppercase">
                  <Clock className="size-3" /> Última sincronización
                </p>
                <p className="mt-0.5 text-foreground/80">
                  {status.lastSyncedAt ? formatDateTime(status.lastSyncedAt) : "Aún no sincronizada"}
                </p>
              </div>
            </div>

            {status.scope && (
              <p className="truncate font-mono text-[9.5px] text-faint" title={status.scope}>
                scope: {status.scope}
              </p>
            )}

            <div className="space-y-2">
              <Button
                type="button"
                className="w-full"
                onClick={() => void runSync("incremental")}
                disabled={syncing}
              >
                <RefreshCw className={cn("size-4", syncing && syncMode === "incremental" && "animate-spin")} />
                {syncing && syncMode === "incremental" ? "Sincronizando…" : "Sincronizar ahora"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setRangeOpen((value) => !value)}
                disabled={syncing}
                aria-expanded={rangeOpen}
              >
                <CalendarDays className="size-4" />
                {rangeOpen ? "Ocultar re-sincronización" : "Re-sincronizar rango"}
              </Button>
            </div>

            {rangeOpen && (
              <form
                onSubmit={handleRangeSubmit}
                className="space-y-2.5 rounded-xl border border-border bg-surface-subtle p-3"
              >
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Vuelve a descargar detalle y streams de las actividades de Strava dentro del
                  rango y actualiza sus métricas.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="strava-from" className="text-[10px] text-muted-foreground">
                      Desde
                    </Label>
                    <Input
                      id="strava-from"
                      type="date"
                      value={fromKey}
                      max={toKey}
                      onChange={(event) => setFromKey(event.target.value)}
                      className="h-8 px-2 text-[11px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="strava-to" className="text-[10px] text-muted-foreground">
                      Hasta
                    </Label>
                    <Input
                      id="strava-to"
                      type="date"
                      value={toKey}
                      min={fromKey}
                      onChange={(event) => setToKey(event.target.value)}
                      className="h-8 px-2 text-[11px]"
                    />
                  </div>
                </div>
                {rangeInvalid && (
                  <p className="text-[10.5px] text-negative">
                    La fecha inicial debe ser anterior o igual a la final.
                  </p>
                )}
                <Button
                  type="submit"
                  size="sm"
                  className="w-full"
                  disabled={syncing || rangeInvalid}
                >
                  {syncing && syncMode === "range" ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="size-3.5" />
                  )}
                  {syncing && syncMode === "range" ? "Re-sincronizando…" : "Re-sincronizar rango"}
                </Button>
              </form>
            )}

            {/* Progreso / resultado de la sincronización */}
            {(syncing || summary || syncError || retryInfo) && (
              <div className="space-y-2.5 rounded-xl border border-border bg-surface-subtle p-3" aria-live="polite">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    {syncing ? (
                      <Loader2 className="size-3.5 animate-spin text-primary" />
                    ) : syncError ? (
                      <AlertTriangle className="size-3.5 text-negative" />
                    ) : (
                      <CheckCircle2 className="size-3.5 text-positive" />
                    )}
                    {syncing
                      ? syncMode === "range"
                        ? "Re-sincronizando rango…"
                        : "Sincronizando con Strava…"
                      : syncError
                        ? "Sincronización interrumpida"
                        : "Sincronización finalizada"}
                  </span>
                  {syncing && summary && (
                    <span className="font-mono text-[9.5px] text-muted-foreground">
                      página {summary.page}
                    </span>
                  )}
                </div>

                {retryInfo && (
                  <div className="rounded-lg border border-warning/30 bg-warning px-2.5 py-2 text-[10.5px] leading-relaxed text-warning">
                    Strava respondió 429 (límite de peticiones). Reintentando en {retryInfo.seconds} s
                    · intento {retryInfo.attempt}/3.
                  </div>
                )}

                {summary && (summary.processed > 0 || summary.created + summary.updated + summary.skipped > 0) && (
                  <>
                    <div className="grid grid-cols-4 gap-1.5">
                      <StatCell label="Nuevas" value={summary.created} tone="text-positive" />
                      <StatCell label="Actual." value={summary.updated} tone="text-info" />
                      <StatCell label="Omitidas" value={summary.skipped} tone="text-warning" />
                      <StatCell label="Errores" value={summary.failed} tone="text-negative" />
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      {formatNumber(summary.processed)} actividades procesadas en este lote
                      {syncing ? "; continúa con el siguiente…" : "."}
                    </p>
                  </>
                )}

                {summary && summary.errors.length > 0 && (
                  <ul className="space-y-1 text-[10px] leading-relaxed text-warning">
                    {summary.errors.slice(0, 3).map((message) => (
                      <li key={message}>· {message}</li>
                    ))}
                  </ul>
                )}

                {syncError && (
                  <div className="rounded-lg border border-negative/30 bg-negative px-2.5 py-2 text-[10.5px] leading-relaxed text-negative">
                    {syncError}
                  </div>
                )}
              </div>
            )}

            {/* Rate limits */}
            <div className="rounded-lg border border-border bg-surface-subtle p-2.5 text-[10px] leading-relaxed text-muted-foreground">
              <p className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
                <Info className="size-3" /> Límites de la API de Strava
              </p>
              <p className="mt-1">
                {limitText ? (
                  <>
                    Último uso leído: <span className="font-mono text-foreground/80">{limitText}</span>.
                  </>
                ) : (
                  <>Se leen las cabeceras X-RateLimit-Usage / X-RateLimit-Limit en cada llamada.</>
                )}{" "}
                La sincronización va por lotes de 4 y aplica backoff exponencial ante HTTP 429.
                Cada actividad nueva consume 2 llamadas (detalle + streams).
              </p>
            </div>

            {/* Desconectar */}
            {!confirmDisconnect ? (
              <button
                type="button"
                onClick={() => setConfirmDisconnect(true)}
                disabled={syncing || disconnecting}
                className="inline-flex items-center gap-1.5 rounded text-[11px] text-muted-foreground transition-colors hover:text-negative focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-40"
              >
                <Trash2 className="size-3.5" /> Desconectar Strava
              </button>
            ) : (
              <div className="space-y-2 rounded-xl border border-negative/30 bg-negative p-3">
                <p className="text-[11px] leading-relaxed text-negative">
                  Se borrarán los tokens de Strava. Tus actividades ya sincronizadas se conservan.
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() => void handleDisconnect()}
                    disabled={disconnecting}
                    className="flex-1"
                  >
                    {disconnecting ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="size-3.5" />
                    )}
                    {disconnecting ? "Desconectando…" : "Confirmar"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmDisconnect(false)}
                    disabled={disconnecting}
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            )}

            <p className="text-[10px] leading-relaxed text-faint">
              Última actividad:{" "}
              {status.lastSyncedAt
                ? formatDateShort(status.lastSyncedAt)
                : "sin sincronizaciones todavía"}
              . La sincronización incremental usa <code className="font-mono">after=epoch</code>{" "}
              con un día de solapamiento.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
