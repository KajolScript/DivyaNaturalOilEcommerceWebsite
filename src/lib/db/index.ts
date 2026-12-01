import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { ConfigError, env, isProduction } from "@/lib/env";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DbOrTx = Database | Tx;

declare global {
  var __divyaDb: Database | undefined;
  var __divyaDbReady: Promise<void> | undefined;
}

/**
 * Database connection.
 *  - postgres:// / postgresql:// → node-postgres Pool (Neon pooled URL on Vercel's Node runtime).
 *  - pglite:<dir> or pglite:memory → embedded PGlite, for local demos and tests only.
 */
function createDb(): Database {
  const e = env();
  const url = e.DATABASE_URL;
  if (!url) throw new ConfigError("DATABASE_URL is not configured");

  if (url.startsWith("pglite:")) {
    if (isProduction(e) || e.appEnv === "staging") throw new ConfigError("PGlite is only for local development and tests");
    // Lazy require keeps the WASM bundle out of production code paths.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PGlite } = require("@electric-sql/pglite") as typeof import("@electric-sql/pglite");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { drizzle } = require("drizzle-orm/pglite") as typeof import("drizzle-orm/pglite");
    const target = url.slice("pglite:".length);
    const client = target === "memory" ? new PGlite() : new PGlite(target);
    // Both drivers implement the same PgDatabase query surface used by this app.
    return drizzle(client, { schema }) as unknown as Database;
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Pool } = require("pg") as typeof import("pg");
  const pool = new Pool({
    connectionString: url,
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  return drizzlePg(pool, { schema });
}

export function db(): Database {
  if (!globalThis.__divyaDb) globalThis.__divyaDb = createDb();
  return globalThis.__divyaDb;
}

/** Test helper: swap in a prepared database instance. */
export function setDbForTests(instance: Database | undefined) {
  globalThis.__divyaDb = instance;
}

export { schema };
