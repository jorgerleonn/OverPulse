/** Nombre de la cookie de sesión (compartido por proxy, auth y rutas API). */
export const SESSION_COOKIE = "op_session";

/** Duración de la sesión: 30 días. */
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

/** Estado CSRF del flujo OAuth de Strava. */
export const STRAVA_STATE_COOKIE = "strava_oauth_state";
