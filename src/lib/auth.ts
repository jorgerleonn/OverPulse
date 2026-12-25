import "server-only";
import { redirect } from "next/navigation";
import { SESSION_COOKIE } from "@/lib/auth-cookie";
import { isDatabaseConfigured } from "@/lib/env";
import {
  DEMO_USER_EMAIL,
  DEMO_USER_ID,
  DEMO_USER_NAME,
} from "@/lib/constants";
import { getCurrentSessionUser } from "@/lib/server/auth";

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

/** Nombre de cookie reexportado para chequeos ligeros. */
export { SESSION_COOKIE };

/**
 * Devuelve el usuario autenticado (sesión local en PostgreSQL). En modo demo
 * (sin `DATABASE_URL`) devuelve un viewer sintético para que toda la UI sea
 * navegable. Si la base de datos está configurada y no hay sesión válida,
 * devuelve `null`.
 */
export async function getViewer(): Promise<Viewer | null> {
  if (!isDatabaseConfigured()) return getDemoViewer();

  try {
    const user = await getCurrentSessionUser();
    if (!user) return null;

    return {
      userId: user.id,
      email: user.email,
      displayName: user.display_name,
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
