import "server-only";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/env";
import {
  DEMO_USER_EMAIL,
  DEMO_USER_ID,
  DEMO_USER_NAME,
} from "@/lib/constants";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export { DEMO_USER_ID };

export interface Viewer {
  userId: string;
  email: string | null;
  displayName: string | null;
  isDemo: boolean;
}

export function getDemoViewer(): Viewer {
  return {
    userId: DEMO_USER_ID,
    email: DEMO_USER_EMAIL,
    displayName: DEMO_USER_NAME,
    isDemo: true,
  };
}

/**
 * Devuelve el usuario autenticado de Supabase. En modo demo (sin variables
 * públicas de Supabase) devuelve un viewer sintético para que toda la UI sea
 * navegable. Si Supabase está configurado y no hay sesión, devuelve `null`.
 */
export async function getViewer(): Promise<Viewer | null> {
  if (!isSupabaseConfigured()) return getDemoViewer();

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) return null;

    const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
    const fullName =
      typeof metadata.full_name === "string"
        ? metadata.full_name
        : typeof metadata.name === "string"
          ? metadata.name
          : null;

    return {
      userId: user.id,
      email: user.email ?? null,
      displayName: fullName,
      isDemo: false,
    };
  } catch {
    return null;
  }
}

/** Igual que `getViewer`, pero redirige a /login si no hay sesión. */
export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  return viewer;
}
