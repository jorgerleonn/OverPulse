"use client";

import * as React from "react";
import {
  buildCalendarDayMap,
  calendarWindow,
  type CalendarDay,
} from "@/lib/dashboard";
import { addUtcDaysDate, formatDateMedium, utcDateKey } from "@/lib/format";
import { cn } from "@/lib/utils";

export const CALENDAR_LEVEL_COLORS = [
  "var(--bg-subtle)",
  "color-mix(in srgb, var(--accent) 24%, var(--bg-subtle))",
  "color-mix(in srgb, var(--accent) 46%, var(--bg-subtle))",
  "color-mix(in srgb, var(--accent) 70%, var(--bg-subtle))",
  "var(--accent)",
] as const;

const MONTHS_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

export function calendarLevel(km: number): 0 | 1 | 2 | 3 | 4 {
  if (!(km > 0)) return 0;
  if (km <= 3) return 1;
  if (km <= 6) return 2;
  if (km <= 10) return 3;
  return 4;
}

export interface CalendarActivity {
  startedAt?: string;
  started_at?: string;
  distanceM?: number;
  distance_m?: number;
}

interface ActivityCalendarProps {
  activities: CalendarActivity[];
  /** Último día mostrado (YYYY-MM-DD, UTC); normalmente hoy. */
  endKey: string;
  weeks: number;
  className?: string;
}

interface CalendarCell {
  key: string;
  date: Date;
  day: CalendarDay | null;
  future: boolean;
}

/**
 * Calendario de constancia estilo GitHub: columnas = semanas (lunes a domingo),
 * color = kilómetros del día. Se desplaza horizontalmente en pantallas pequeñas.
 */
export function ActivityCalendar({ activities, endKey, weeks, className }: ActivityCalendarProps) {
  const { window, columns, monthLabels } = React.useMemo(() => {
    const dayMap = buildCalendarDayMap(activities);
    const range = calendarWindow(endKey, weeks);
    const start = new Date(`${range.startMondayKey}T00:00:00.000Z`);

    const cols: CalendarCell[][] = [];
    const labels: string[] = [];
    let previousMonth = -1;

    for (let w = 0; w < range.weeks; w += 1) {
      const col: CalendarCell[] = [];
      const monday = addUtcDaysDate(start, w * 7);
      const month = monday.getUTCMonth();
      if (w === 0 || month !== previousMonth) {
        labels.push(MONTHS_SHORT[month]);
      } else {
        labels.push("");
      }
      previousMonth = month;

      for (let d = 0; d < 7; d += 1) {
        const date = addUtcDaysDate(monday, d);
        const key = utcDateKey(date);
        col.push({
          key,
          date,
          day: dayMap.get(key) ?? null,
          future: key > range.endKey,
        });
      }
      cols.push(col);
    }

    return { window: range, columns: cols, monthLabels: labels };
  }, [activities, endKey, weeks]);

  const titleFor = (cell: CalendarCell): string => {
    if (cell.future) return "";
    if (!cell.day || cell.day.count === 0) {
      return `${formatDateMedium(cell.date)} · sin entrenamientos`;
    }
    const km = cell.day.km >= 10 ? Math.round(cell.day.km) : Math.round(cell.day.km * 10) / 10;
    return `${formatDateMedium(cell.date)} · ${km} km · ${cell.day.count} ${
      cell.day.count === 1 ? "actividad" : "actividades"
    }`;
  };

  return (
    <div className={cn("overflow-x-auto pb-1", className)}>
      <div className="inline-block min-w-fit" aria-label={`Calendario de constancia de ${weeks} semanas`}>
        {/* Etiquetas de mes */}
        <div className="mb-1 flex gap-[3px] pl-[30px]" aria-hidden="true">
          {columns.map((_, index) => (
            <div key={`month-${index}`} className="relative h-3.5 w-3">
              {monthLabels[index] ? (
                <span className="absolute top-0 left-0 whitespace-nowrap font-mono text-[9px] text-muted-foreground">
                  {monthLabels[index]}
                </span>
              ) : null}
            </div>
          ))}
        </div>

        <div className="flex gap-[3px]">
          {/* Días de la semana */}
          <div className="grid w-[27px] grid-rows-7 gap-[3px] pr-1 text-right" aria-hidden="true">
            {["L", "", "X", "", "V", "", "D"].map((label, index) => (
              <span
                key={`weekday-${index}`}
                className="h-3 font-mono text-[8px] leading-3 text-faint"
              >
                {label}
              </span>
            ))}
          </div>

          {/* Semanas */}
          {columns.map((column, columnIndex) => (
            <div
              key={`week-${window.startMondayKey}-${columnIndex}`}
              className="grid grid-rows-7 gap-[3px]"
            >
              {column.map((cell) => {
                if (cell.future) {
                  return <span key={cell.key} className="size-3" aria-hidden="true" />;
                }
                const level = calendarLevel(cell.day?.km ?? 0);
                const title = titleFor(cell);
                return (
                  <span
                    key={cell.key}
                    role="img"
                    aria-label={title}
                    title={title}
                    className={cn(
                      "size-3 rounded-[2px] transition-transform hover:scale-110",
                      level === 0 && "ring-1 ring-border ring-inset",
                    )}
                    style={{ backgroundColor: CALENDAR_LEVEL_COLORS[level] }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Leyenda “Menos → Más” reutilizable para el calendario. */
export function CalendarLegend({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-1.5 text-[10px] text-muted-foreground", className)}>
      <span>Menos</span>
      {CALENDAR_LEVEL_COLORS.map((color, index) => (
        <span
          key={index}
          className="size-2.5 rounded-[2px] ring-1 ring-border/60 ring-inset"
          style={{ backgroundColor: color }}
          aria-hidden="true"
        />
      ))}
      <span>Más</span>
    </div>
  );
}
