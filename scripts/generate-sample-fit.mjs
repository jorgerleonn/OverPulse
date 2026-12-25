import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FitEncoder, FitBaseType } from "fit-file-parser";
import { Decoder, Stream } from "@garmin/fitsdk";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

const START = new Date("2026-12-20T08:00:00Z");
const t0 = FitEncoder.toFitTimestamp(START);

function f(number, size, baseType, value) {
  return { number, size, baseType, value };
}

function semicircles(deg) {
  return Math.round((deg * 2147483648) / 180);
}

/** Genera un FIT de running de 5 km con GPS, FC, cadencia y potencia. */
function buildFit() {
  const encoder = new FitEncoder();
  encoder.writeMessage(0, [
    f(0, 1, FitBaseType.Enum, 4),
    f(1, 2, FitBaseType.Uint16, 1),
    f(2, 2, FitBaseType.Uint16, 1234),
    f(4, 4, FitBaseType.Uint32, t0),
  ]);

  const durationS = 1500;
  const speed = 5000 / durationS;
  let totalAscent = 0;
  let totalDescent = 0;
  let prevAlt = 612;

  for (let i = 0; i <= durationS; i += 1) {
    const dist = i * speed;
    const theta = (dist / 5000) * Math.PI * 2;
    // Loop aproximado por El Retiro (Madrid)
    const lat = 40.415 + 0.0075 * Math.sin(theta);
    const lon = -3.677 + 0.012 * Math.cos(theta);
    // Perfil con dos colinas suaves y algo de ruido de altímetro
    const alt = 612 + 14 * Math.sin(theta * 2 + 0.4) + 5 * Math.sin(theta * 5) + (i % 2 ? 0.35 : -0.35);
    if (i > 0) {
      const d = alt - prevAlt;
      if (d > 0) totalAscent += d;
      else totalDescent += -d;
    }
    prevAlt = alt;
    const hr = Math.round(138 + 16 * Math.sin(theta * 1.5) + 6 * Math.sin(i / 130));
    const cadenceStrides = 88 + (i % 7 === 0 ? 1 : 0);
    const power = Math.round(260 + 35 * Math.sin(theta * 1.5 + 0.3));
    encoder.writeMessage(
      20,
      [
        f(253, 4, FitBaseType.Uint32, t0 + i),
        f(0, 4, FitBaseType.Sint32, semicircles(lat)),
        f(1, 4, FitBaseType.Sint32, semicircles(lon)),
        f(2, 2, FitBaseType.Uint16, Math.round((alt + 500) * 5)),
        f(3, 1, FitBaseType.Uint8, hr),
        f(4, 1, FitBaseType.Uint8, cadenceStrides),
        f(5, 4, FitBaseType.Uint32, Math.round(dist * 100)),
        f(6, 2, FitBaseType.Uint16, Math.round(speed * 1000)),
        f(7, 2, FitBaseType.Uint16, power),
      ],
      1,
    );
  }

  encoder.writeMessage(18, [
    f(253, 4, FitBaseType.Uint32, t0 + durationS),
    f(2, 4, FitBaseType.Uint32, t0),
    f(5, 1, FitBaseType.Enum, 1),
    f(6, 1, FitBaseType.Enum, 0),
    f(7, 4, FitBaseType.Uint32, durationS * 1000),
    f(8, 4, FitBaseType.Uint32, durationS * 1000),
    f(9, 4, FitBaseType.Uint32, 5000 * 100),
    f(16, 1, FitBaseType.Uint8, 148),
    f(17, 1, FitBaseType.Uint8, 165),
    f(18, 1, FitBaseType.Uint8, 89),
    f(22, 2, FitBaseType.Uint16, Math.round(totalAscent)),
    f(23, 2, FitBaseType.Uint16, Math.round(totalDescent)),
  ]);

  encoder.writeMessage(34, [
    f(253, 4, FitBaseType.Uint32, t0 + durationS),
    f(0, 4, FitBaseType.Uint32, durationS * 1000),
    f(1, 2, FitBaseType.Uint16, 1),
    f(2, 1, FitBaseType.Enum, 0),
    f(3, 1, FitBaseType.Enum, 26),
    f(4, 1, FitBaseType.Enum, 1),
  ]);
  return encoder.close();
}

const bytes = buildFit();
const outDir = resolve(root, "public", "samples");
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, "demo-run.fit"), bytes);
console.log("FIT bytes:", bytes.length, "written to public/samples/demo-run.fit");

const stream = Stream.fromByteArray(bytes);
console.log("isFIT:", Decoder.isFIT(stream));
const decoder = new Decoder(stream);
console.log("checkIntegrity:", decoder.checkIntegrity());
const { messages, errors } = decoder.read({
  applyScaleAndOffset: true,
  convertDateTimesToDates: true,
  convertTypesToStrings: true,
  expandSubFields: true,
  expandComponents: true,
  mergeHeartRates: true,
});
console.log("errors:", errors?.length, "recordMesgs:", messages.recordMesgs?.length);
console.log("session:", JSON.stringify({ ...messages.sessionMesgs?.[0], timestamp: messages.sessionMesgs?.[0]?.timestamp instanceof Date ? "Date" : messages.sessionMesgs?.[0]?.timestamp }, null, 2).slice(0, 1800));
console.log("activity:", JSON.stringify(messages.activityMesgs?.[0], null, 2).slice(0, 800));
console.log("fileId:", JSON.stringify(messages.fileIdMesgs?.[0], null, 2).slice(0, 500));
const rec = messages.recordMesgs?.[0];
console.log("record[0]:", rec, "timestamp is Date:", rec?.timestamp instanceof Date);
console.log("record[1]:", messages.recordMesgs?.[1]);
