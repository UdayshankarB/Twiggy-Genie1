import { count } from "drizzle-orm";
import { getDb, getDbMode } from "./index";
import { restaurants, dishes } from "./schema";
import { seedDatasetIntoDb } from "./seed-lib";

async function main() {
  const db = await getDb();
  const result = await seedDatasetIntoDb(db);
  const [{ value: restCount }] = await db
    .select({ value: count() })
    .from(restaurants);
  const [{ value: dishCount }] = await db
    .select({ value: count() })
    .from(dishes);
  console.log(
    `[seed] mode=${getDbMode()} processed=${result.restaurantsSeeded}r/${result.dishesSeeded}d db_totals=${restCount} restaurants, ${dishCount} dishes`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("[seed] failed:", err);
  process.exit(1);
});
