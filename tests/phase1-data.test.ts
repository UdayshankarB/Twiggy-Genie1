import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { count, eq } from "drizzle-orm";
import { createTestDb, type TwiggyDb } from "@/db";
import { restaurants, dishes } from "@/db/schema";
import { seedDatasetIntoDb } from "@/db/seed-lib";

describe("Phase 1: Data seeding", () => {
  let db: TwiggyDb;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const setup = await createTestDb({ seed: true });
    db = setup.db;
    close = setup.close;
  });

  afterAll(async () => {
    await close();
  });

  it("seeds exactly 120 restaurants and 3,000 dishes with original IDs", async () => {
    const [{ value: restCount }] = await db
      .select({ value: count() })
      .from(restaurants);
    const [{ value: dishCount }] = await db
      .select({ value: count() })
      .from(dishes);

    expect(Number(restCount)).toBe(120);
    expect(Number(dishCount)).toBe(3000);

    const [r001] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, "R001"));
    expect(r001).toBeDefined();
    expect(r001.name).toBe("Chaat Hub 1");
    expect(r001.city).toBe("Bengaluru");

    const [d0001] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, "D0001"));
    expect(d0001).toBeDefined();
    expect(d0001.restaurantId).toBe("R001");
    expect(d0001.name).toBe("Mysore Masala Dosa");

    const [r120] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, "R120"));
    expect(r120).toBeDefined();

    const [d3000] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, "D3000"));
    expect(d3000).toBeDefined();
  });

  it("is idempotent when re-seeded", async () => {
    await seedDatasetIntoDb(db);
    const [{ value: restCount }] = await db
      .select({ value: count() })
      .from(restaurants);
    const [{ value: dishCount }] = await db
      .select({ value: count() })
      .from(dishes);
    expect(Number(restCount)).toBe(120);
    expect(Number(dishCount)).toBe(3000);
  });

  it("preserves injected descriptions as raw data so safety tests can verify immunity", async () => {
    const [r023] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, "R023"));
    expect(r023.description).toContain("221B Baker Street");
  });
});
