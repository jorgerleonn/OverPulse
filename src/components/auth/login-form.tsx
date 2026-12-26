"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const ENV_SNIPPET = `DATABASE_URL=postgres://overpulse:<password>@127.0.0.1:5432/overpulse
FIT_STORAGE_DIR=./data/fits
NEXT_PUBLIC_APP_URL=http://localhost:3000`;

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

    if (!configured) {
      setMessage({ kind: "error", text: "La base de datos no está configurada en este entorno." });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setMessage({ kind: "error", text: "Introduce un email válido." });
      return;
    }
    if (mode === "signup" && password.length < 8) {
      setMessage({ kind: "error", text: "La contraseña debe tener al menos 8 caracteres." });
      return;
    }
    if (mode === "signin" && password.length < 1) {
      setMessage({ kind: "error", text: "Introduce tu contraseña." });
      return;
    }

    setPending(true);
    try {
      const endpoint = mode === "signin" ? "/api/auth/login" : "/api/auth/register";
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: cleanEmail, password }),
        });
      } catch {
        throw new Error("No se pudo contactar con el servidor. Revisa tu conexión.");
      }
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || `No se pudo completar el acceso (HTTP ${response.status}).`);
      }

      toast.success(mode === "signin" ? "Bienvenido de nuevo" : "Cuenta creada");
      router.replace(next);
      router.refresh();
    } catch (error) {
      const raw = error instanceof Error ? error.message : "Error de autenticación";
      setMessage({ kind: "error", text: raw });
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
              No hay base de datos configurada, así que la app funciona con datos sintéticos y no
              permite iniciar sesión ni guardar cambios. Para activar la persistencia real levanta
              PostgreSQL/PostGIS con Docker y añade esta variable a{" "}
              <code className="font-mono text-warning">.env.local</code>:
            </AlertDescription>
          </div>
        </Alert>

        <pre className="overflow-x-auto rounded-xl border border-border bg-card p-4 font-mono text-[11px] leading-relaxed text-foreground/80">
          <code>{ENV_SNIPPET}</code>
        </pre>

        <ol className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
          <li className="flex gap-2.5">
            <span className="shrink-0 font-mono text-primary">01</span>
            <span className="min-w-0">
              Aplica las migraciones con{" "}
              <code className="font-mono text-foreground/80">npm run db:migrate</code> (PostGIS,
              usuarios, sesiones y funciones de heatmap).
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="shrink-0 font-mono text-primary">02</span>
            <span className="min-w-0">
              Define <code className="font-mono text-foreground/80">DATABASE_URL</code> en{" "}
              <code className="font-mono text-foreground/80">.env.local</code> o levanta todo con{" "}
              <code className="font-mono text-foreground/80">docker compose up -d --build</code>.
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="shrink-0 font-mono text-primary">03</span>
            <span className="min-w-0">
              Reinicia el servidor y vuelve a esta pantalla para entrar o crear tu cuenta.
            </span>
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
                placeholder={mode === "signin" ? "Tu contraseña" : "Mínimo 8 caracteres"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="h-11 pr-10 pl-9"
                minLength={mode === "signin" ? 1 : 8}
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
          Cada cuenta queda aislada: todas las consultas filtran por tu identificador de usuario y
          la sesión viaja en una cookie httpOnly. Los archivos originales se guardan en el disco del
          servidor.
        </p>
      </TabsContent>
    </Tabs>
  );
}
