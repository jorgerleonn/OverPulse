import { FitBaseType, FitEncoder, type FitEncoderField } from "fit-file-parser";

/**
 * Generador de FIT sintéticos para los tests y para `public/samples`.
 * Usa el encoder de `fit-file-parser` (devDependency): los tests prueban el
 * decoder oficial de Garmin contra archivos binarios reales.
 */

export interface SyntheticFitOptions {
  start?: Date;
  /** Segundos de actividad; se generan durationS + 1 registros a 1 Hz. */
  durationS?: number;
  sport?: number;
  subSport?: number;
  includeSession?: boolean;
  includeGps?: boolean;
  includeHr?: boolean;
  includeCadence?: boolean;
  includePower?: boolean;
  speedMps?: number;
  altitudeBaseM?: number;
  climbMps?: number;
  /** Si es false, los records no incluyen timestamp (se prueba el relleno). */
  withTimestamps?: boolean;
  /** Offset local para `activity.localTimestamp` (minutos). */
  localOffsetMinutes?: number;
  startLat?: number;
  startLon?: number;
}

const SEMICIRCLES = 2_147_483_648 / 180;
const METERS_PER_DEG_LAT = 111_195.08;

function field(
  number: number,
  size: number,
  baseType: FitBaseType,
  value: number,
): FitEncoderField {
  return { number, size, baseType, value };
}

function semicircles(degrees: number): number {
  return Math.round(degrees * SEMICIRCLES);
}

export function buildSyntheticFit(options: SyntheticFitOptions = {}): Uint8Array {
  const start = options.start ?? new Date("2026-12-20T08:00:00.000Z");
  const durationS = Math.max(0, Math.round(options.durationS ?? 150));
  const speed = options.speedMps ?? 3.333;
  const baseLat = options.startLat ?? 40.415;
  const baseLon = options.startLon ?? -3.677;
  const altitudeBase = options.altitudeBaseM ?? 612;
  const climb = options.climbMps ?? 0.05;
  const t0 = FitEncoder.toFitTimestamp(start);

  const encoder = new FitEncoder();
  encoder.writeMessage(0, [
    field(0, 1, FitBaseType.Enum, 4),
    field(1, 2, FitBaseType.Uint16, 1),
    field(2, 2, FitBaseType.Uint16, 1234),
    field(4, 4, FitBaseType.Uint32, t0),
  ]);

  for (let i = 0; i <= durationS; i += 1) {
    const distance = i * speed;
    const alt = altitudeBase + i * climb;
    const fields: FitEncoderField[] = [];
    if (options.withTimestamps !== false) {
      fields.push(field(253, 4, FitBaseType.Uint32, t0 + i));
    }
    if (options.includeGps !== false) {
      const lat = baseLat + distance / METERS_PER_DEG_LAT;
      const lon =
        baseLon + distance / (METERS_PER_DEG_LAT * Math.cos((baseLat * Math.PI) / 180));
      fields.push(field(0, 4, FitBaseType.Sint32, semicircles(lat)));
      fields.push(field(1, 4, FitBaseType.Sint32, semicircles(lon)));
    }
    fields.push(field(2, 2, FitBaseType.Uint16, Math.round((alt + 500) * 5)));
    if (options.includeHr !== false) {
      fields.push(field(3, 1, FitBaseType.Uint8, 148));
    }
    if (options.includeCadence !== false) {
      fields.push(field(4, 1, FitBaseType.Uint8, 89));
    }
    fields.push(field(5, 4, FitBaseType.Uint32, Math.round(distance * 100)));
    fields.push(field(6, 2, FitBaseType.Uint16, Math.round(speed * 1000)));
    if (options.includePower !== false) {
      fields.push(field(7, 2, FitBaseType.Uint16, 260));
    }
    encoder.writeMessage(20, fields, 1);
  }

  if (options.includeSession !== false) {
    encoder.writeMessage(18, [
      field(253, 4, FitBaseType.Uint32, t0 + durationS),
      field(2, 4, FitBaseType.Uint32, t0),
      field(5, 1, FitBaseType.Enum, options.sport ?? 1),
      field(6, 1, FitBaseType.Enum, options.subSport ?? 0),
      field(7, 4, FitBaseType.Uint32, durationS * 1000),
      field(8, 4, FitBaseType.Uint32, durationS * 1000),
      field(9, 4, FitBaseType.Uint32, Math.round(durationS * speed * 100)),
      field(16, 1, FitBaseType.Uint8, 148),
      field(17, 1, FitBaseType.Uint8, 165),
      field(18, 1, FitBaseType.Uint8, 89),
      field(22, 2, FitBaseType.Uint16, 10),
      field(23, 2, FitBaseType.Uint16, 2),
    ]);
  }

  const activityFields: FitEncoderField[] = [
    field(253, 4, FitBaseType.Uint32, t0 + durationS),
    field(0, 4, FitBaseType.Uint32, durationS * 1000),
    field(1, 2, FitBaseType.Uint16, 1),
    field(2, 1, FitBaseType.Enum, 0),
    field(3, 1, FitBaseType.Enum, 26),
    field(4, 1, FitBaseType.Enum, 1),
  ];
  if (options.localOffsetMinutes !== undefined) {
    activityFields.push(
      field(
        5,
        4,
        FitBaseType.Uint32,
        FitEncoder.toFitTimestamp(new Date(start.getTime() + options.localOffsetMinutes * 60_000 + durationS * 1000)),
      ),
    );
  }
  encoder.writeMessage(34, activityFields);

  return new Uint8Array(encoder.close());
}
