# OverPulse · Running Analytics (FIT-first + Strava Sync)

Webapp de análisis de running estilo laboratorio de telemetría: importa tus archivos **`.fit` / `.fit.gz` / ZIP oficial de Strava** sin pasar los binarios por el servidor, calcula métricas propias (GAP Minetti, desnivel con histéresis, splits y best efforts interpolados, zonas, TRIMP/rTSS, CTL/ATL/TSB) y las explora sobre mapas MapLibre GL. La sincronización con **Strava API oficial es opcional**; sin API key la aplicación funciona al 100 % en modo FIT.

---

## 1. Qué incluye

| Área | Implementación |
|------|----------------|
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript strict, Tailwind CSS 4, componentes shadcn/ui (Radix), Lucide, Zod |
| Backend | Supabase Auth + Postgres con **PostGIS**, RLS estricta por `user_id`, Storage privado `raw-fits`, RPC PostGIS |
| Mapas | `maplibre-gl` (Carto Dark por defecto, configurable con `NEXT_PUBLIC_MAP_STYLE_URL`) |
| Gráficas | `echarts` modular con sincronización bidireccional cursor mapa ↔ gráfica |
| Ingesta | Web Worker con `@garmin/fitsdk` (decoder oficial de Garmin) + `fflate` (`.zip`, `.gz`) + `crypto.subtle` SHA-256 |
| Strava | OAuth 2.0 oficial, refresh automático de token, sync incremental `after=<epoch>`, lotes, lectura de `X-RateLimit-*`, backoff ante HTTP 429 |
| Tests | Vitest (motor matemático, parser FIT/CSV/ZIP, deduplicación, guardado, normalización Strava y rate limits) |
| Despliegue | Vercel (Route Handlers en Node.js; los binarios FIT nunca tocan funciones serverless) |

### Vistas

- **`/` Panel**: KPIs por periodo (`7d`, `4s`, `12s`, `YTD`, `Todo`, rango personalizado), volumen semanal/mensual con desnivel, curva de forma CTL/ATL/TSB, calendario de constancia de 26 semanas y tabla filtrable de actividades.
- **`/import`**: dropzone múltiple (`.fit`, `.fit.gz`, `.zip`), procesado local en Web Worker, barra de progreso, vista previa con contadores **nuevas / duplicadas / con error**, confirmación con subida a Storage y módulo de conexión Strava.
- **`/heatmap`**: mapa a pantalla completa con modos **Trazados** (líneas neón de baja opacidad que brillan al superponerse) y **Densidad** (heatmap WebGL), tres paletas, opacidad/radio/intensidad, filtros de fecha, deporte, distancia y desnivel, “solo zona visible”, caché cliente y exportación **PNG** del canvas.
- **`/activities/[id]`**: mapa coloreado por **Pendiente %** (por defecto, 6 rangos con paleta divergente y leyenda), Ritmo, GAP, FC, Cadencia, Elevación o Potencia; perfil ECharts sincronizado (elevación, ritmo/GAP, FC, cadencia); tabla de splits con mini-barras; best efforts; zonas FC/ritmo/GAP; distribución por pendiente; edición de nombre/notas; descarga del `.fit` original; recálculo con los ajustes actuales.
- **`/analytics`**: récords personales de best efforts (400 m → maratón), progresión de mejores marcas, evolución de eficiencia velocidad-FC (EF), resumen mensual/anual y calendario de 52 semanas.
- **`/settings`**: FC máxima/reposo, ritmo umbral, zonas de FC editables (o restablecer por Karvonen), unidad km/mi, velocidad mínima de movimiento, ventana de suavizado, histéresis de D+, ventana de pendiente; previsualización de zonas y recálculo masivo por lotes.
- **`/login`**: acceso con Supabase Auth (email/contraseña). En modo demo muestra los pasos de configuración.

---

## 2. Modos de funcionamiento

