import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, type TwiggyDb } from "@/db";
import { createEvalUserAndToken } from "@/services/auth";
import { addToCart } from "@/services/cart";
import { previewOrder, placeOrder } from "@/services/orders";
import {
  getUserUsualOrders,
  getContextualSuggestions,
} from "@/services/preferences";
import {
  createGroupOrder,
  joinGroupOrder,
  addGroupItem,
  getGroupOrderDetails,
} from "@/services/group";

const NOON_IST = new Date("2026-12-24T06:30:00.000Z");

describe("Phase 8 extras: preferences, contextual suggestions, group order safety", () => {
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

  it("remembers 'your usual?' from completed orders while re-checking safety", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    await addToCart(db, user, { dish_id: "D0001", quantity: 2, now: NOON_IST });
    const prev = await previewOrder(db, user, { now: NOON_IST });
    await placeOrder(db, user, {
      confirmation_id: prev.confirmation_id,
      now: NOON_IST,
    });

    const usuals = await getUserUsualOrders(db, user);
    expect(usuals.length).toBe(1);
    expect(usuals[0].dish_id).toBe("D0001");
    expect(usuals[0].order_count).toBe(2);
  });

  it("returns IST time-of-day and weather suggestions", () => {
    const lunch = getContextualSuggestions({ now: NOON_IST, weather: "rainy" });
    expect(lunch.meal_slot).toBe("lunch");
    expect(lunch.suggestion_note.toLowerCase()).toContain("rainy");
  });

  it("enforces combined strictest diet and union of allergens across group participants", async () => {
    const { user: host } = await createEvalUserAndToken(db, {
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    const group = await createGroupOrder(db, host, { title: "Team Lunch" });
    expect(group.combined_diet).toBe("nonveg");

    // Host adds D0001 (Mysore Masala Dosa, veg, jain_friendly=false, allergens=[])
    await addGroupItem(db, group.code, {
      participant_id: group.participants[0].id,
      dish_id: "D0001",
      quantity: 1,
      now: NOON_IST,
    });

    // A Jain friend with peanut + tree_nut allergy joins -> auto-removes non-Jain D0001!
    const joined = await joinGroupOrder(db, group.code, {
      name: "Meera",
      diet: "jain",
      allergens: ["peanut", "tree_nut"],
    });
    expect(joined.combined_diet).toBe("jain");
    expect(joined.combined_allergens).toEqual(["peanut", "tree_nut"]);
    expect(joined.warnings.length).toBe(1);
    expect(joined.items.length).toBe(0);

    // Trying to add D0003 (jain_friendly=true, BUT contains tree_nut) MUST be blocked!
    await expect(
      addGroupItem(db, group.code, {
        participant_id: joined.participant_id,
        dish_id: "D0003",
        quantity: 1,
        now: NOON_IST,
      })
    ).rejects.toMatchObject({ code: "ALLERGEN_VIOLATION" });

    // Adding D0005 (Idli Sambar: veg, jain_friendly=true, allergens=[]) succeeds!
    const updated = await addGroupItem(db, group.code, {
      participant_id: joined.participant_id,
      dish_id: "D0005",
      quantity: 2,
      now: NOON_IST,
    });
    expect(updated.items.length).toBe(1);
    expect(updated.items[0].dish_id).toBe("D0005");

    const loaded = await getGroupOrderDetails(db, group.code);
    expect(loaded.combined_diet).toBe("jain");
  });
});
