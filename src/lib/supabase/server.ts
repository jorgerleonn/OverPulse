import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getSupabasePublicConfig, isSupabaseConfigured } from "@/lib/env";

/**
 * Cliente Supabase para Server Components, Route Handlers y Server Actions.
 * Usa las cookies de la sesión (anon key + RLS del usuario autenticado).
 * Lanza si no hay configuración: los llamadores deben comprobar
 * `isSupabaseConfigured()` o usar los helpers de datos que soportan demo mode.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  if (!isSupabaseConfigured()) {
    throw new Error("Supabase no está configurado (modo demo)");
  }

  const cookieStore = await cookies();
  const { url, anonKey } = getSupabasePublicConfig();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Los Server Components no pueden escribir cookies. Es seguro ignorarlo:
          // `proxy.ts` se encarga de refrescar la sesión en cada petición.
        }
      },
    },
  });
}
