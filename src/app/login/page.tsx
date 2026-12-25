import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Activity,
  BarChart3,
  DatabaseZap,
  Flame,
  Map as MapIcon,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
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
    <div className="relative min-h-dvh overflow-hidden bg-[#06080c]">
      <div className="pointer-events-none absolute inset-0 surface-glow" />
      <div className="pointer-events-none absolute inset-0 telemetry-grid opacity-70 [mask-image:radial-gradient(ellipse_at_top_left,black,transparent_75%)]" />

      <div className="relative mx-auto grid min-h-dvh w-full max-w-[1440px] grid-cols-1 lg:grid-cols-[1.08fr_0.92fr]">
        {/* Panel editorial */}
        <section className="flex flex-col justify-between px-6 pt-8 pb-10 sm:px-10 lg:px-16 lg:py-12">
          <Link href="/" className="flex w-fit items-center gap-3 outline-none">
            <span className="relative flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff7a33] to-[#e63e00] shadow-[0_12px_34px_-10px_rgba(252,82,0,0.95)]">
              <Activity className="size-5 text-[#1c0900]" strokeWidth={2.6} />
              <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-[#06080c] bg-cyan-300" />
            </span>
            <span className="flex flex-col leading-none">
              <span className="text-base font-bold tracking-[0.2em] text-white">OVERPULSE</span>
              <span className="mt-1 font-mono text-[9px] tracking-[0.28em] text-muted-foreground">
                RUN TELEMETRY LAB
              </span>
            </span>
          </Link>

          <div className="my-10 max-w-2xl lg:my-12">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/[0.08] px-3 py-1 font-mono text-[10px] tracking-[0.2em] text-[#ff9a63] uppercase">
              <Flame className="size-3" /> FIT-first · Strava sync opcional
            </div>
            <h1 className="mt-5 text-4xl leading-[1.02] font-semibold tracking-[-0.04em] text-balance text-white sm:text-5xl xl:text-[62px]">
              Cada zancada,
              <br />
              convertida en{" "}
              <span className="text-gradient-orange">telemetría</span>.
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-slate-400">
              Analiza tus entrenamientos como un laboratorio de rendimiento: pendiente real,
              esfuerzo equivalente en llano, carga de entrenamiento y todos tus recorridos sobre un
              mapa vivo.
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
                  className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-3 backdrop-blur-sm"
                >
                  <p className="font-mono text-[9px] tracking-[0.2em] text-slate-500 uppercase">
                    {item.k}
                  </p>
                  <p className="mt-1.5 text-[13px] font-medium text-slate-200">{item.v}</p>
                </div>
              ))}
            </div>

            <div className="mt-8 hidden max-w-xl lg:block">
              <div className="relative h-[150px] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#080c12]/80 p-4 backdrop-blur-sm">
                <div className="flex items-center justify-between font-mono text-[9px] tracking-[0.2em] text-slate-500 uppercase">
                  <span>Perfil de sesión</span>
                  <span className="flex items-center gap-1.5 text-emerald-300/80">
                    <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" /> Live
                    telemetry
                  </span>
                </div>
                <svg
                  viewBox="0 0 560 110"
                  className="mt-3 h-[92px] w-full"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="loginArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#fc5200" stopOpacity="0.42" />
                      <stop offset="100%" stopColor="#fc5200" stopOpacity="0" />
                    </linearGradient>
                    <linearGradient id="loginLine" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#22d3ee" />
                      <stop offset="55%" stopColor="#ffb27a" />
                      <stop offset="100%" stopColor="#fc5200" />
                    </linearGradient>
                  </defs>
                  {[22, 44, 66, 88].map((y) => (
                    <line key={y} x1="0" x2="560" y1={y} y2={y} stroke="rgba(255,255,255,0.05)" />
                  ))}
                  <path
                    d="M0 86 C30 80 44 68 70 70 C100 72 112 46 142 50 C170 54 184 74 210 64 C240 52 252 24 286 30 C318 36 326 62 356 56 C386 50 400 34 432 40 C462 46 486 20 514 24 C536 27 548 18 560 12 L560 110 L0 110 Z"
                    fill="url(#loginArea)"
                  />
                  <path
                    d="M0 86 C30 80 44 68 70 70 C100 72 112 46 142 50 C170 54 184 74 210 64 C240 52 252 24 286 30 C318 36 326 62 356 56 C386 50 400 34 432 40 C462 46 486 20 514 24 C536 27 548 18 560 12"
                    fill="none"
                    stroke="url(#loginLine)"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <circle cx="432" cy="40" r="4" fill="#0b0f15" stroke="#ff8a4c" strokeWidth="2.2" />
                </svg>
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div key={feature.title} className="flex gap-3">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.035] text-primary">
                    <Icon className="size-4" />
                  </span>
                  <div>
                    <p className="text-[13px] font-medium text-slate-200">{feature.title}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{feature.text}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Panel de acceso */}
        <section className="flex items-center justify-center border-t border-white/[0.06] px-6 py-12 lg:border-t-0 lg:border-l lg:px-12">
          <div className="w-full max-w-[420px]">
            <div className="panel rounded-2xl p-6 sm:p-7">
              <div className="mb-6">
                <p className="font-mono text-[10px] tracking-[0.22em] text-primary uppercase">
                  {configured ? "Acceso seguro" : "Vista previa local"}
                </p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">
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

            <div className="mt-5 flex items-center justify-center gap-4 text-[10px] text-slate-600">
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
