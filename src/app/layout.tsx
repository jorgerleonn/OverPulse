import type { Metadata, Viewport } from "next";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { Toaster } from "sonner";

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
  themeColor: "#07090d",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className="dark h-full antialiased">
      <body className="flex min-h-full flex-col bg-background text-foreground">
        {children}
        <Toaster
          theme="dark"
          position="top-right"
          richColors
          closeButton
          toastOptions={{
            style: {
              background: "#0d131c",
              border: "1px solid #243042",
              color: "#e9eef5",
            },
          }}
        />
      </body>
    </html>
  );
}
