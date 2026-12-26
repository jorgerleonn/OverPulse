import type { Metadata } from "next";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileArchive,
  Fingerprint,
  HardDrive,
  Info,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { ImportWorkbench } from "@/components/import/import-workbench";
import { StravaConnectionCard } from "@/components/import/strava-connection-card";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireViewer } from "@/lib/auth";
import { getUserSettings } from "@/lib/data/settings";
import { getStravaStatus } from "@/lib/strava/status";

export const metadata: Metadata = {
  title: "Importar",
  description:
    "Importa .fit, .fit.gz o el ZIP de exportación de Strava con procesado local en Web Worker, deduplicación SHA-256 y sincronización opcional vía OAuth oficial de Strava. Todo se guarda en tu propio servidor PostgreSQL/PostGIS.",
};

const SAVE_STEPS = [
  {
    icon: Fingerprint,
    title: "Deduplica",
    text: "SHA-256 del .fit, ID de Strava e inicio + distancia redondeada.",
  },
  {
    icon: HardDrive,
    title: "Archiva el original",
    text: "Archiva el original en el disco del servidor en {user_id}/{activity_id}/.",
  },
  {
    icon: Database,
    title: "Guarda telemetría",
    text: "Inserta la actividad, streams columnares, splits, best efforts y zonas.",
  },
  {
    icon: UploadCloud,
    title: "Calcula el mapa",
    text: "PostGIS simplifica la trazada (~11 m) y la deja lista para el heatmap.",
  },
];

const STRAVA_NOTICES: Record<
  string,
  { variant: "success" | "info" | "warning" | "destructive"; title: string; text: string }
> = {
  connected: {
    variant: "success",
    title: "Strava conectado",
    text: "Tu cuenta está enlazada mediante OAuth oficial. Pulsa «Sincronizar ahora» en la tarjeta de Strava para importar tus actividades.",
  },
  denied: {
    variant: "warning",
    title: "Autorización de Strava cancelada",
    text: "No se concedió acceso, así que no se guardó ningún token. Puedes intentarlo de nuevo cuando quieras.",
  },
  state_error: {
    variant: "destructive",
    title: "Sesión OAuth caducada o no válida",
    text: "El parámetro de seguridad no coincidía con la cookie. Vuelve a pulsar «Conectar con Strava».",
  },
  missing_code: {
    variant: "destructive",
    title: "Strava no devolvió el código de autorización",
    text: "Comprueba la redirect URI configurada en tu app de Strava e inténtalo otra vez.",
  },
  token_error: {
    variant: "destructive",
    title: "Strava rechazó el intercambio de tokens",
    text: "Revisa STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET y que la redirect URI coincida exactamente con la registrada en Strava.",
  },
  not_configured: {
    variant: "info",
    title: "Strava no está configurado en este entorno",
    text: "La importación .fit/ZIP sigue funcionando al 100 %. Para activar la sincronización oficial añade STRAVA_CLIENT_ID y STRAVA_CLIENT_SECRET.",
  },
  server_not_configured: {
    variant: "warning",
    title: "Falta configuración de servidor para Strava",
    text: "La sincronización oficial necesita la base de datos configurada (DATABASE_URL) además de las credenciales de Strava.",
  },
};

