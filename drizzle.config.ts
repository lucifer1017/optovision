import { loadEnvConfig } from "@next/env";
import { defineConfig } from "drizzle-kit";

loadEnvConfig(process.cwd());

// Migrations need a direct connection, not the pooled one the app uses.
const direct = process.env.DATABASE_URL_UNPOOLED;
if (!direct) throw new Error("DATABASE_URL_UNPOOLED is not set. Run `neon env pull`.");

const url = new URL(direct);
url.searchParams.set("sslmode", "verify-full");

export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: url.toString() },
});
