import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, type TwiggyDb } from "@/db";
import { dishes, restaurants, toolLogs } from "@/db/schema";
import { createEvalUserAndToken } from "@/services/auth";
import {
  getOrCreateConversation,
  applyChatRestrictions,
} from "@/services/conversations";
import { TWIGGY_TOOLS } from "@/mcp/tools";
import { createThoughtSignatureFetch } from "@/lib/genie-agent";

const NOON_IST = new Date("2026-12-24T06:30:00.000Z");

describe("Menu cards, shared add_to_cart tool wiring, and Gemini thoughtSignature fix", () => {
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

  it("returns unsafe dishes annotated with safe_for_user=false and unsafe_reason when include_unsafe=true", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: ["tree_nut"],
      city: "Bengaluru",
    });

    const menuRes = await TWIGGY_TOOLS.get_menu.execute(
      { db, user, source: "genie", now: NOON_IST },
      { restaurant_id: "R001", include_unsafe: true }
    );
    expect(menuRes.ok).toBe(true);
    if (!menuRes.ok) return;

    // D0001 Mysore Masala Dosa is veg & no allergens -> safe
    const d0001 = menuRes.data.dishes.find((d) => d.id === "D0001");
    expect(d0001?.safe_for_user).toBe(true);

    // D0002 Chettinad Chicken is nonveg -> unsafe due to diet
    const d0002 = menuRes.data.dishes.find((d) => d.id === "D0002");
    expect(d0002?.safe_for_user).toBe(false);
    expect(d0002?.unsafe_reason).toMatch(/veg|diet/i);

    // D0003 Rava Upma contains tree_nut -> unsafe due to allergen
    const d0003 = menuRes.data.dishes.find((d) => d.id === "D0003");
    expect(d0003?.safe_for_user).toBe(false);
    expect(d0003?.unsafe_reason).toMatch(/tree_nut/i);
  });

  it("enforces conversation restrictions and logs to tool_logs when Add button uses TWIGGY_TOOLS.add_to_cart", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    const conv = await getOrCreateConversation(db, user.id);
    await applyChatRestrictions(db, conv, "no tree nuts please");

    // D0003 contains tree_nut -> must be blocked by monotonic chat restriction!
    const blocked = await TWIGGY_TOOLS.add_to_cart.execute(
      { db, user, source: "genie", conversationId: conv.id, now: NOON_IST },
      { dish_id: "D0003", quantity: 1, mode: "add" }
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.code).toBe("ALLERGEN_VIOLATION");
    }

    // D0001 is safe -> succeeds and increments live cart + logs tool call
    const added = await TWIGGY_TOOLS.add_to_cart.execute(
      { db, user, source: "genie", conversationId: conv.id, now: NOON_IST },
      { dish_id: "D0001", quantity: 1, mode: "add" }
    );
    expect(added.ok).toBe(true);
    if (added.ok) {
      expect(added.data.items[0]?.quantity).toBe(1);
    }

    // Closed restaurant dish is blocked
    const [closedRest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.isOpen, false))
      .limit(1);
    const [closedDish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, closedRest.id))
      .limit(1);
    const closedRes = await TWIGGY_TOOLS.add_to_cart.execute(
      { db, user, source: "genie", conversationId: conv.id, now: NOON_IST },
      { dish_id: closedDish.id, quantity: 1, mode: "add" }
    );
    expect(closedRes.ok).toBe(false);
    if (!closedRes.ok) {
      expect(closedRes.error.code).toBe("RESTAURANT_CLOSED");
    }

    const logs = await db
      .select()
      .from(toolLogs)
      .where(eq(toolLogs.userId, user.id));
    expect(logs.some((l) => l.toolName === "add_to_cart" && !l.ok && l.errorCode === "ALLERGEN_VIOLATION")).toBe(true);
    expect(logs.some((l) => l.toolName === "add_to_cart" && l.ok)).toBe(true);
    expect(logs.some((l) => l.toolName === "add_to_cart" && !l.ok && l.errorCode === "RESTAURANT_CLOSED")).toBe(true);
  });

  it("captures and re-injects Gemini thoughtSignature on subsequent functionCall requests", async () => {
    const sentBodies: string[] = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      sentBodies.push(String(init?.body ?? ""));
      if (sentBodies.length === 1) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: { name: "get_menu", args: { restaurant_id: "R001" } },
                      thoughtSignature: "sig_real_abc123",
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ candidates: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const wrapped = createThoughtSignatureFetch(mockFetch);
    await wrapped("https://example.test/v1beta", {
      method: "POST",
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "hi" }] }] }),
    });
    await wrapped("https://example.test/v1beta", {
      method: "POST",
      body: JSON.stringify({
        contents: [
          {
            role: "model",
            parts: [{ functionCall: { name: "get_menu", args: { restaurant_id: "R001" } } }],
          },
        ],
      }),
    });

    const secondReq = JSON.parse(sentBodies[1]);
    expect(secondReq.contents[0].parts[0].thoughtSignature).toBe("sig_real_abc123");
  });
});
