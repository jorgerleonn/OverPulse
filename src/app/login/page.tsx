import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  BarChart3,
  DatabaseZap,
  Flame,
  Map as MapIcon,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { OverPulseMark } from "@/components/brand/overpulse-mark";
import { getViewer } from "@/lib/auth";
import { isDatabaseConfigured } from "@/lib/env";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Acceso",
  description: "Entra en OverPulse o explora el modo demo con datos sintéticos.",
};

function safeNext(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}

const FEATURES = [
  {
    icon: UploadCloud,
    title: "FIT-first, sin scraping",
    text: "Arrastra .fit, .fit.gz o el ZIP oficial de exportación de Strava. El binario se procesa en tu navegador.",
  },
  {
    icon: BarChart3,
    title: "Motor matemático propio",
    text: "GAP con curva de Minetti, suavizado de elevación con histéresis, splits y best efforts interpolados.",
  },
  {
    icon: MapIcon,
    title: "Mapas con PostGIS",
    text: "Trazados densos y heatmap de densidad sobre MapLibre GL, con geometrías simplificadas en PostgreSQL/PostGIS. Todo se guarda en tu propio servidor.",
  },
  {
    icon: ShieldCheck,
    title: "Strava opcional y seguro",
    text: "OAuth 2.0 oficial con refresh tokens guardados solo en servidor. Sin API key, la app funciona igual.",
  },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const configured = isDatabaseConfigured();
  const viewer = await getViewer();
  const next = safeNext(params.next);

  if (configured && viewer) {
    redirect(next);
  }

  const callbackError =
    typeof params.error === "string"
      ? "No se pudo completar el acceso. Inténtalo de nuevo o solicita un nuevo enlace."
      : undefined;

  return (
    <div className="relative min-h-dvh overflow-hidden bg-background">
      <div className="pointer-events-none absolute inset-0 surface-glow" />
      <div className="pointer-events-none absolute inset-0 telemetry-grid opacity-70 [mask-image:radial-gradient(ellipse_at_top_left,black,transparent_75%)]" />

      <div className="relative mx-auto grid min-h-dvh w-full max-w-[1440px] grid-cols-1 lg:grid-cols-[1.08fr_0.92fr]">
        {/* Panel editorial */}
        <section className="flex flex-col justify-between px-6 pt-8 pb-10 sm:px-10 lg:px-16 lg:py-12">
          <Link href="/" className="flex w-fit items-center gap-3 outline-none">
            <OverPulseMark className="size-10" />
            <span className="flex flex-col leading-none">
              <span className="text-base font-bold tracking-[0.2em] text-foreground">OVERPULSE</span>
              <span className="mt-1 font-mono text-[9px] tracking-[0.28em] text-muted-foreground">
                RUN TELEMETRY LAB
              </span>
            </span>
          </Link>

          <div className="my-10 max-w-2xl lg:my-12">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/[0.08] px-3 py-1 font-mono text-[10px] tracking-[0.16em] text-primary uppercase">
              <Flame className="size-3" /> FIT-first · Strava OAuth opcional
            </div>
            <h1 className="mt-5 text-4xl leading-[1.05] font-semibold tracking-[-0.035em] text-balance text-foreground sm:text-5xl xl:text-[58px]">
              Mide tu{" "}
              <span className="text-gradient-orange">progreso real</span>.
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
              Running analytics FIT-first: carga tus archivos{" "}
              <span className="font-mono text-[13px] text-foreground">.fit</span> o el ZIP de Strava
              y entiende tu volumen, tu carga y tu eficiencia aeróbica sin depender de servicios
              externos.
            </p>

            <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { k: "GAP", v: "Minetti" },
                { k: "Carga", v: "CTL · ATL · TSB" },
                { k: "Mapas", v: "PostGIS propio" },
                { k: "Formato", v: ".FIT / .ZIP" },
              ].map((item) => (
                <div
                  key={item.k}
                  className="rounded-xl border border-border bg-card px-3.5 py-3"
                >
                  <p className="font-mono text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
                    {item.k}
                  </p>
                  <p className="mt-1.5 text-[13px] font-medium text-foreground">{item.v}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div key={feature.title} className="flex gap-3">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-subtle text-primary">
                    <Icon className="size-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-medium text-foreground">{feature.title}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{feature.text}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Panel de acceso */}
        <section className="flex items-center justify-center border-t border-border px-6 py-12 lg:border-t-0 lg:border-l lg:px-12">
          <div className="w-full max-w-[420px]">
            <div className="panel rounded-2xl p-6 sm:p-7">
              <div className="mb-6">
                <p className="font-mono text-[10px] tracking-[0.22em] text-primary uppercase">
                  {configured ? "Acceso seguro" : "Vista previa local"}
                </p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
                  {configured ? "Entra en tu laboratorio" : "Explora sin configurar nada"}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {configured
                    ? "Inicia sesión o crea una cuenta para guardar tus actividades, archivos FIT y ajustes en tu servidor."
                    : "Sin DATABASE_URL la app arranca en modo demo con un historial sintético completo."}
                </p>
              </div>

              <LoginForm next={next} configured={configured} initialError={callbackError} />
            </div>

            <div className="mt-5 flex items-center justify-center gap-4 text-[10px] text-faint">
              <span className="inline-flex items-center gap-1.5">
                <DatabaseZap className="size-3" /> Next.js 16 · PostgreSQL · PostGIS
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="size-3" /> Autoalojado · sesión httpOnly
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
