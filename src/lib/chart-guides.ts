export interface ChartGuide {
  what: string;
  how: string;
  why: string;
}

/**
 * Explicaciones breves (Qué mide · Cómo leerla · Por qué importa) para el
 * botón «?» de cada tarjeta de gráfica.
 */
export const CHART_GUIDES = {
  volume: {
    what: "Kilómetros recorridos y desnivel positivo acumulado en cada semana o mes.",
    how: "Las barras son la distancia; la línea superior, el desnivel. Cambia entre semanal y mensual en la cabecera.",
    why: "Muestra si el volumen crece de forma sostenida o si toca una semana de descarga.",
  },
  fitness: {
    what: "Carga de entrenamiento: fitness (CTL, 42 días), fatiga (ATL, 7 días) y forma (TSB = CTL − ATL).",
    how: "Las líneas son CTL y ATL; las barras son el TSB del día: positivo = fresco, negativo = cargado.",
    why: "Ayuda a equilibrar progreso y recuperación: un TSB muy negativo mantenido indica riesgo de sobrecarga.",
  },
  consistency: {
    what: "Constancia diaria de las últimas 52 semanas: kilómetros recorridos cada día.",
    how: "Cada columna es una semana (lunes a domingo); la intensidad del color crece con los km del día.",
    why: "La regularidad sostiene la forma física más que las sesiones aisladas.",
  },
  ef: {
    what: "Eficiencia velocidad-FC: metros por minuto de ritmo equivalente (GAP) por cada latido.",
    how: "Cada punto es una salida; la línea es la media móvil de 6 sesiones. Más arriba significa más velocidad con menos pulso.",
    why: "Si se mantiene o sube con el mismo esfuerzo, tu base aeróbica está mejorando.",
  },
  bestEffortProgression: {
    what: "Evolución de tus mejores marcas en la distancia seleccionada.",
    how: "Los puntos son cada intento; la línea escalonada es la mejor marca acumulada hasta la fecha (eje invertido).",
    why: "Verás si tus récords siguen bajando y en qué periodos progresaste más.",
  },
  activityProfile: {
    what: "Perfil sincronizado de la actividad: elevación, ritmo/GAP, frecuencia cardiaca, cadencia y potencia.",
    how: "Pasa el cursor por la gráfica o por el mapa para leer los valores en el mismo punto del recorrido.",
    why: "Relaciona dónde cambia el terreno con tu respuesta de ritmo y pulso.",
  },
  grade: {
    what: "Tiempo y distancia dedicados a cada rango de pendiente.",
    how: "La barra y el porcentaje indican el peso de cada rango sobre el tiempo en movimiento.",
    why: "Un recorrido con más subida exige más esfuerzo aunque el ritmo parezca similar.",
  },
  zones: {
    what: "Porcentaje del entrenamiento en cada zona de frecuencia cardiaca (Z1–Z5), ritmo y GAP.",
    how: "Cada fila de FC muestra el porcentaje sobre el tiempo con pulso y los segundos en esa zona.",
    why: "Entrenar demasiado en zonas altas acumula fatiga; demasiado en bajas limita las adaptaciones aeróbicas.",
  },
} as const satisfies Record<string, ChartGuide>;

export type ChartGuideId = keyof typeof CHART_GUIDES;
