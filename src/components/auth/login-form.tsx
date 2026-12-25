"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { toast } from "sonner";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const ENV_SNIPPET = `NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>`;

export function LoginForm({
  next,
  configured,
  initialError,
}: {
  next: string;
  configured: boolean;
  initialError?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = React.useState<"signin" | "signup">("signin");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [message, setMessage] = React.useState<{ kind: "ok" | "error"; text: string } | null>(
    initialError ? { kind: "error", text: initialError } : null,
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setMessage({ kind: "error", text: "Supabase no está configurado en este entorno." });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setMessage({ kind: "error", text: "Introduce un email válido." });
      return;
    }
    if (password.length < 6) {
      setMessage({ kind: "error", text: "La contraseña debe tener al menos 6 caracteres." });
      return;
    }

    setPending(true);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
        toast.success("Bienvenido de nuevo");
        router.replace(next);
        router.refresh();
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo:
              typeof window !== "undefined" ? `${window.location.origin}/auth/callback` : undefined,
          },
        });
        if (error) throw error;

        if (data.session) {
          toast.success("Cuenta creada");
          router.replace(next);
          router.refresh();
        } else {
          setMessage({
            kind: "ok",
            text: "Cuenta creada. Revisa tu correo para confirmar el registro y después inicia sesión.",
          });
          setMode("signin");
        }
      }
    } catch (error) {
      const raw = error instanceof Error ? error.message : "Error de autenticación";
      const translated = /invalid login credentials/i.test(raw)
        ? "Credenciales incorrectas. Revisa tu email y contraseña."
        : /email not confirmed/i.test(raw)
          ? "Debes confirmar tu email antes de iniciar sesión."
          : /already registered|already been registered/i.test(raw)
            ? "Ya existe una cuenta con ese email."
            : raw;
      setMessage({ kind: "error", text: translated });
    } finally {
      setPending(false);
    }
  }

  if (!configured) {
    return (
      <div className="flex flex-col gap-5">
        <Alert variant="warning">
          <AlertTriangle />
          <div>
            <AlertTitle>Modo demo activo</AlertTitle>
            <AlertDescription>
              No hay credenciales de Supabase, así que la app funciona con datos sintéticos y no
              permite iniciar sesión ni guardar cambios. Para activar la persistencia real crea un
              proyecto en Supabase y añade estas variables a{" "}
              <code className="font-mono text-amber-100">.env.local</code>:
            </AlertDescription>
          </div>
        </Alert>

        <pre className="overflow-x-auto rounded-xl border border-border bg-[#06090d] p-4 font-mono text-[11px] leading-relaxed text-slate-300">
          <code>{ENV_SNIPPET}</code>
        </pre>

        <ol className="space-y-2 text-xs leading-relaxed text-muted-foreground">
          <li className="flex gap-2">
            <span className="font-mono text-primary">01</span> Aplica las migraciones de{" "}
            <code className="font-mono text-slate-300">supabase/migrations/</code> (incluye PostGIS,
            RLS, bucket privado y RPC de heatmap).
          </li>
          <li className="flex gap-2">
            <span className="font-mono text-primary">02</span> Activa Email/Password en Supabase Auth
            y añade tu URL de Vercel/localhost en Redirect URLs.
          </li>
          <li className="flex gap-2">
            <span className="font-mono text-primary">03</span> Reinicia el servidor y vuelve a esta
            pantalla para entrar o crear tu cuenta.
          </li>
        </ol>

        <Button asChild size="lg" className="w-full">
          <Link href="/">
            Explorar con datos demo <ArrowRight className="size-4" />
          </Link>
        </Button>
        <p className="text-center text-[11px] text-muted-foreground">
          La importación de .fit y el heatmap están operativos en modo demo con datos sintéticos.
        </p>
      </div>
    );
  }

  return (
    <Tabs value={mode} onValueChange={(value) => setMode(value as "signin" | "signup")}>
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="signin">Entrar</TabsTrigger>
        <TabsTrigger value="signup">Crear cuenta</TabsTrigger>
      </TabsList>

      <TabsContent value={mode} className="mt-4">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="tu@email.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-11 pl-9"
                required
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">Contraseña</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                placeholder="Mínimo 6 caracteres"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="h-11 pr-10 pl-9"
                minLength={6}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          {message && (
            <Alert variant={message.kind === "ok" ? "success" : "destructive"}>
              {message.kind === "ok" ? <CheckCircle2 /> : <AlertTriangle />}
              <AlertDescription className="opacity-100">{message.text}</AlertDescription>
            </Alert>
          )}

          <Button type="submit" size="lg" className="mt-1 w-full" disabled={pending}>
            {pending ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Procesando…
              </>
            ) : mode === "signin" ? (
              <>
                Entrar a OverPulse <ArrowRight className="size-4" />
              </>
            ) : (
              <>
                Crear mi cuenta <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </form>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-muted-foreground">
          Tus actividades quedan aisladas por usuario mediante Row Level Security. El bucket de
          archivos originales es privado.
        </p>
      </TabsContent>
    </Tabs>
  );
}
