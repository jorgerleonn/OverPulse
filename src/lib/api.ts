import "server-only";
import { NextResponse } from "next/server";
import { getViewer, type Viewer } from "@/lib/auth";

export type AuthResult =
  | { viewer: Viewer; response: null }
  | { viewer: null; response: NextResponse };

export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

/** Para GET: exige sesión real (en modo demo no hay datos privados que leer). */
export async function requireApiViewer(): Promise<AuthResult> {
  const viewer = await getViewer();
  if (!viewer) return { viewer: null, response: jsonError("No autenticado.", 401) };
  if (viewer.isDemo) {
    return {
      viewer: null,
      response: jsonError("Modo demo: configura DATABASE_URL para acceder a esta API.", 403),
    };
  }
  return { viewer, response: null };
}

/** Para mutaciones: exige sesión real y base de datos configurada. */
export async function requireWritableViewer(): Promise<AuthResult> {
  const viewer = await getViewer();
  if (!viewer) return { viewer: null, response: jsonError("No autenticado.", 401) };
  if (viewer.isDemo) {
    return {
      viewer: null,
      response: jsonError(
        "Modo demo: configura DATABASE_URL para guardar cambios; ahora mismo no se persiste nada.",
        403,
      ),
    };
  }
  return { viewer, response: null };
}