| Modo | Cuándo | Comportamiento |
|------|--------|----------------|
| **Demo** | No hay `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | La app arranca sin errores con un historial sintético determinista (≈170 actividades de running/trail del año anterior y el actual, con carreras, series, tempo, tiradas largas y un maratón) generado por el propio motor. La importación FIT/ZIP funciona de verdad en el Web Worker y muestra la vista previa, pero **no persiste**. Los cambios de nombre/notas/ajustes son locales a la sesión. El heatmap usa el dataset demo. |
| **Supabase** | Variables públicas de Supabase presentes | Auth real, persistencia, Storage, RLS, RPC y recálculo. La sincronización Strava se habilita si además hay `SUPABASE_SERVICE_ROLE_KEY` y credenciales de Strava. |

> En modo demo el badge “MODO DEMO” de la barra lateral y los avisos de cada vista indican claramente que los datos son sintéticos.

---

## 3. Inicio rápido

Requisitos: **Node.js ≥ 20.9** (recomendado 22/24) y npm.

```bash
npm install
cp .env.example .env.local   # rellena Supabase (opcional) y Strava (opcional)
npm run dev                  # http://localhost:3000
```

`predev` / `prebuild` ejecutan `scripts/copy-maplibre-worker.mjs`, que copia el worker de MapLibre a `public/maplibre/maplibre-gl-worker.mjs` (necesario porque Turbopack no puede resolver el `new URL("./maplibre-gl-worker.mjs", import.meta.url)` interno de MapLibre GL v6).

Sin ninguna variable de entorno la app arranca en **modo demo** y puedes probar todo el flujo con el botón **«Probar con demo-run.fit»** (archivo de ejemplo de 5 km con GPS, FC, cadencia y potencia).

---

## 4. Variables de entorno

Copia `.env.example` a `.env.local`. **Nunca** prefijes con `NEXT_PUBLIC_` secretos.

| Variable | Ámbito | Obligatoria | Descripción |
|----------|--------|-------------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Público | No (demo) | URL del proyecto Supabase (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Público | No (demo) | Anon key; los accesos quedan limitados por RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **Solo servidor** | Sí para Strava y recálculo de tokens | Salta RLS. Se usa únicamente en Route Handlers para `strava_connections` y limpieza. **Nunca** debe llegar al cliente. |
| `STRAVA_CLIENT_ID` | Solo servidor | No | Client ID de tu app de Strava |
| `STRAVA_CLIENT_SECRET` | Solo servidor | No | Client Secret de Strava |
| `STRAVA_REDIRECT_URI` | Solo servidor | No | Opcional. Por defecto `${NEXT_PUBLIC_APP_URL}/api/strava/callback` |
| `NEXT_PUBLIC_APP_URL` | Público | Recomendada | URL base para el callback OAuth y metadatos (`http://localhost:3000` en local) |
| `NEXT_PUBLIC_MAP_STYLE_URL` | Público | No | URL de un `style.json` de MapLibre. Por defecto Carto Dark (`https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json`) |

Seguridad de secretos:

- `STRAVA_CLIENT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` y los tokens OAuth solo se leen en módulos `server-only` / Route Handlers.
- La tabla `strava_connections` tiene RLS activo **sin políticas** y privilegios revocados para `anon` y `authenticated`; solo `service_role` puede leerla.
- Las respuestas de la API de estado (`/api/strava/status`) y los props de las vistas nunca incluyen tokens.
- El cliente de navegador solo usa la anon key pública.

---

## 5. Configurar Supabase (PostGIS + RLS + Storage)

