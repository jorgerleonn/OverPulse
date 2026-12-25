import { describe, expect, it } from "vitest";
import { gzipSync, strToU8, zipSync } from "fflate";
import { expandInputFiles } from "@/lib/fit/archive";
import {
  lookupStravaCsvMeta,
  parseCsvRows,
  parseStravaActivitiesCsv,
} from "@/lib/fit/strava-csv";
import type { WorkerInputFile } from "@/lib/fit/types";

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer as ArrayBuffer;
}

function input(id: string, name: string, bytes: Uint8Array): WorkerInputFile {
  return { id, name, buffer: toBuffer(bytes) };
}

const FIT_A = new Uint8Array([0x0e, 0x10, 0x2e, 0x46, 0x49, 0x54, 1, 2, 3, 4]);
const FIT_B = new Uint8Array([0x0e, 0x10, 0x2e, 0x46, 0x49, 0x54, 9, 8, 7]);

describe("parser CSV de exportación Strava", () => {
  it("parsea comillas, comas, saltos de línea internos, BOM y CRLF", () => {
    const rows = parseCsvRows('a,"b,c","d ""e"""\r\n"f\ng",h,\r\n\r\n');
    expect(rows).toEqual([
      ["a", "b,c", 'd "e"'],
      ["f\ng", "h", ""],
    ]);
    expect(parseCsvRows("")).toEqual([]);
  });

  it("indexa activities.csv por ID y por nombre de archivo", () => {
    const csv = [
      '\uFEFF"Activity ID","Activity Date","Activity Name","Activity Type","Filename"',
      '"9001","Oct 21, 2026, 7:15:03 AM","Rodaje, ""suave""","Run","activities/9001.fit"',
      '"9002","Oct 22, 2026, 8:00:00 AM","Series\nen cuestas","TrailRun","activities/9002.fit.gz"',
      '"9003","","","",""',
    ].join("\r\n");

    const index = parseStravaActivitiesCsv(csv);
    expect(index.activities).toHaveLength(3);
    expect(index.byId["9001"]).toMatchObject({
      id: "9001",
      name: 'Rodaje, "suave"',
      sportType: "Run",
      filename: "activities/9001.fit",
    });
    expect(index.byId["9002"].name).toBe("Series\nen cuestas");
    expect(index.byFilename["9002.fit.gz"].id).toBe("9002");
    expect(index.byFilename["9002.fit"].id).toBe("9002");
    expect(index.byFilename["9002.fit"].name).toBe("Series\nen cuestas");

    expect(lookupStravaCsvMeta(index, "activities/9001.fit", "9001")?.id).toBe("9001");
    expect(lookupStravaCsvMeta(index, "otra/ruta/9002.fit.gz", "9002")?.id).toBe("9002");
    expect(lookupStravaCsvMeta(index, "otra/ruta/desconocido.fit", "desconocido")).toBeNull();
    expect(lookupStravaCsvMeta(null, "9001.fit", "9001")).toBeNull();
    expect(lookupStravaCsvMeta(index, "activities/9999.fit", "9999")).toBeNull();
  });

  it("soporta CSV sin cabecera y entradas vacías", () => {
    const noHeader = parseStravaActivitiesCsv('"77","1 ene","Nombre","Run"\n');
    expect(noHeader.byId["77"]).toMatchObject({ name: "Nombre", sportType: "Run" });
    expect(noHeader.byId["77"].filename).toBeNull();
    expect(parseStravaActivitiesCsv("")).toEqual({ activities: [], byId: {}, byFilename: {} });
    expect(parseStravaActivitiesCsv('"Activity ID","Activity Name"\n"",""')).toEqual({
      activities: [],
      byId: {},
      byFilename: {},
    });
  });
});