function readNotice(raw: string | string[] | undefined) {
  const code = Array.isArray(raw) ? raw[0] : raw;
  if (!code) return null;
  return STRAVA_NOTICES[code] ?? null;
}

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const viewer = await requireViewer();
  const [settings, stravaStatus, params] = await Promise.all([
    getUserSettings(viewer),
    getStravaStatus(viewer),
    searchParams,
  ]);
  const notice = readNotice(params.strava);

  return (
    <div className="surface-glow relative flex-1">
      <div className="pointer-events-none absolute inset-0 telemetry-grid opacity-35 [mask-image:linear-gradient(to_bottom,black,transparent_55%)]" />
      <div className="relative mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <PageHeader
          eyebrow="Ingesta"
          title="Importar actividades"
          description="Arrastra tus archivos FIT o el ZIP oficial de Strava. El análisis ocurre en tu navegador; solo los .fit originales viajan a tu servidor al confirmar."
          actions={
            <>
              <Badge variant="default">.fit first</Badge>
              <Badge variant="secondary">Web Worker</Badge>
              <Badge variant="outline">Dedup SHA-256</Badge>
            </>
          }
        />

        {notice && (
          <Alert variant={notice.variant} className="mt-5">
            {notice.variant === "success" ? (
              <CheckCircle2 />
            ) : notice.variant === "info" ? (
              <Info />
            ) : (
              <AlertTriangle />
            )}
            <div>
              <AlertTitle>{notice.title}</AlertTitle>
              <AlertDescription>{notice.text}</AlertDescription>
            </div>
          </Alert>
        )}

        <div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_336px]">
          <div className="min-w-0">
            <ImportWorkbench isDemo={viewer.isDemo} settings={settings} />
          </div>

          <aside className="flex flex-col gap-4">
            <StravaConnectionCard initialStatus={stravaStatus} />

            <Card className="panel overflow-hidden">
              <CardHeader className="pb-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-7 items-center justify-center rounded-lg border border-primary/20 bg-primary/[0.08] text-primary">
                    <ShieldCheck className="size-3.5" />
                  </span>
                  <div>
                    <p className="font-mono text-[9px] tracking-[0.2em] text-primary uppercase">
                      Al confirmar
                    </p>
                    <CardTitle className="mt-0.5">Qué ocurre con tus archivos</CardTitle>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                <ol className="space-y-3.5">
                  {SAVE_STEPS.map((step, index) => {
                    const Icon = step.icon;
                    return (
                      <li key={step.title} className="flex gap-3">
                        <div className="relative flex flex-col items-center">
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-subtle font-mono text-[10px] text-muted-foreground">
                            0{index + 1}
                          </span>
                          {index < SAVE_STEPS.length - 1 && (
                            <span className="mt-1 h-full w-px bg-surface-subtle" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 pb-1">
                          <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-foreground">
                            <Icon className="size-3.5 text-primary/80" />
                            {step.title}
                          </p>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                            {step.text}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </CardContent>
            </Card>

            <Card className="border-border bg-surface-subtle">
              <CardContent className="space-y-3 p-4">
                <div className="flex items-center gap-2 text-[12px] font-semibold text-foreground">
                  <FileArchive className="size-4 text-primary" />
                  Exportación oficial de Strava
                </div>
                <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                  En Strava: <span className="text-foreground/80">Ajustes → Mi cuenta → Descargar tus
                  datos</span>. Descomprime o sube directamente el ZIP: la app lee los{" "}
                  <code className="font-mono text-[10.5px] text-foreground/80">.fit</code> /{" "}
                  <code className="font-mono text-[10.5px] text-foreground/80">.fit.gz</code> de su
                  interior y, si existe,{" "}
                  <code className="font-mono text-[10.5px] text-foreground/80">activities.csv</code>{" "}
                  para recuperar nombres y tipos. También sirve para conciliar actividades si más
                  adelante conectas la API oficial.
                </p>
                <div className="h-px bg-surface-subtle" />
                <ul className="space-y-1.5 text-[11.5px] text-muted-foreground">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 size-3 shrink-0 text-positive" />
                    Compatible con FIT estándar de Garmin, Polar, Suunto, COROS o Wahoo.
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 size-3 shrink-0 text-positive" />
                    Límite del bucket: 50 MB por archivo .fit.
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 size-3 shrink-0 text-positive" />
                    Sin cookies, sin scraping y sin API key obligatoria.
                  </li>
                </ul>
              </CardContent>
            </Card>
          </aside>
        </div>
      </div>
    </div>
  );
}