1. Crea un proyecto en [Supabase](https://supabase.com).
2. Aplica las migraciones de `supabase/migrations/` **en orden** (con `supabase db push` tras enlazar el proyecto, o pegando cada archivo en el SQL Editor):

   | Migración | Contenido |
   |-----------|-----------|
   | `20261224000100_schema.sql` | Extensiones `postgis` y `pgcrypto`, tablas `activities`, `activity_streams`, `user_settings`, `strava_connections`, triggers `updated_at`, `handle_new_user`, índices únicos/GIST/B-tree |
   | `20261224000200_rls.sql` | RLS en todas las tablas, políticas “solo propietario” y revocación total sobre `strava_connections` |
   | `20261224000300_rpc.sql` | RPC `set_activity_geometry` (guarda `geom_full`, `geom_simplified` con `ST_SimplifyPreserveTopology` a ~0.0001º ≈ 11 m y `bbox`) y `get_heatmap_geojson` (FeatureCollection filtrada por bbox + filtros + `ST_Intersects`) |
   | `20261224000400_storage.sql` | Bucket privado `raw-fits` (límite 50 MB/objeto) y políticas de Storage por carpeta `{user_id}/...` |

3. **Auth → Providers → Email**: activa Email/Password. En **URL Configuration**:
   - Site URL: `http://localhost:3000` (o tu dominio).
   - Redirect URLs: `http://localhost:3000/auth/callback` y `https://<tu-dominio>/auth/callback`.
   - Si desactivas “Confirm email”, el registro inicia sesión al momento; si lo dejas activo, el enlace del correo pasa por `/auth/callback` (intercambio PKCE) y luego inicia sesión.
4. Rellena `.env.local` con URL, anon key y service role key, reinicia `npm run dev` y entra en `/login` para crear tu cuenta.

### Modelo de datos

- **`activities`**: actividad canónica (fuente `fit` o `strava_api`), resumen de métricas, `bbox`, `storage_path`, `metadata`, `geom_full`, `geom_simplified`.
  - Índice único `(user_id, file_hash)` para FIT (parcial, `file_hash IS NOT NULL`).
  - Índice único `(user_id, source, external_id)` para IDs externos.
  - Índice único `(user_id, started_at, distance_rounded)` (`distance_rounded` es columna generada `round(distance_m)`).
  - Índices B-tree `(user_id, started_at DESC)` y GIST sobre `geom_simplified`/`geom_full`.
- **`activity_streams`**: `points_json` con **arrays columnares compactos** (`t, lat, lon, dist, alt, alt_smooth, vel, grade, gap_pace, hr, cad, pwr`), `splits_km`, `best_efforts`, `zones`, `grade_distribution`.
- **`user_settings`**: preferencias por usuario; se crean por trigger al registrarse.
- **`strava_connections`**: tokens OAuth (privada, solo service role).
- **Storage `raw-fits`**: `.fit` originales en `{user_id}/{activity_id}/{filename}`, privados y con RLS por carpeta.

### Deduplicación

1. **SHA-256 del `.fit` descomprimido** (`file_hash`): el mismo archivo subido como `.fit`, `.fit.gz` o dentro de un ZIP se detecta.
2. **ID de Strava** (`external_id`): único por usuario/fuente. Los `.fit` dentro del ZIP de Strava que casan con `activities.csv` reciben el ID de Strava, de modo que una sincronización posterior por API los reconoce y no los duplica.
3. **Firma inicio + distancia redondeada** (`started_at` + `distance_rounded`): cubre reexportaciones o actividades Strava con distinto hash.
4. Dentro del mismo lote se deduplica por hash → external ID → firma (los duplicados se muestran como “Repetida en este lote”).

---

## 6. Strava API oficial (opcional)

No se usa scraping ni cookies de sesión de Strava. Solo hay dos caminos:

### 6.1 Sin API key: exportación oficial `.zip`

1. En Strava web: **Settings → My Account → Download or Delete Your Account → Request your archive**.
2. Recibirás un ZIP por correo. Puedes soltarlo **tal cual** en `/import`.
3. La app lee del ZIP los `.fit` / `.fit.gz` (incluidos subdirectorios `activities/`) y, si existe, `activities.csv` para recuperar **nombre**, **tipo de deporte**, **ID de Strava** y conciliar con futuras syncs.

### 6.2 Con API key propia (gratuita)

1. Crea una app en [strava.com/settings/api](https://www.strava.com/settings/api).
   - **Authorization Callback Domain**: `localhost` en local o tu dominio sin `https://`.
   - **Website**: tu URL de la app.
2. Añade a `.env.local` (y a Vercel):
   ```dotenv
   STRAVA_CLIENT_ID=...
   STRAVA_CLIENT_SECRET=...
   NEXT_PUBLIC_APP_URL=http://localhost:3000
   # Opcional; por defecto ${NEXT_PUBLIC_APP_URL}/api/strava/callback
   STRAVA_REDIRECT_URI=http://localhost:3000/api/strava/callback
   SUPABASE_SERVICE_ROLE_KEY=...
   ```
3. En `/import`, tarjeta **Strava → Conectar con Strava** (redirige a `/api/strava/auth`).
4. Strava devuelve a `/api/strava/callback`; se valida `state` contra una cookie `httpOnly` (`SameSite=Lax`), se canjea el `code` por tokens y se guardan en `strava_connections`. La UI vuelve a `/import?strava=connected`.
5. Pulsa **Sincronizar ahora**.

#### Flujo OAuth y tokens

| Endpoint | Función |
|----------|---------|
| `GET /api/strava/auth` | Genera `state` aleatorio, cookie `strava_oauth_state` (10 min, httpOnly, path `/api/strava`) y redirige a Strava con `scope=read,activity:read_all` |
| `GET /api/strava/callback` | Valida `state`, canjea `code`, guarda/actualiza tokens con service role y redirige a `/import?strava=...` con códigos (`connected`, `denied`, `state_error`, `token_error`, …) |
| `GET /api/strava/status` | Estado de conexión sin tokens (atleta, última sync, caducidad, scope, nº actividades Strava) |
| `POST /api/strava/sync` | Sincronización por lotes (ver abajo) |
| `POST /api/strava/disconnect` | Borra los tokens; las actividades ya sincronizadas se conservan |

- **Refresh automático**: antes de cada sync, si `expires_at` está a menos de 2 minutos (o caducado), se renueva con el `refresh_token`; si Strava rota el `refresh_token`, se persiste el nuevo. Todo ocurre en servidor.
- **Rate limits**: cada llamada lee `X-RateLimit-Limit` / `X-RateLimit-Usage`. El servidor reintenta hasta 2 veces con backoff exponencial si el `Retry-After` es corto; si el límite persiste devuelve `429` con `retryAfterSeconds`. El cliente espera con backoff exponencial (hasta 3 reintentos; si el `Retry-After` supera 120 s se detiene y avisa del tiempo de espera) y muestra el último uso leído.
- **Lotes idempotentes**: el cliente envía `{ mode, page, offset, batchSize: 4 }`. Cada `POST /api/strava/sync` lista una página de 50 actividades y procesa como máximo 4; devuelve `hasMoreOnPage`, `hasNextPage`, `nextOffset`, `done` y contadores. El cliente itera páginas/offsets. Si se corta a mitad, repetir es seguro: lo ya guardado se omite por `external_id`.
- **Incremental**: con `last_synced_at` usa `after = floor(last_synced_at/1000) − 86400` (1 día de solapamiento para captar ediciones tardías). La primera sincronización va sin `after`. `last_synced_at` solo se actualiza al completar sin fallos.
- **Re-sincronizar rango**: usa `after` y `before` explícitos (epoch en segundos) y actualiza las actividades `strava_api` existentes (detalle + streams + geometría + métricas).
- **Cada actividad nueva** consume 2 llamadas: `GET /athletes/activities/{id}` y `GET /activities/{id}/streams?key_by_type=true`. Los streams se normalizan al mismo esquema canónico que el FIT y pasan por el motor de métricas.
- **Límites prácticos**: Strava suele permitir del orden de 100 llamadas cada 15 min y 1.000 al día por app (los valores reales llegan en las cabeceras). Una carga inicial grande puede requerir reintentar más tarde; la UI lo explica.
- **Actividades sin streams o manuales**: se omiten (`skipped`) y no bloquean el lote. Se pueden importar después como `.fit`.
- **Duplicados con FIT**: si una actividad de Strava coincide en inicio + distancia redondeada con una actividad FIT, se enlaza el `external_id` en la fila FIT en lugar de duplicarla.

---

## 7. Motor matemático (`src/lib/analytics/`)

Funciones puras y testeadas (sin React ni Supabase):

| Módulo | Contenido |
|--------|-----------|
| `geo.ts` | Haversine (R = 6 371 008,8 m), distancia GPS acumulada ignorando saltos > 12 m/s, bbox, GeoJSON LineString |
| `smoothing.ts` | Ordenación/relativización de timestamps, distancia de dispositivo con relleno GPS, velocidad suavizada (media móvil centrada en tiempo), pesos trapezoidales, media móvil centrada de elevación, **D+/D− con histéresis** |
| `grade.ts` | Pendiente sobre **ventana móvil de distancia** (`grade_window_m`, por defecto 30 m) interpolando la elevación a `dist − ventana`; clamp ±45 % para GAP y ±30 % para visualización; **Minetti** `Cr(i) = 155,4 i⁵ − 30,4 i⁴ − 43,3 i³ + 46,3 i² + 19,5 i + 3,6`, GAP = ritmo real × `Cr(i)/3,6` |
| `splits.ts` | Splits de 1 km o 1 mi integrando por distancia exacta: tiempo total/movimiento (con paradas contabilizadas en elapsed), GAP, D+/D−, FC media/máx, cadencia, potencia; último tramo parcial si ≥ 10 m |
| `best-efforts.ts` | Ventana deslizante para 400 m, 1 km, 1 mi, 5 km, 10 km, media y maratón, interpolando **ambos bordes** de la ventana (mínimo exacto de la curva pieza-lineal) |
| `zones.ts` | 5 zonas de FC (Karvonen editable o personalizada), 5 zonas de ritmo real y GAP derivadas del umbral (129/114/106/100 %), distribución de tiempo por 6 rangos de pendiente con la paleta divergente |
| `load.ts` | **TRIMP** exponencial `min · HRr · 0,64 · e^(1,92·HRr)`; **rTSS** = horas · IF² · 100 con IF = velocidad GAP / velocidad umbral; **aerobic decoupling (Pa:Hr)** en la parte estable; **CTL** (EWMA 42 d), **ATL** (EWMA 7 d), **TSB = CTL − ATL** |
| `metrics.ts` | Orquestador `computeActivityMetrics(rawPoints, settings)` → streams compactos, resumen, splits, best efforts, zonas y distribución; `recomputeFromColumns` para recalcular desde `points_json` |

Decisiones relevantes:

- La pendiente nunca se calcula punto a punto a 1 Hz: siempre sobre la ventana de distancia configurada.
- Los streams se guardan como arrays columnares (no array de objetos) para reducir almacenamiento y egress.
- Las paradas (velocidad < `min_moving_speed_ms`) no cuentan como tiempo en movimiento ni alimentan ritmo/GAP, pero sí suman en el tiempo total del split donde ocurren.
- `units = mi` afecta a los splits (1 milla) y a la presentación; el ritmo umbral se guarda siempre en s/km.

---

## 8. Arquitectura del proyecto

```text
src/
  app/
    (app)/                    # Rutas protegidas con AppShell (layout dinámico)
      page.tsx                # Dashboard
      import/page.tsx         # Importación + Strava
      heatmap/page.tsx        # Mapa de calor
      activities/[id]/        # Detalle + not-found
      analytics/page.tsx      # Récords y progreso
      settings/page.tsx       # Ajustes
    login/page.tsx            # Acceso / instrucciones modo demo
    auth/callback/route.ts    # Callback PKCE de Supabase Auth
    api/
      activities/[id]/        # PATCH, recalculate, fit
      settings/               # PUT, recalculate (lotes)
      heatmap/route.ts        # RPC PostGIS / demo
      strava/                 # auth, callback, status, sync, disconnect
    layout.tsx, globals.css
  components/
    ui/                       # Botones, cards, inputs, dialog, tabs, select, slider, etc.
    layout/                   # AppShell, PageHeader
    charts/                   # Wrapper ECharts, calendario de constancia
    dashboard/                # Dashboard y gráficas de volumen/forma
    activity/                 # Mapa, perfil sincronizado, splits, paneles, edición
    heatmap/                  # Mapa de calor y panel de filtros
    analytics/                # Progresión de best efforts y EF
    settings/                 # Formulario de ajustes
    import/                   # Workbench de importación y tarjeta Strava
  lib/
    analytics/                # Motor matemático + tests
    fit/                      # Parser FIT, expansión ZIP/GZ, CSV Strava, Worker, dedup, guardado
    strava/                   # API fetch/rate limit, tokens, normalize, sync, status
    data/                     # Consultas server-only (activities, settings, heatmap, recalculate)
    demo/data.ts              # Dataset demo determinista
    supabase/                 # Clientes browser/server/admin
    server/env.ts             # Secretos solo servidor
    dashboard.ts, map-metrics.ts, heatmap.ts, format.ts, settings.ts, env.ts, api.ts, auth.ts
  proxy.ts                    # Next.js 16 proxy (equivalente middleware): refresco de sesión y protección de páginas
supabase/migrations/          # 4 migraciones SQL
public/
  samples/demo-run.fit        # FIT de ejemplo (5 km)
  maplibre/maplibre-gl-worker.mjs  # Worker de MapLibre (sincronizado por script)
scripts/
  copy-maplibre-worker.mjs    # predev / prebuild
  generate-sample-fit.mjs     # npm run sample:fit
```

Detalles de implementación:

- **Web Worker de ingesta** (`src/lib/fit/fit.worker.ts`): descomprime, parsea con `@garmin/fitsdk`, normaliza y ejecuta el motor sin bloquear el hilo principal. Los buffers se transfieren al worker; el binario no se envía a ninguna función serverless.
- **MapLibre GL v6**: su worker se sirve desde `/maplibre/maplibre-gl-worker.mjs` y se configura con `maplibregl.setWorkerUrl(...)` antes de crear el mapa. El contenedor real va dentro de un wrapper posicionado porque el CSS sin capas de MapLibre pisa utilidades de Tailwind (`position: relative`).
- **ECharts** se carga de forma dinámica solo en cliente (`Chart`).
- **Proxy de Next 16** (`src/proxy.ts`): refresca la sesión de Supabase y redirige a `/login` las páginas protegidas cuando no hay usuario. Las rutas `/api/*` no se redirigen: cada handler responde `401/403` JSON.
- **Página de detalle**: el mapa se tiñe por métrica; en pendiente se generan segmentos GeoJSON fusionados por bucket con `bucket` y `hoverIndex`. El hover de la gráfica mueve el marcador del mapa; el hover del mapa dispara `showTip` en ECharts.
- **Heatmap**: `GET /api/heatmap` devuelve una `FeatureCollection` (RPC `get_heatmap_geojson` en Supabase real; filtro equivalente sobre el dataset demo). El cliente cachea hasta 48 respuestas por clave de consulta y aborta peticiones obsoletas.

---

## 9. API

| Método | Ruta | Descripción | Demo |
|--------|------|-------------|------|
| `GET` | `/api/heatmap?minLat&maxLat&minLon&maxLon&from&to&minDistKm&maxDistKm&minElevM&maxElevM&sport&limit` | Rutas simplificadas que intersectan el bbox y cumplen filtros (`limit` 1–2000, por defecto 1000) | Devuelve el equivalente sintético |
| `PATCH` | `/api/activities/[id]` | Edita `name` y `metadata.notes`/`description` (Zod, solo propietario vía RLS) | `403` |
| `POST` | `/api/activities/[id]/recalculate` | Recalcula una actividad desde `points_json` con los ajustes guardados | `403` |
| `GET` | `/api/activities/[id]/fit` | Redirige a una URL firmada (60 s) de descarga del `.fit` original | `404` |
| `PUT` | `/api/settings` | Valida (Zod) y hace upsert en `user_settings`; las zonas de ritmo se derivan en servidor | `403` |
| `POST` | `/api/settings/recalculate` | Recalcula un lote de hasta 12 actividades (`offset`, `limit`); el cliente itera hasta `done: true` | `403` |
| `GET` | `/api/strava/auth` | Inicia OAuth (redirige a Strava o a `/import?strava=…`/`/login`) | Redirige a `/login` |
| `GET` | `/api/strava/callback` | Callback OAuth (state + intercambio de code) | Redirige con `server_not_configured`/estado |
| `GET` | `/api/strava/status` | Estado seguro de conexión (sin tokens) | `200` con `configured:false` |
| `POST` | `/api/strava/sync` | Lote de sincronización (`mode`, `page`, `offset`, `batchSize`, `after`, `before`, `resync`, `hadFailures`) | `403` |
| `POST` | `/api/strava/disconnect` | Elimina la conexión y los tokens | `403` |
| `GET` | `/auth/callback` | Callback PKCE de Supabase Auth (confirmación de email / enlace mágico) | — |

Funciones SQL expuestas por PostgREST: `set_activity_geometry(uuid, jsonb, double precision)` y `get_heatmap_geojson(double precision ×4, timestamptz ×2, double precision ×4, text, integer)`; ambas `security invoker`, con `auth.uid()` y RLS.

---

## 10. Pruebas y scripts

```bash
npm run dev            # predev sincroniza worker MapLibre + next dev
npm run build          # prebuild sincroniza worker + next build
npm run start          # servidor de producción
npm run typecheck      # tsc --noEmit
npm run lint           # eslint .
npm test               # vitest run (119 tests)
npm run test:coverage  # cobertura del motor (v8)
npm run sample:fit     # regenera public/samples/demo-run.fit con fit-file-parser
```

Cobertura de tests (Vitest, `src/**/*.test.ts`):

- **Motor**: geo/Haversine/saltos GPS, suavizado, histéresis, pendiente por ventana, Minetti/GAP, splits (incluidas paradas), best efforts con interpolación de bordes, zonas, TRIMP, rTSS, aerobic decoupling, CTL/ATL/TSB, orquestador y recálculo desde columnas.
- **FIT/ingesta**: normalización de mensajes (timestamps, semicírculos, cadencia, timezone), parser CSV de Strava, expansión ZIP/GZ, decoder oficial de Garmin sobre FIT sintéticos y sobre `public/samples/demo-run.fit`, deduplicación, `saveParsedActivity` con Supabase simulado (upload → insert → streams → RPC y limpieza), hash SHA-256.
- **Strava**: normalización de deporte y streams (objeto/array, cadencia zancadas vs pasos/min, nulos), parseo de `X-RateLimit-*` y `Retry-After`, backoff 429 en `stravaFetch`, errores HTTP en `stravaGetJson`.
- **Dataset demo**: coherencia, determinismo, presencia de carreras/maratón y streams válidos.

> Los tests no necesitan Supabase, red ni credenciales. La integración real con Supabase/Strava requiere configurar el entorno y no se ejecuta en la suite automática.

---

## 11. Despliegue en Vercel

1. Sube el repositorio a GitHub e impórtalo en Vercel (framework Next.js, build `npm run build`).
2. Configura las variables de entorno del apartado 4 en **Project → Settings → Environment Variables** (Production/Preview). No pongas secretos con prefijo `NEXT_PUBLIC_`.
3. En Supabase → Auth → URL Configuration añade `https://<tu-dominio>/auth/callback` y el Site URL de producción.
4. En tu app de Strava, actualiza **Authorization Callback Domain** a tu dominio y define `NEXT_PUBLIC_APP_URL=https://<tu-dominio>` (y opcionalmente `STRAVA_REDIRECT_URI=https://<tu-dominio>/api/strava/callback`).
5. El bucket `raw-fits` y las políticas de Storage se crean con las migraciones; no requiere configuración manual en el panel.
6. `prebuild` copia el worker de MapLibre a `public/maplibre/`. La ruta del worker es absoluta (`/maplibre/...`); si despliegas bajo un `basePath`, ajusta `setWorkerUrl` en `activity-map-client.tsx` y `heatmap-map-client.tsx`.
7. `next.config.ts` añade cabeceras `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` y `Permissions-Policy`. No se fija CSP estricta porque MapLibre, ECharts y Next requieren estilos/workers dinámicos; si añades una, permite `worker-src 'self' blob:` y `connect-src` para tu proveedor de tiles.

Los Route Handlers que hablan con Supabase/Strava usan runtime Node.js. `/api/strava/sync` declara `maxDuration = 60` porque procesa lotes de 4 actividades con 2 llamadas cada una.

---

## 12. Seguridad

- **Aislamiento por usuario**: RLS en `activities`, `activity_streams`, `user_settings` y `storage.objects`; todas las consultas de cliente y servidor usan la sesión del usuario. `service_role` solo se usa para tokens Strava y contadores de estado.
- **Tokens Strava**: tabla privada sin políticas, privilegios revocados a `anon`/`authenticated`, acceso exclusivo desde Route Handlers; refresh en servidor; nunca se registran en logs ni se devuelven al cliente.
- **OAuth CSRF**: `state` aleatorio de 24 bytes ligado a cookie `httpOnly`, `SameSite=Lax`, `Secure` en producción y path restringido a `/api/strava`.
- **Validación**: Zod en PATCH de actividades, PUT de ajustes, lotes de recálculo, sincronización Strava y parámetros del heatmap (rangos, fechas, límites). Los ajustes de zonas se re-normalizan en servidor.
- **Consultas**: Supabase query builder/PostgREST (sin SQL concatenado); RPC con parámetros.
- **Secretos**: `server-only` en `src/lib/server/env.ts`, `src/lib/supabase/admin.ts`, `src/lib/strava/tokens.ts`, `src/lib/data/*`.
- **Errores**: los handlers devuelven mensajes genéricos en fallos internos; los detalles de Strava se traducen a códigos de estado seguros.
- **Archivos**: extensión y tamaño validados en cliente/servidor (bucket 50 MB); el parser FIT tolera CRC inválido pero avisa; nombres saneados antes de Storage; ZIP/GZ procesados solo en el navegador.
- **Cabeceras**: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`.

Checklist antes de desplegar: no hay secretos en el código (solo `.env.example` con marcadores), RLS activo en Supabase, bucket privado, redirect URIs exactas, `SUPABASE_SERVICE_ROLE_KEY` solo en servidor.

---

## 13. Limitaciones y notas

- **Modo demo**: los datos son sintéticos y las rutas son bucles aproximados por Madrid (El Retiro, Madrid Río, Casa de Campo, Parque del Oeste, Dehesa de la Villa, Valdebebas). Las fechas son relativas al día actual; el historial cubre el año anterior y el actual. No persiste nada (ni ediciones ni ajustes).
- **Strava en vivo**: no se incluyen credenciales; la suite no llama a la API real. Las actividades manuales o sin streams se omiten. La carga inicial completa puede toparse con el límite de peticiones de Strava; la UI muestra el tiempo de espera y permite reintentar o usar rango.
- **Recálculo**: recalcula `splits`, `best_efforts`, `zones`, `grade_distribution` y el resumen desde `points_json` (altitud cruda y distancia). No modifica el `.fit` original. Las actividades Strava sin streams no existen en la BD (se omiten), por lo que no hay caso “sin streams” en recálculo.
- **Unidades**: el umbral se guarda siempre en s/km; cambiar `units` a millas afecta splits y visualización, no la fórmula del umbral.
- **Mapa base**: requiere red para tiles/estilo (Carto Dark por defecto). Si el estilo falla, el detalle muestra un aviso y el resto de la vista sigue operativa.
- **`public/maplibre/maplibre-gl-worker.mjs`** es un artefacto generado desde `node_modules/maplibre-gl`; si actualizas MapLibre, vuelve a ejecutar `node scripts/copy-maplibre-worker.mjs` (lo hacen `predev`/`prebuild`).
- **`AGENTS.md`** es un archivo que genera el CLI de Next.js 16 para sus recordatorios de agentes; no es necesario para ejecutar la app.
- No incluye PWA/offline ni edición de rutas o borrado de actividades desde la UI (sí edición de nombre/notas).

---

## 14. Créditos y licencias

- Datos de mapa base: © OpenStreetMap contributors, © CARTO (estilo Dark Matter). Respeta sus términos de uso y atribución.
- FIT SDK: © Garmin (`@garmin/fitsdk`). Strava y su API son marcas de Strava, Inc.
- El resto del código es de este proyecto.
