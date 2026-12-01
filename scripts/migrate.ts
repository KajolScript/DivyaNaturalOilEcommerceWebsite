import "./_env";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { db } from "@/lib/db";
import { runMigrations } from "@/lib/db/migrate";
import * as schema from "@/lib/db/schema";

async function main() {
  const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL (or DIRECT_DATABASE_URL) is required");
  if (url.startsWith("pglite:")) {
    await runMigrations(db(), url);
  } else {
    // Use the direct (non-pooled) connection for DDL.
    const pool = new Pool({ connectionString: url, max: 1 });
    await runMigrations(drizzle(pool, { schema }), url);
    await pool.end();
  }
  console.log("Migrations applied.");
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("Migration failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
