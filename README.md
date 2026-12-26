<p align="center">
  <img src="public/brand/overpulse-wordmark.svg" alt="OverPulse — Run Telemetry Lab" width="720" />
</p>

# OverPulse · Running Analytics (autoalojado, FIT-first + Strava opcional)

Webapp de análisis de running estilo laboratorio de telemetría. Importa tus archivos **`.fit` / `.fit.gz` / ZIP oficial de Strava** con procesado local en el navegador y guarda todo en **tu propio servidor PostgreSQL + PostGIS**; los `.fit` originales se archivan en el disco del servidor. **No depende de Supabase ni de Vercel**: la autenticación es local (email + contraseña con scrypt y sesiones en PostgreSQL) y la app se despliega con Docker Compose en tu servidor (por ejemplo el de Madrid) y se publica dentro de tu tailnet con **Tailscale Serve**.

La sincronización con la **API oficial de Strava es opcional**; sin credenciales de Strava la app funciona al 100 % en modo FIT.

---

## 1. Qué incluye

| Área | Implementación |
|------|----------------|
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript strict, Tailwind CSS 4, componentes shadcn/ui (Radix), Lucide, Zod |
| Datos | **PostgreSQL + PostGIS** accedido con `pg` desde Route Handlers/Server Components (sin ORM ni PostgREST). Migraciones SQL propias en `db/migrations/` |
| Auth | Local: email/contraseña con **scrypt** (sal aleatoria, comparación en tiempo constante), sesiones en tabla `sessions` (solo se guarda el SHA-256 del token) y cookie `op_session` httpOnly/SameSite=Lax (Secure automático bajo HTTPS) |
| Archivos FIT | Directorio local del servidor (`FIT_STORAGE_DIR`, volumen Docker `/data/fits`), ruta `{user_id}/{activity_id}/{archivo}.fit`, descarga solo para el propietario |
| Mapas | `maplibre-gl` (Carto Dark por defecto, configurable con `NEXT_PUBLIC_MAP_STYLE_URL`) |
| Gráficas | `echarts` modular con sincronización bidireccional cursor mapa ↔ gráfica |
| Ingesta | Web Worker con `@garmin/fitsdk` (decoder oficial de Garmin) + `fflate` (`.zip`, `.gz`) + `crypto.subtle` SHA-256 |
| Strava | OAuth 2.0 oficial, refresh automático de token, sync incremental `after=<epoch>`, lotes, lectura de `X-RateLimit-*`, backoff ante HTTP 429; tokens en la tabla `strava_connections` accesible solo desde el servidor |
| Despliegue | Dockerfile multi-etapa + `docker-compose.yml` (PostGIS + app) + `tailscale serve` para HTTPS dentro del tailnet |
| Tests | Vitest (`npm test`); cobertura del motor matemático con `npm run test:coverage` |

### Vistas

- **`/` Panel**: KPIs por periodo (`7d`, `4s`, `12s`, `YTD`, `Todo`, rango personalizado), volumen semanal/mensual con desnivel, curva de forma CTL/ATL/TSB, calendario de constancia de 26 semanas y tabla filtrable de actividades.
- **`/import`**: dropzone múltiple (`.fit`, `.fit.gz`, `.zip`), procesado local en Web Worker, barra de progreso, vista previa con contadores **nuevas / duplicadas / con error**, confirmación que sube el binario y el payload al servidor y tarjeta de conexión Strava.
- **`/heatmap`**: mapa a pantalla completa con modos **Trazados** (líneas neón que brillan al superponerse) y **Densidad** (heatmap WebGL), paletas, opacidad/radio/intensidad, filtros de fecha, deporte, distancia y desnivel, «solo zona visible», caché cliente y exportación PNG.
- **`/activities/[id]`**: mapa coloreado por Pendiente % (por defecto), Ritmo, GAP, FC, Cadencia, Elevación o Potencia; perfil ECharts sincronizado; splits; best efforts; zonas; distribución por pendiente; edición de nombre/notas; descarga del `.fit` original; recálculo.
- **`/analytics`**: récords personales (400 m → maratón), progresión de mejores marcas, eficiencia velocidad-FC (EF), resumen mensual/anual y calendario de 52 semanas.
- **`/settings`**: FC máxima/reposo, ritmo umbral, zonas de FC editables (o restablecer por Karvonen), unidad km/mi, velocidad mínima, ventana de suavizado, histéresis de D+, ventana de pendiente; previsualización de zonas y recálculo masivo por lotes.
- **`/login`**: acceso local (entrar / crear cuenta). En modo demo muestra los pasos de configuración.

