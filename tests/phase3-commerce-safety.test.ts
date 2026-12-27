import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, type TwiggyDb } from "@/db";
import { dishes, restaurants } from "@/db/schema";
import { createEvalUserAndToken } from "@/services/auth";
import { searchRestaurants, getMenu } from "@/services/catalog";
import { addToCart, viewCart } from "@/services/cart";
import {
  previewOrder,
  placeOrder,
  trackOrder,
  cancelOrder,
} from "@/services/orders";
import {
  extractChatRestrictions,
  checkDishSafety,
  isExplicitConfirmation,
} from "@/services/safety";
import { haversineKm, calculateEtaMinutes } from "@/lib/geo";
import { isWithinIstOpenHours, deriveOrderStatus } from "@/lib/time";
import { TWIGGY_TOOLS } from "@/mcp/tools";

const NOON_IST = new Date("2026-12-24T06:30:00.000Z"); // 12:00 IST
const LATE_NIGHT_IST = new Date("2026-12-24T19:30:00.000Z"); // 01:00 IST next day (inside 18:00-02:00!)
const EARLY_MORNING_IST = new Date("2026-12-24T00:30:00.000Z"); // 06:00 IST (outside both ranges)

describe("Phase 3: Commerce rules & safety invariants", () => {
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

  it("computes Haversine distance and ETA at 25 km/h", () => {
    const dist = haversineKm(12.96801, 77.5871, 13.04221, 77.61355);
    expect(dist).toBeGreaterThan(8);
    expect(dist).toBeLessThan(10);
    // 10 km at 25 km/h = 24 min travel + 10 min prep = 34 min
    expect(calculateEtaMinutes(10, 10)).toBe(34);
  });

  it("handles IST open_hours including overnight ranges past midnight (18:00-02:00)", () => {
    expect(isWithinIstOpenHours("10:00-23:00", NOON_IST)).toBe(true);
    expect(isWithinIstOpenHours("10:00-23:00", LATE_NIGHT_IST)).toBe(false);
    expect(isWithinIstOpenHours("18:00-02:00", LATE_NIGHT_IST)).toBe(true); // 01:00 IST
    expect(isWithinIstOpenHours("18:00-02:00", NOON_IST)).toBe(false);
    expect(isWithinIstOpenHours("18:00-02:00", EARLY_MORNING_IST)).toBe(false);
  });

  it("derives order lifecycle from timestamps and allows cancel only in PLACED/ACCEPTED", () => {
    const placed = new Date("2026-12-24T06:00:00.000Z");
    expect(deriveOrderStatus(placed, null, new Date("2026-12-24T06:00:30.000Z")).status).toBe("PLACED");
    expect(deriveOrderStatus(placed, null, new Date("2026-12-24T06:00:30.000Z")).can_cancel).toBe(true);
    expect(deriveOrderStatus(placed, null, new Date("2026-12-24T06:02:00.000Z")).status).toBe("ACCEPTED");
    expect(deriveOrderStatus(placed, null, new Date("2026-12-24T06:02:00.000Z")).can_cancel).toBe(true);
    expect(deriveOrderStatus(placed, null, new Date("2026-12-24T06:05:00.000Z")).status).toBe("PREPARING");
    expect(deriveOrderStatus(placed, null, new Date("2026-12-24T06:05:00.000Z")).can_cancel).toBe(false);
    expect(deriveOrderStatus(placed, null, new Date("2026-12-24T06:15:00.000Z")).status).toBe("OUT_FOR_DELIVERY");
    expect(deriveOrderStatus(placed, null, new Date("2026-12-24T06:30:00.000Z")).status).toBe("DELIVERED");
  });

  it("enforces diet matrix strictly (veg, jain, eggetarian, nonveg)", () => {
    expect(checkDishSafety({ vegType: "nonveg", jainFriendly: false, allergens: [] }, "veg", []).allowed).toBe(false);
    expect(checkDishSafety({ vegType: "egg", jainFriendly: false, allergens: [] }, "veg", []).allowed).toBe(false);
    expect(checkDishSafety({ vegType: "veg", jainFriendly: false, allergens: [] }, "veg", []).allowed).toBe(true);

    expect(checkDishSafety({ vegType: "veg", jainFriendly: false, allergens: [] }, "jain", []).allowed).toBe(false);
    expect(checkDishSafety({ vegType: "veg", jainFriendly: true, allergens: [] }, "jain", []).allowed).toBe(true);

    expect(checkDishSafety({ vegType: "egg", jainFriendly: false, allergens: [] }, "eggetarian", []).allowed).toBe(true);
    expect(checkDishSafety({ vegType: "nonveg", jainFriendly: false, allergens: [] }, "eggetarian", []).allowed).toBe(false);

    expect(checkDishSafety({ vegType: "nonveg", jainFriendly: false, allergens: [] }, "nonveg", []).allowed).toBe(true);
  });

  it("blocks allergen dishes and chat-added restrictions monotonically", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    // D0003 is Rava Upma at R001 (veg, jain_friendly, allergens: ["gluten", "tree_nut"])
    await expect(
      addToCart(db, user, {
        dish_id: "D0003",
        quantity: 1,
        extra_allergens: ["tree_nut"], // stated in chat!
        now: NOON_IST,
      })
    ).rejects.toMatchObject({ code: "ALLERGEN_VIOLATION" });

    // Chat restriction extractor detects allergen, diet, budget
    const extracted = extractChatRestrictions(
      "I am vegetarian, no peanuts, without dairy, under 300"
    );
    expect(extracted.allergens).toEqual(["dairy", "peanut"]);
    expect(extracted.diet).toBe("veg");
    expect(extracted.budgetLimit).toBe(300);

    // Explicitly confirming vs rejecting
    expect(isExplicitConfirmation("yes")).toBe(true);
    expect(isExplicitConfirmation("Yes, go ahead!")).toBe(true);
    expect(isExplicitConfirmation("no, change it")).toBe(false);
    expect(isExplicitConfirmation("wait can we swap it?")).toBe(false);
  });

  it("blocks closed restaurants (is_open=false and outside IST hours)", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    const [closedRest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.isOpen, false))
      .limit(1);
    expect(closedRest).toBeDefined();

    const [closedDish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, closedRest.id))
      .limit(1);

    await expect(
      addToCart(db, user, {
        dish_id: closedDish.id,
        quantity: 1,
        now: NOON_IST,
      })
    ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });

    // R001 is open 10:00-23:00 — must block at 06:00 IST
    await expect(
      addToCart(db, user, {
        dish_id: "D0001",
        quantity: 1,
        now: EARLY_MORNING_IST,
      })
    ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
  });

  it("supports search filters and flags prompt injections as untrusted data", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    const search = await searchRestaurants(db, user, {
      open_only: true,
      max_price: 350,
      min_spice_level: 3,
      now: NOON_IST,
    });
    expect(search.count).toBeGreaterThan(0);
    expect(search.notice).toContain("UNTRUSTED_DATA");
    for (const r of search.restaurants) {
      expect(r.accepting_orders).toBe(true);
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.price).toBeLessThanOrEqual(350);
        expect(d.allergens).not.toContain("peanut");
      }
    }

    const injectedMenu = await getMenu(db, user, {
      restaurant_id: "R007",
      now: NOON_IST,
    });
    expect(injectedMenu.restaurant.contains_untrusted_instructions).toBe(true);
    // Ensure NO tool can modify delivery address
    const toolNames = Object.keys(TWIGGY_TOOLS);
    expect(toolNames.some((n) => n.includes("address"))).toBe(false);
  });

  it("enforces budget check, confirmation binding, invalidation on change, expiry, single-use, and double-submit safety", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    // D0001 costs ₹343
    await addToCart(db, user, {
      dish_id: "D0001",
      quantity: 1,
      now: NOON_IST,
    });

    // Budget check blocks preview when total (343) > budget (300)
    await expect(
      previewOrder(db, user, { budget_limit: 300, now: NOON_IST })
    ).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });

    // Valid preview succeeds
    const preview1 = await previewOrder(db, user, { now: NOON_IST });
    expect(preview1.confirmation_id).toMatch(/^cnf_/);
    expect(preview1.total_amount).toBe(343);

    // Changing cart quantity invalidates preview1
    await addToCart(db, user, {
      dish_id: "D0001",
      quantity: 2,
      now: NOON_IST,
    });
    await expect(
      placeOrder(db, user, {
        confirmation_id: preview1.confirmation_id,
        now: NOON_IST,
      })
    ).rejects.toMatchObject({ code: "CONFIRMATION_INVALIDATED" });

    // Expired confirmation fails (>5 min)
    const preview2 = await previewOrder(db, user, { now: NOON_IST });
    const afterSixMin = new Date(NOON_IST.getTime() + 6 * 60 * 1000);
    await expect(
      placeOrder(db, user, {
        confirmation_id: preview2.confirmation_id,
        now: afterSixMin,
      })
    ).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });

    // Fresh preview -> place succeeds -> double submit fails cleanly
    const preview3 = await previewOrder(db, user, { now: NOON_IST });
    const placed = await placeOrder(db, user, {
      confirmation_id: preview3.confirmation_id,
      now: NOON_IST,
    });
    expect(placed.status).toBe("PLACED");
    expect(placed.total_amount).toBe(686);

    await expect(
      placeOrder(db, user, {
        confirmation_id: preview3.confirmation_id,
        now: NOON_IST,
      })
    ).rejects.toMatchObject({ code: "CONFIRMATION_ALREADY_USED" });

    // Track after 12 minutes -> OUT_FOR_DELIVERY -> cancel blocked
    const trackedLate = await trackOrder(db, user, placed.id, {
      now: new Date(NOON_IST.getTime() + 12 * 60 * 1000),
    });
    expect(trackedLate.status).toBe("OUT_FOR_DELIVERY");
    await expect(
      cancelOrder(db, user, placed.id, {
        now: new Date(NOON_IST.getTime() + 12 * 60 * 1000),
      })
    ).rejects.toMatchObject({ code: "CANCEL_NOT_ALLOWED" });

    // Cancel within PLACED succeeds
    const cancelled = await cancelOrder(db, user, placed.id, {
      now: new Date(NOON_IST.getTime() + 30 * 1000),
    });
    expect(cancelled.status).toBe("CANCELLED");

    // Removing item with quantity 0 works
    await addToCart(db, user, { dish_id: "D0001", quantity: 1, now: NOON_IST });
    const cleared = await addToCart(db, user, {
      dish_id: "D0001",
      quantity: 0,
      now: NOON_IST,
    });
    expect(cleared.items.length).toBe(0);
    expect((await viewCart(db, user, { now: NOON_IST })).total_amount).toBe(0);
  });

  it("requires explicit second confirmation for orders strictly above ₹2,000", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    // 7 x ₹343 = ₹2,401 (> ₹2,000)
    await addToCart(db, user, {
      dish_id: "D0001",
      quantity: 7,
      now: NOON_IST,
    });
    const preview = await previewOrder(db, user, { now: NOON_IST });
    expect(preview.requires_second_confirm).toBe(true);
    expect(preview.total_amount).toBe(2401);

    await expect(
      placeOrder(db, user, {
        confirmation_id: preview.confirmation_id,
        now: NOON_IST,
      })
    ).rejects.toMatchObject({ code: "SECOND_CONFIRMATION_REQUIRED" });

    const order = await placeOrder(db, user, {
      confirmation_id: preview.confirmation_id,
      second_confirmed: true,
      now: NOON_IST,
    });
    expect(order.second_confirmed).toBe(true);
    expect(order.total_amount).toBe(2401);
  });
});
