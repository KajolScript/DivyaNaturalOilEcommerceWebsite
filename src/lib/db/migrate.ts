import path from "node:path";
import type { Database } from "./index";

/** Applies the SQL migrations in /drizzle using the driver that matches the database. */
export async function runMigrations(database: Database, url: string) {
  const migrationsFolder = path.join(process.cwd(), "drizzle");
  if (url.startsWith("pglite:")) {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(database as any, { migrationsFolder });
  } else {
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    await migrate(database, { migrationsFolder });
  }
}