---

## 2. Modos de funcionamiento

| Modo | Cuándo | Comportamiento |
|------|--------|----------------|
| **Demo** | No hay `DATABASE_URL` utilizable (vacía, ausente o con placeholder `changeme`) | La app arranca sin errores con un historial sintético determinista generado por el motor. La importación FIT/ZIP funciona en el Web Worker y muestra la vista previa, pero **no persiste**. El heatmap usa el dataset demo. |
| **Autoalojado** | `DATABASE_URL` válida apuntando a PostgreSQL/PostGIS migrado | Auth local, persistencia de actividades/streams/ajustes/tokens Strava y `.fit` en disco. |

> En modo demo el badge «MODO DEMO» de la barra lateral y los avisos de cada vista indican que los datos son sintéticos.

---

## 3. Despliegue en el servidor de Madrid con Tailscale

Requisitos en el servidor: Docker + Docker Compose v2, Tailscale instalado y dentro de tu tailnet (`sudo tailscale up`), y el repositorio clonado (por SSH local o por `git clone`).

### 3.1. Preparar variables

```bash
cp .env.example .env
# Edita .env:
#   POSTGRES_PASSWORD=<contraseña larga, solo letras/números>
#   NEXT_PUBLIC_APP_URL=https://<maquina>.<tu-tailnet>.ts.net   (ver paso 3.3)
```

`docker compose` lee `.env`; la URL de conexión a la base de datos se construye automáticamente dentro de la red de Docker (`postgres://overpulse:<password>@db:5432/overpulse`). El puerto de PostgreSQL **no se publica** fuera de Docker.

### 3.2. Arrancar los contenedores

```bash
docker compose up -d --build
docker compose logs -f app
```

- El contenedor `app` ejecuta `node scripts/migrate.mjs` al arrancar (idempotente; aplica `db/migrations/001_schema.sql` y `002_functions.sql` y registra lo aplicado en `public.schema_migrations`).
- La app queda escuchando **solo en `127.0.0.1:3000`** del servidor; PostgreSQL solo responde en la red interna de Compose.
- Volúmenes persistentes: `pgdata` (base de datos) y `fitdata` (`.fit` originales).

### 3.3. Publicar en el tailnet con Tailscale Serve (HTTPS)

```bash
sudo tailscale serve --bg 3000
tailscale serve status
```

Tailscale Serve expone `https://<maquina>.<tu-tailnet>.ts.net` (certificado TLS de Tailscale) y lo proxya a `http://127.0.0.1:3000`. Solo dispositivos de tu tailnet pueden acceder; no se abre ningún puerto a Internet.

1. Copia la URL que imprime `tailscale serve status` en `NEXT_PUBLIC_APP_URL` dentro de `.env`.
2. Reinicia la app para aplicar la variable: `docker compose up -d app`.
3. Entra desde tu portátil/móvil conectado a Tailscale y crea tu cuenta en `/login`.

> Alternativa sin `tailscale serve`: cambia `ports` en `docker-compose.yml` a `"3000:3000"` (o `"<ip-tailscale>:3000:3000"`) y accede por `http://<ip-tailscale>:3000`. Para Strava OAuth se recomienda la opción HTTPS con Serve porque Strava espera un dominio de callback.

### 3.4. Actualizar la app

```bash
git pull
docker compose up -d --build
```

Las migraciones nuevas se aplican solas al arrancar el contenedor.

### 3.5. Copias de seguridad