describe("expansión de entradas a .fit", () => {
  it("acepta un .fit directo y conserva los bytes", () => {
    const result = expandInputFiles([input("in1", "mi-carrera.fit", FIT_A)]);
    expect(result.errors).toEqual([]);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({
      rowId: "in1:0",
      inputId: "in1",
      fileName: "mi-carrera.fit",
      baseName: "mi-carrera.fit",
      archiveName: null,
      csvMeta: null,
    });
    expect(Array.from(result.entries[0].fitBytes)).toEqual(Array.from(FIT_A));
  });

  it("descomprime un .fit.gz", () => {
    const gz = gzipSync(FIT_A);
    const result = expandInputFiles([input("in1", "mi-carrera.fit.gz", gz)]);
    expect(result.errors).toEqual([]);
    expect(result.entries[0].baseName).toBe("mi-carrera.fit");
    expect(result.entries[0].fileName).toBe("mi-carrera.fit.gz");
    expect(result.entries[0].archiveName).toBeNull();
    expect(Array.from(result.entries[0].fitBytes)).toEqual(Array.from(FIT_A));
  });

  it("expande el ZIP de Strava con CSV, .fit y .fit.gz e ignora el resto", () => {
    const csv = [
      "Activity ID,Activity Date,Activity Name,Activity Type,Filename",
      "9001,2026-10-21T07:00:00Z,Rodaje suave,Run,activities/9001.fit",
      "9002,2026-10-22T08:00:00Z,Trail en cuestas,TrailRun,activities/9002.fit.gz",
    ].join("\n");
    const zip = zipSync({
      "activities.csv": strToU8(csv),
      "activities/9001.fit": FIT_A,
      "activities/9002.fit.gz": gzipSync(FIT_B),
      "readme.txt": strToU8("hola"),
      "__MACOSX/._9001.fit": strToU8("basura"),
    });

    const result = expandInputFiles([input("zip1", "export_123.zip", zip)]);
    expect(result.errors).toEqual([]);
    expect(result.entries).toHaveLength(2);

    const [first, second] = result.entries;
    expect(first).toMatchObject({
      rowId: "zip1:0",
      fileName: "activities/9001.fit",
      baseName: "9001.fit",
      archiveName: "export_123.zip",
    });
    expect(first.csvMeta).toMatchObject({ id: "9001", name: "Rodaje suave", sportType: "Run" });
    expect(Array.from(first.fitBytes)).toEqual(Array.from(FIT_A));

    expect(second).toMatchObject({
      rowId: "zip1:1",
      fileName: "activities/9002.fit.gz",
      baseName: "9002.fit",
      archiveName: "export_123.zip",
    });
    expect(second.csvMeta).toMatchObject({
      id: "9002",
      name: "Trail en cuestas",
      sportType: "TrailRun",
    });
    expect(Array.from(second.fitBytes)).toEqual(Array.from(FIT_B));
  });

  it("informa de ZIP sin FIT, ZIP corrupto, GZip corrupto y extensión no soportada", () => {
    const noFits = zipSync({ "leeme.txt": strToU8("nada") });
    const noFitsResult = expandInputFiles([input("z", "vacio.zip", noFits)]);
    expect(noFitsResult.entries).toEqual([]);
    expect(noFitsResult.errors[0].error).toContain("no contiene archivos .fit");

    const corruptZip = expandInputFiles([input("z", "roto.zip", strToU8("no soy un zip"))]);
    expect(corruptZip.entries).toEqual([]);
    expect(corruptZip.errors[0].error).toContain("No se pudo leer el ZIP");

    const corruptGz = expandInputFiles([input("g", "roto.fit.gz", strToU8("no soy gzip"))]);
    expect(corruptGz.entries).toEqual([]);
    expect(corruptGz.errors[0].error).toContain("No se pudo descomprimir el GZip");

    const notFit = expandInputFiles([input("g", "notas.gz", gzipSync(strToU8("hola")))]);
    expect(notFit.entries).toEqual([]);
    expect(notFit.errors[0].error).toContain("no contiene un archivo .fit");

    const unsupported = expandInputFiles([input("u", "foto.png", strToU8("png"))]);
    expect(unsupported.errors[0].error).toContain("Formato no soportado");
  });

  it("aísla errores por entrada y sigue procesando el resto", () => {
    const zip = zipSync({
      "bueno.fit": FIT_A,
      "malo.fit.gz": strToU8("no es gzip"),
    });
    const result = expandInputFiles([
      input("a", "lote.zip", zip),
      input("b", "foto.png", strToU8("x")),
      input("c", "ok.fit", FIT_B),
    ]);
    expect(result.entries).toHaveLength(2);
    expect(result.errors).toHaveLength(2);
    expect(result.errors.map((error) => error.rowId).sort()).toEqual(["a:1", "b:error"]);
    expect(result.errors.find((error) => error.rowId === "b:error")?.error).toContain(
      "Formato no soportado",
    );
    expect(result.entries.map((entry) => entry.baseName)).toEqual(["bueno.fit", "ok.fit"]);
  });
});
