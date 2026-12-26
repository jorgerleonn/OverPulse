import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { ThemeProvider } from "@/components/theme/theme-provider";
import {
  ACCENT_COOKIE,
  THEME_COOKIE,
  normalizeAccent,
  normalizeTheme,
} from "@/lib/theme";

export const metadata: Metadata = {
  title: {
    default: "OverPulse · Running Analytics",
    template: "%s · OverPulse",
  },
  description:
    "Analítica de running FIT-first: carga tus .fit o el ZIP de Strava, explora mapas de calor, GAP, splits, zonas y evolución de forma.",
  applicationName: "OverPulse",
  keywords: ["running", "FIT", "Strava", "GAP", "analytics", "mapa de calor", "PostGIS"],
};

export const viewport: Viewport = {
  themeColor: "#0e1116",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const initialTheme = normalizeTheme(cookieStore.get(THEME_COOKIE)?.value);
  const initialAccent = normalizeAccent(cookieStore.get(ACCENT_COOKIE)?.value);

  return (
    <html
      lang="es"
      data-theme={initialTheme}
      data-accent={initialAccent}
      className="h-full antialiased"
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <ThemeProvider initialTheme={initialTheme} initialAccent={initialAccent}>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
