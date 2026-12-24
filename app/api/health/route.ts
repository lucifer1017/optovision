import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { describeDbError, getDb } from "@/lib/db";

/** Reports whether the app can reach Postgres. Public, so it returns no details. */
export async function GET() {
  await connection();

  try {
    await getDb().execute(sql`select 1`);
    return Response.json({ database: "ok" });
  } catch (error) {
    console.error("Database health check failed:", describeDbError(error));
    return Response.json({ database: "unavailable" }, { status: 503 });
  }
}
