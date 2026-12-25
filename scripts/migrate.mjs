#!/usr/bin/env node
/**
 * Aplica las migraciones SQL de `db/migrations/` en orden y registra las ya
 * aplicadas en `public.schema_migrations`. Idempotente: se ejecuta al arrancar
 * el contenedor y también manualmente con `npm run db:migrate`.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(root, "db", "migrations");
const connectionString = process.env.DATABASE_URL?.trim();

if (!connectionString) {
  console.error(
    "[db:migrate] Falta DATABASE_URL. Ejemplo: postgres://overpulse:password@127.0.0.1:5432/overpulse",
  );
  process.exit(1);
}

const client = new Client({ connectionString });

try {
  await client.connect();
  await client.query(`
    create table if not exists public.schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )
  `);

  const files = (await readdir(migrationsDir))
    .filter((name) => name.endsWith(".sql"))
    .sort();

  const appliedResult = await client.query("select name from public.schema_migrations");
  const applied = new Set(appliedResult.rows.map((row) => row.name));

  let count = 0;
  for (const name of files) {
    if (applied.has(name)) continue;
    const sql = await readFile(path.join(migrationsDir, name), "utf8");
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query("insert into public.schema_migrations (name) values ($1)", [name]);
      await client.query("commit");
      count += 1;
      console.log(`[db:migrate] aplicada ${name}`);
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }

  console.log(
    count === 0
      ? "[db:migrate] esquema al día (sin migraciones pendientes)"
      : `[db:migrate] ${count} migración(es) aplicada(s)`,
  );
} catch (error) {
  console.error(
    "[db:migrate] error:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
