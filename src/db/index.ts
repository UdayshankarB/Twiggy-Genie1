import path from "path";
import fs from "fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { SCHEMA_DDL } from "./bootstrap";

/**
 * Shared structural type covering both NodePg and PGlite Drizzle databases.
 * Both execute real PostgreSQL queries against the exact same pg-core schema.
 */
export type TwiggyDb = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

interface GlobalDbState {
  db?: TwiggyDb;
  initPromise?: Promise<TwiggyDb>;
  pool?: Pool;
  pglite?: PGlite;
  mode?: "pg" | "pglite";
}

const g = globalThis as unknown as { __twiggyDbState?: GlobalDbState };
const state: GlobalDbState = (g.__twiggyDbState ??= {});

async function execStatements(
  exec: (sql: string) => Promise<unknown>
): Promise<void> {
  // Split DDL into individual statements so both pg and PGlite handle them cleanly
  const statements = SCHEMA_DDL.split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const stmt of statements) {
    await exec(stmt);
  }
}

export async function seedCatalogIfEmpty(db: TwiggyDb): Promise<void> {
  const existing = await db.select({ id: schema.restaurants.id }).from(schema.restaurants).limit(1);
  if (existing.length > 0) return;
  const { seedDatasetIntoDb } = await import("./seed-lib");
  await seedDatasetIntoDb(db);
}

/**
 * Returns the singleton database instance.
 * - Uses real Postgres (Neon/local) when DATABASE_URL is set and USE_PGLITE != "true".
 * - Otherwise uses embedded PostgreSQL (PGlite) stored at ./.data/pglite.
 */
export async function getDb(): Promise<TwiggyDb> {
  if (state.db) return state.db;
  if (state.initPromise) return state.initPromise;

  state.initPromise = (async () => {
    const usePg =
      Boolean(process.env.DATABASE_URL?.trim()) &&
      process.env.USE_PGLITE !== "true";

    if (usePg) {
      const pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 10,
      });
      await execStatements((sql) => pool.query(sql));
      const db = drizzlePg(pool, { schema });
      state.pool = pool;
      state.db = db;
      state.mode = "pg";
      // Auto-seed on first run if catalog is empty so fresh Neon deploys work right away
      await seedCatalogIfEmpty(db);
      return db;
    }

    const dataDir =
      process.env.PGLITE_DATA_DIR || path.resolve(process.cwd(), ".data", "pglite");
    fs.mkdirSync(dataDir, { recursive: true });
    const pglite = new PGlite(dataDir);
    await pglite.exec(SCHEMA_DDL);
    const db = drizzlePglite(pglite, { schema });
    state.pglite = pglite;
    state.db = db;
    state.mode = "pglite";
    await seedCatalogIfEmpty(db);
    return db;
  })();

  try {
    return await state.initPromise;
  } catch (err) {
    state.initPromise = undefined;
    throw err;
  }
}

export function getDbMode(): "pg" | "pglite" | "uninitialized" {
  return state.mode ?? "uninitialized";
}

/**
 * Creates a completely isolated in-memory real PostgreSQL (PGlite) DB for Vitest.
 * Optionally seeds the full 120 restaurants + 3,000 dishes dataset.
 */
export async function createTestDb(opts?: { seed?: boolean }): Promise<{
  db: TwiggyDb;
  close: () => Promise<void>;
}> {
  const pglite = new PGlite();
  await pglite.exec(SCHEMA_DDL);
  const db = drizzlePglite(pglite, { schema });
  if (opts?.seed !== false) {
    const { seedDatasetIntoDb } = await import("./seed-lib");
    await seedDatasetIntoDb(db);
  }
  return {
    db,
    close: async () => {
      await pglite.close();
    },
  };
}
