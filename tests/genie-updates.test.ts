import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, type TwiggyDb } from "@/db";
import { createEvalUserAndToken, updateUserProfile } from "@/services/auth";
import { getMenu, searchMatchingDishes } from "@/services/catalog";
import { addToCart } from "@/services/cart";
import { previewOrder, placeOrder, listOrders } from "@/services/orders";
import { isExplicitConfirmation } from "@/services/safety";
import { buildGenieSystemPrompt } from "@/lib/genie-agent";

const NOON_IST = new Date("2026-12-24T06:30:00.000Z");

describe("Genie updates: pagination, English-only, confirm flow, and order history isolation", () => {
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

  it("paginates getMenu 10 at a time until all dishes are shown", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    const seenIds = new Set<string>();
    let offset = 0;
    let totalMatching = 0;
    let pages = 0;

    while (true) {
      const page = await getMenu(db, user, {
        restaurant_id: "R001",
        include_unsafe: true,
        offset,
        limit: 10,
        now: NOON_IST,
      });
      pages++;
      totalMatching = page.total_matching;
      expect(page.dishes.length).toBeLessThanOrEqual(10);
      for (const d of page.dishes) seenIds.add(d.id);
      if (!page.has_more) {
        expect(page.next_offset).toBeNull();
        break;
      }
      offset = page.next_offset!;
    }

    expect(totalMatching).toBe(25);
    expect(pages).toBe(3); // 10 + 10 + 5
    expect(seenIds.size).toBe(25);
  });

  it("paginates searchMatchingDishes across all matching safe dishes (10 at a time)", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    const page1 = await searchMatchingDishes(db, user, {
      open_only: true,
      offset: 0,
      limit: 10,
      now: NOON_IST,
    });
    expect(page1.total_count).toBeGreaterThan(10);
    expect(page1.dishes.length).toBe(10);
    expect(page1.has_more).toBe(true);
    expect(page1.next_offset).toBe(10);
    for (const d of page1.dishes) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
      expect(d.accepting_orders).toBe(true);
    }

    const page2 = await searchMatchingDishes(db, user, {
      open_only: true,
      offset: 10,
      limit: 10,
      now: NOON_IST,
    });
    const page1Ids = new Set(page1.dishes.map((d) => d.id));
    expect(page2.dishes.every((d) => !page1Ids.has(d.id))).toBe(true);
  });

  it("enforces English-only responses and removes Hinglish confirmations", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    expect(user.language_preference).toBe("en");

    // language_preference is removed from ProfileUpdateSchema and always forced to "en"
    const updated = await updateUserProfile(db, user.id, {
      name: "English User",
    });
    expect(updated.language_preference).toBe("en");
    const forced = await updateUserProfile(
      db,
      user.id,
      { language_preference: "hinglish" } as unknown as Record<string, never>
    );
    expect(forced.language_preference).toBe("en");

    // Hindi confirmation words are no longer accepted
    expect(isExplicitConfirmation("haan")).toBe(false);
    expect(isExplicitConfirmation("kar do")).toBe(false);
    expect(isExplicitConfirmation("haan confirm")).toBe(false);
    // English confirmation words still work
    expect(isExplicitConfirmation("yes")).toBe(true);
    expect(isExplicitConfirmation("confirm")).toBe(true);

    const prompt = buildGenieSystemPrompt({
      user,
      effectiveDiet: "veg",
      effectiveAllergens: [],
      budgetLimit: null,
      pendingConfirmation: null,
      usualSummary: "",
      contextualHint: "lunch",
    });
    expect(prompt).toMatch(/English only/i);
    expect(prompt).not.toMatch(/Reply warmly in natural Hinglish/i);
  });

  it("returns order history newest first and strictly scoped to the logged-in user", async () => {
    const userA = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    const userB = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    // User A places two orders at different timestamps
    const t1 = new Date("2026-12-24T06:00:00.000Z");
    const t2 = new Date("2026-12-24T06:30:00.000Z");

    await addToCart(db, userA.user, { dish_id: "D0001", quantity: 1, now: t1 });
    const prev1 = await previewOrder(db, userA.user, { now: t1 });
    const ord1 = await placeOrder(db, userA.user, {
      confirmation_id: prev1.confirmation_id,
      now: t1,
    });

    await addToCart(db, userA.user, { dish_id: "D0005", quantity: 2, now: t2 });
    const prev2 = await previewOrder(db, userA.user, { now: t2 });
    const ord2 = await placeOrder(db, userA.user, {
      confirmation_id: prev2.confirmation_id,
      now: t2,
    });

    // User B places one order
    await addToCart(db, userB.user, { dish_id: "D0006", quantity: 1, now: t2 });
    const prevB = await previewOrder(db, userB.user, { now: t2 });
    const ordB = await placeOrder(db, userB.user, {
      confirmation_id: prevB.confirmation_id,
      now: t2,
    });

    const histA = await listOrders(db, userA.user, { now: t2 });
    expect(histA.length).toBe(2);
    expect(histA[0].id).toBe(ord2.id); // newest first
    expect(histA[1].id).toBe(ord1.id);
    expect(histA[0].items[0].dish_name).toBe("Idli Sambar");
    expect(histA[0].total_amount).toBeGreaterThan(0);
    expect(histA.some((o) => o.id === ordB.id)).toBe(false);

    const histB = await listOrders(db, userB.user, { now: t2 });
    expect(histB.length).toBe(1);
    expect(histB[0].id).toBe(ordB.id);
  });
});
