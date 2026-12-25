import "server-only";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { isDatabaseConfigured } from "@/lib/env";

const globalForDb = globalThis as unknown as { __overpulsePool?: Pool };

/**
 * Pool de PostgreSQL compartido entre peticiones (singleton también en dev
 * para no abrir conexiones nuevas en cada HMR). Requiere `DATABASE_URL`.
 */
export function getPool(): Pool {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL no está configurada (modo demo).");
  }
  if (!globalForDb.__overpulsePool) {
    const max = Number(process.env.DATABASE_POOL_MAX ?? 10);
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL!.trim(),
      max: Number.isFinite(max) && max > 0 ? Math.min(Math.floor(max), 50) : 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    pool.on("error", (error) => {
      console.error("[db] error en cliente inactivo del pool:", error.message);
    });
    globalForDb.__overpulsePool = pool;
  }
  return globalForDb.__overpulsePool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await getPool().query<T>(text, params as never[]);
  return result.rows;
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/** Ejecuta `fn` dentro de BEGIN/COMMIT; ROLLBACK automático ante cualquier error. */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // si la conexión ya está rota, el ROLLBACK falla: se propaga el error original
    }
    throw error;
  } finally {
    client.release();
  }
}

export function isPgUniqueViolation(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      (error as { code?: unknown }).code === "23505",
  );
}
