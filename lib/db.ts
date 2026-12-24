import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

function createDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Run `neon env pull`.");
  }

  // Neon's URL says sslmode=require, which pg v9 will stop verifying. Pin full
  // certificate verification so upgrading can't weaken it.
  const url = new URL(connectionString);
  url.searchParams.set("sslmode", "verify-full");

  const pool = new Pool({
    connectionString: url.toString(),
    max: 5,
    connectionTimeoutMillis: 10_000,
  });
  // Neon closes idle connections when it scales to zero. Without a listener,
  // that error would crash the process; the pool reconnects on the next query.
  pool.on("error", (error) => {
    console.error("Idle database connection closed:", error.message);
  });

  return drizzle({ client: pool, schema });
}

// Keep one pool across hot reloads in development.
const globalForDb = globalThis as typeof globalThis & {
  db?: ReturnType<typeof createDb>;
};

export function getDb() {
  return (globalForDb.db ??= createDb());
}

export function isUniqueViolation(error: unknown): boolean {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return (cause as { code?: string } | null)?.code === "23505";
}

/**
 * Describe a database error without its message: Drizzle's messages include
 * query values, which here would put customer data in the logs.
 */
export function describeDbError(error: unknown): string {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  if (typeof cause !== "object" || cause === null) return "unknown";
  const { code, constraint } = cause as { code?: string; constraint?: string };
  return [code ?? "no code", constraint].filter(Boolean).join(" ");
}