```bash
# Base de datos
docker compose exec -T db pg_dump -U overpulse overpulse > backup-$(date +%F).sql
# Archivos .fit originales (volumen fitdata)
docker run --rm -v overpulse_fitdata:/data -v "$PWD":/backup alpine \
  tar czf /backup/fits-$(date +%F).tar.gz -C /data .
```

Restaurar: `psql` con el dump sobre la base `overpulse` (contenedor `db`) y descomprimir el tar en el volumen `fitdata`.

### 3.6. Strava OAuth con dominio Tailscale

1. En [strava.com/settings/api](https://www.strava.com/settings/api) crea una app.
2. **Authorization Callback Domain**: `<maquina>.<tu-tailnet>.ts.net` (sin `https://`).
3. En `.env`:

   ```dotenv
   STRAVA_CLIENT_ID=...
   STRAVA_CLIENT_SECRET=...
   NEXT_PUBLIC_APP_URL=https://<maquina>.<tu-tailnet>.ts.net
   # Opcional; por defecto ${NEXT_PUBLIC_APP_URL}/api/strava/callback
   STRAVA_REDIRECT_URI=https://<maquina>.<tu-tailnet>.ts.net/api/strava/callback
   ```

4. `docker compose up -d app` y en `/import` pulsa **Conectar con Strava**.

---

## 4. Desarrollo local sin Docker

Requisitos: Node.js ≥ 22 (recomendado 24), PostgreSQL 15+ con la extensión **PostGIS** instalada (`apt install postgresql postgis` o similar).

```bash
npm install
cp .env.example .env.local
# Edita DATABASE_URL con tu PostgreSQL local y pon un valor real (sin "changeme")
npm run db:migrate      # aplica db/migrations/*.sql en orden (idempotente)
npm run dev             # http://localhost:3000
```

Sin `DATABASE_URL` (o con el placeholder `changeme`) `npm run dev` arranca en modo demo.

`predev`/`prebuild` ejecutan `scripts/copy-maplibre-worker.mjs`, que copia el worker de MapLibre a `public/maplibre/maplibre-gl-worker.mjs` (Turbopack no resuelve el `new URL(...)` interno de MapLibre GL v6). Puedes probar la ingesta en demo con el botón **«Probar con demo-run.fit»** (5 km con GPS, FC, cadencia y potencia).

---

## 5. Variables de entorno

Copia `.env.example` a `.env.local` (local) o `.env` (Docker). **Nunca** pongas secretos con prefijo `NEXT_PUBLIC_`.

| Variable | Ámbito | Obligatoria | Descripción |
|----------|--------|-------------|-------------|
| `DATABASE_URL` | Servidor | No (demo) | Cadena `postgres://usuario:password@host:5432/overpulse`. En Docker Compose se genera desde `POSTGRES_PASSWORD` |
| `POSTGRES_PASSWORD` | Docker Compose | Sí con Compose | Contraseña del contenedor PostGIS. Solo letras/números para no romper la URL |
| `FIT_STORAGE_DIR` | Servidor | No | Carpeta de `.fit` originales. Por defecto `./data/fits`; en Docker `/data/fits` |
| `NEXT_PUBLIC_APP_URL` | Público | Recomendada | URL pública para callbacks (Tailscale Serve, dominio propio o `http://localhost:3000`) |
| `NEXT_PUBLIC_MAP_STYLE_URL` | Público (build) | No | Estilo MapLibre. Por defecto Carto Dark Matter. Se incrusta en el bundle cliente al construir: si lo cambias en Docker, reconstruye con `docker compose up -d --build` |
| `STRAVA_CLIENT_ID` | Servidor | No | Client ID de tu app de Strava |
| `STRAVA_CLIENT_SECRET` | Servidor | No | Client Secret de Strava |
| `STRAVA_REDIRECT_URI` | Servidor | No | Por defecto `${NEXT_PUBLIC_APP_URL}/api/strava/callback` |

---

## 6. Base de datos y modelo de datos

Las migraciones viven en `db/migrations/` y se aplican con `npm run db:migrate` o al arrancar el contenedor:

| Migración | Contenido |
|-----------|-----------|
| `001_schema.sql` | Extensiones `postgis` y `pgcrypto`; tablas `users`, `sessions`, `activities`, `activity_streams`, `user_settings`, `strava_connections`; triggers `updated_at` y `handle_new_user` (crea ajustes por defecto); índices únicos y GIST |
| `002_functions.sql` | `set_activity_geometry(p_user_id, p_activity_id, p_geojson, p_tolerance)` (guarda `geom_full`, simplifica `geom_simplified` ~11 m y calcula `bbox`) y `get_heatmap_geojson(p_user_id, bbox, filtros, limit)` (PostGIS + filtros acotados al usuario) |

### Deduplicación

1. **SHA-256 del `.fit` descomprimido** (`file_hash`): el servidor recalcula el hash del archivo recibido y lo compara con el payload; índice único `(user_id, file_hash)`.
2. **ID de Strava** (`external_id`): único por `(user_id, source, external_id)`. Los `.fit` del ZIP de Strava que casan con `activities.csv` reciben el ID de Strava para no duplicarse al sincronizar por API.
3. **Inicio + distancia redondeada** (`(user_id, started_at, distance_rounded)`): cubre reexportaciones.
4. Dentro del mismo lote se deduplica en el cliente por hash → external ID → firma.

### Aislamiento por usuario

No hay RLS ni PostgREST: la app se conecta a PostgreSQL con un único rol de confianza desde el servidor. **Todas** las consultas y mutaciones (`activities`, `activity_streams`, `user_settings`, `strava_connections`, lectura/escritura de `.fit`) filtran por el `user_id` de la sesión validada en el servidor; el `user_id` nunca se acepta del cliente. Por eso la base de datos debe permanecer en la red privada de Docker/Tailscale y no exponerse a Internet.

---

## 7. Arquitectura del proyecto

```text
db/migrations/                # 001_schema.sql, 002_functions.sql
scripts/
  migrate.mjs                 # runner SQL idempotente (npm run db:migrate)
  copy-maplibre-worker.mjs    # predev / prebuild
  generate-sample-fit.mjs     # npm run sample:fit
  qa-*.mjs                    # QA de navegador (Playwright) en modo demo
Dockerfile, docker-compose.yml, .dockerignore
src/
  proxy.ts                    # Next 16 proxy: redirige a /login si no hay cookie de sesión
  app/
    (app)/                    # Rutas protegidas con AppShell (layout dinámico)
      page.tsx                # Dashboard
      import/page.tsx         # Importación + Strava
      heatmap/page.tsx        # Mapa de calor
      activities/[id]/        # Detalle
      analytics/page.tsx      # Récords y progreso
      settings/page.tsx       # Ajustes
    login/page.tsx            # Acceso / instrucciones modo demo
    api/
      auth/login|register|logout/
      import/existing|save/
      activities/[id]/        # PATCH, recalculate, fit
      settings/               # PUT, recalculate (lotes)
      heatmap/route.ts
      strava/                 # auth, callback, status, sync, disconnect
  components/                 # UI por dominio (activity, charts, dashboard, heatmap, import, settings, auth, layout, ui)
  lib/
    analytics/                # Motor matemático puro + tests
    fit/                      # Worker FIT/ZIP, normalización, dedup, esquema de payload
    strava/                   # API, tokens, normalización, sync, estado
    data/                     # Consultas SQL server-only (activities, settings, heatmap, recalc, import)
    server/                   # auth (scrypt/sesiones), storage (disco), env
    db.ts, env.ts, auth.ts, password.ts, storage-path.ts, api.ts, settings.ts, ...
```

Decisiones de implementación:

- **Ingesta**: el worker (`src/lib/fit/fit.worker.ts`) descomprime, parsea con el SDK de Garmin, normaliza y ejecuta el motor; al confirmar, el navegador envía `multipart/form-data` a `/api/import/save` con el `.fit` y el payload JSON. El servidor valida la forma con Zod, verifica SHA-256 y tamaño, escribe el `.fit` y persiste actividad + streams + geometría en una transacción (rollback y borrado del archivo ante error).
- **Sesiones**: token aleatorio de 32 bytes en cookie `op_session`; en `sessions` solo se guarda su SHA-256 con caducidad de 30 días. `Secure` se activa cuando la petición llega por HTTPS (`x-forwarded-proto` o URL https), por lo que funciona tanto con `tailscale serve` como por HTTP en tailnet/local.
- **MapLibre GL v6**: su worker se sirve desde `/maplibre/maplibre-gl-worker.mjs` (`maplibregl.setWorkerUrl(...)`); el contenedor del mapa va en un wrapper posicionado para evitar que el CSS sin capas de MapLibre pise utilidades de Tailwind.
- **ECharts** se carga dinámicamente solo en cliente. En el detalle, el hover de la gráfica mueve el marcador del mapa y el del mapa dispara `showTip`.
- **Heatmap**: `GET /api/heatmap` llama a `public.get_heatmap_geojson(...)` con el `user_id` de la sesión; el cliente cachea hasta 48 respuestas por clave de consulta y aborta peticiones obsoletas.

---

## 8. API

| Método | Ruta | Descripción |
|--------|------|-------------|
| `POST` | `/api/auth/register` | Crea cuenta (email + contraseña ≥ 8, scrypt), crea sesión y cookie |
| `POST` | `/api/auth/login` | Verifica credenciales (rate limit 10 fallos/15 min por IP+email), crea sesión |
| `POST` | `/api/auth/logout` | Borra la sesión en BD y limpia la cookie |
| `POST` | `/api/import/existing` | Devuelve actividades ligeras del usuario para deduplicar (hash, external ID, ventana de inicio) |
| `POST` | `/api/import/save` | `multipart/form-data` (`fit` + `payload`): valida, guarda el `.fit` y persiste en transacción. `201` guardada, `409` duplicada |
| `GET` | `/api/heatmap?minLat&maxLat&minLon&maxLon&from&to&minDistKm&maxDistKm&minElevM&maxElevM&sport&limit` | FeatureCollection de geometrías simplificadas del usuario |
| `PATCH` | `/api/activities/[id]` | Edita `name` y `metadata.notes`/`description` (Zod, solo propietario) |
| `POST` | `/api/activities/[id]/recalculate` | Recalcula la actividad desde `points_json` con los ajustes guardados |
| `GET` | `/api/activities/[id]/fit` | Descarga el `.fit` original del disco (solo propietario) |
| `PUT` | `/api/settings` | Valida (Zod) y hace upsert en `user_settings`; las zonas de ritmo se derivan en servidor |
| `POST` | `/api/settings/recalculate` | Recalcula un lote de hasta 12 actividades (`offset`, `limit`); el cliente itera hasta `done: true` |
| `GET` | `/api/strava/auth` | Inicia OAuth (redirige a Strava o a `/import?strava=…`) |
| `GET` | `/api/strava/callback` | Callback OAuth (`state` + cookie, intercambio de `code`, guarda tokens) |
| `GET` | `/api/strava/status` | Estado de conexión sin tokens |
| `POST` | `/api/strava/sync` | Lote de sincronización (`mode`, `page`, `offset`, `batchSize`, `after`, `before`, `resync`, `hadFailures`) |
| `POST` | `/api/strava/disconnect` | Elimina tokens y conexión (conserva actividades) |

Todas las rutas `/api/*` responden JSON con `401/403/409/422/429/500/503` según el caso. Las mutaciones requieren sesión válida y base de datos configurada; en modo demo responden `403`.

---

## 9. Strava API oficial (opcional)

No se usa scraping ni cookies de sesión de Strava. Sin API key puedes importar el ZIP oficial de exportación:

1. En Strava web: **Settings → My Account → Download or Delete Your Account → Request your archive**.
2. Suelta el ZIP tal cual en `/import`; la app lee `.fit`/`.fit.gz` (incluidos subdirectorios) y `activities.csv` para recuperar nombre, deporte e ID de Strava.

Con API key propia:

- **OAuth**: `state` aleatorio de 24 bytes ligado a cookie `httpOnly`/`SameSite=Lax` (10 min, path `/api/strava`), scopes `read,activity:read_all`.
- **Tokens**: se guardan en `strava_connections` (solo servidor). Antes de cada sync, si caducan en < 2 min se renuevan con el `refresh_token` y se persiste la posible rotación.
- **Rate limits**: cada llamada lee `X-RateLimit-Limit`/`X-RateLimit-Usage`. El servidor reintenta hasta 2 veces si el `Retry-After` es corto; si persiste devuelve `429` con `retryAfterSeconds`. El cliente espera con backoff exponencial (máx. 3 reintentos; si `Retry-After` > 120 s se detiene y avisa).
- **Lotes idempotentes**: el cliente envía `{ mode, page, offset, batchSize: 4 }`. Cada petición lista una página de 50 y procesa hasta 4; devuelve `hasMoreOnPage`, `hasNextPage`, `nextOffset`, `done` y contadores. Repetir es seguro por `external_id`.
- **Incremental**: `after = floor(last_synced_at/1000) − 86400` (1 día de solapamiento). `last_synced_at` solo se actualiza al completar sin fallos.
- **Rango**: `after`/`before` explícitos en segundos; actualiza actividades `strava_api` existentes.
- **Cada actividad nueva** consume 2 llamadas: detalle y streams (`key_by_type=true`). Los streams se normalizan al esquema canónico y pasan por el motor.
- Las actividades manuales o sin streams se omiten (`skipped`); si una actividad Strava coincide en inicio + distancia con un FIT importado, se enlaza el `external_id` en la fila FIT en vez de duplicarla.

---

## 10. Motor matemático (`src/lib/analytics/`)

Funciones puras y testeadas (sin React ni base de datos):

- **`geo.ts`**: Haversine (R = 6 371 008,8 m), distancia GPS ignorando saltos > 12 m/s, bbox, GeoJSON.
- **`smoothing.ts`**: ordenación de timestamps, distancia con relleno GPS, velocidad suavizada centrada en tiempo, elevación con media móvil centrada y **D+/D− con histéresis**.
- **`grade.ts`**: pendiente en **ventana móvil de distancia** (`gradeWindowM`, 30 m por defecto), clamp ±45 % para GAP, **Minetti** `Cr(i) = 155,4 i⁵ − 30,4 i⁴ − 43,3 i³ + 46,3 i² + 19,5 i + 3,6`, `GAP = ritmo real × Cr(i)/3,6`.
- **`splits.ts`**: splits de 1 km o 1 mi integrando por distancia exacta, paradas contabilizadas en tiempo total, GAP, D+/D−, FC, cadencia, potencia; tramo parcial final si ≥ 10 m.
- **`best-efforts.ts`**: ventana deslizante para 400 m, 1 km, 1 mi, 5 km, 10 km, media y maratón con interpolación de ambos bordes.
- **`zones.ts`**: 5 zonas de FC (Karvonen editable o personalizada), 5 de ritmo real y GAP (129/114/106/100 %), distribución de tiempo por 6 rangos de pendiente.
- **`load.ts`**: **TRIMP** exponencial, **rTSS** = horas · IF² · 100, **aerobic decoupling (Pa:Hr)**, **CTL** (EWMA 42 d), **ATL** (EWMA 7 d), **TSB = CTL − ATL**.
- **`metrics.ts`**: orquestador `computeActivityMetrics(rawPoints, settings)` y `recomputeFromColumns` para recalcular desde `points_json`.

Los streams se guardan como arrays columnares compactos (`t, lat, lon, dist, alt, alt_smooth, vel, grade, gap_pace, hr, cad, pwr`) en JSONB.

---

## 11. Pruebas y QA

```bash
npm run dev             # predev sincroniza worker MapLibre + next dev
npm run build           # prebuild sincroniza worker + next build
npm start               # servidor de producción
npm run typecheck       # tsc --noEmit
npm run lint            # eslint .
npm test                # vitest run (122 tests)
npm run test:coverage   # cobertura del motor (v8)
npm run db:migrate      # aplica db/migrations/*.sql (requiere DATABASE_URL)
npm run brand:icons     # regenera favicons e iconos desde public/brand/overpulse-mark.svg
npm run sample:fit      # regenera public/samples/demo-run.fit
```

Cubierto por Vitest: motor matemático completo (geo, suavizado, histéresis, pendiente, Minetti/GAP, splits, best efforts, zonas, TRIMP, rTSS, decoupling, CTL/ATL/TSB, orquestador, recálculo desde columnas), parser FIT/CSV/ZIP/GZ, deduplicación, dataset demo, esquema Zod del payload de guardado, normalización/rate limits/backoff de Strava, hash scrypt de contraseñas y guardas de rutas de almacenamiento.

Los scripts `scripts/qa-*.mjs` son QA de navegador con Playwright contra `http://localhost:3000` (requieren Chromium de Playwright y el servidor de desarrollo arrancado; usan rutas locales de Windows). No se ejecutan en la suite automática.

> La suite no necesita PostgreSQL ni red. La integración real con PostgreSQL/PostGIS y Strava no se ejecuta en tests unitarios: requiere el entorno Docker/`DATABASE_URL` y credenciales reales.

---

## 12. Seguridad

- **Contraseñas**: scrypt (N=16384, r=8, p=1, clave de 64 bytes, sal aleatoria de 16 bytes), normalización NFKC, comparación con `timingSafeEqual`.
- **Sesiones**: token aleatorio de 256 bits en cookie `httpOnly`, `SameSite=Lax`, `Secure` bajo HTTPS, `path=/`; en BD solo SHA-256; caducidad 30 días; limpieza de caducadas.
- **CSRF**: las cookies `SameSite=Lax` no se envían en POST/PUT/PATCH cross-site; no hay endpoints mutantes por GET.
- **Rate limit** de login: 10 fallos/15 min por IP+email (memoria del proceso; suficiente con un único contenedor).
- **Validación**: Zod en auth, payload de importación, edición de actividades, ajustes, lotes de recálculo, sincronización Strava y parámetros del heatmap.
- **SQL**: todas las consultas usan parámetros (`$1`, `$2`, …) con `pg`; nunca se concatena entrada del usuario. Los nombres de columna dinámicos del recálculo salen de una lista fija validada.
- **Archivos**: nombre saneado, ruta relativa validada contra path traversal (`resolveUnderBase`), escritura con `flag: "wx"`, límite 50 MB, verificación SHA-256 y tamaño; descarga solo con sesión del propietario; cabecera `X-Content-Type-Options: nosniff`.
- **Secretos**: `server-only` en `db.ts`, `server/*`, `data/*`, `strava/tokens.ts`; `STRAVA_CLIENT_SECRET`, `DATABASE_URL` y tokens nunca llegan al cliente. `NEXT_PUBLIC_*` solo contiene URL de estilo y URL pública.
- **Cabeceras** (`next.config.ts`): `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`. No se fija CSP estricta porque MapLibre/ECharts/Next requieren estilos y workers dinámicos; si añades una, permite `worker-src 'self' blob:` y `connect-src` para tu proveedor de tiles.
- **Exposición**: en Compose solo se publica `127.0.0.1:3000`; PostgreSQL no publica puertos. El acceso remoto es por Tailscale (Serve o IP del tailnet). No expongas el puerto 3000 a Internet sin un proxy inverso con TLS y controles adicionales.

---

## 13. Créditos y licencias

- Datos de mapa base: © OpenStreetMap contributors, © CARTO (estilo Dark Matter). Respeta sus términos de uso y atribución.
- FIT SDK: © Garmin (`@garmin/fitsdk`). Strava y su API son marcas de Strava, Inc.
- El resto del código es de este proyecto.
