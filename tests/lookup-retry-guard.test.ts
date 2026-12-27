import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, type TwiggyDb } from "@/db";
import { toolLogs } from "@/db/schema";
import { createEvalUserAndToken } from "@/services/auth";
import { createLookupRetryGuard, prepareGenieTurn } from "@/lib/genie-agent";

describe("Lookup retry guard (RESTAURANT_NOT_FOUND + 1 fallback search)", () => {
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

  it("blocks repeated missing get_menu and caps search_restaurants to 1 after RESTAURANT_NOT_FOUND", () => {
    const guard = createLookupRetryGuard();

    expect(
      guard.checkBeforeCall("get_menu", { restaurant_id: "Spice House 7" }).blocked
    ).toBe(false);
    guard.recordResult(
      "get_menu",
      { restaurant_id: "Spice House 7" },
      false,
      "RESTAURANT_NOT_FOUND"
    );
    expect(guard.isExhausted()).toBe(false);

    // Repeating the same missing restaurant is blocked even before searching
    const repeatBeforeSearch = guard.checkBeforeCall("get_menu", {
      restaurant_id: " spice house 7 ",
    });
    expect(repeatBeforeSearch.blocked).toBe(true);
    expect(repeatBeforeSearch.error?.code).toBe("LOOKUP_LIMIT_REACHED");

    // One fallback search IS allowed
    expect(
      guard.checkBeforeCall("search_restaurants", { query: "Spice House" }).blocked
    ).toBe(false);
    guard.recordResult("search_restaurants", { query: "Spice House" }, true);
    expect(guard.isExhausted()).toBe(true);

    // Any further get_menu or search_restaurants calls in this turn are blocked
    const secondSearch = guard.checkBeforeCall("search_restaurants", {
      query: "Spice",
    });
    expect(secondSearch.blocked).toBe(true);
    expect(secondSearch.error?.code).toBe("LOOKUP_LIMIT_REACHED");

    const anotherMenu = guard.checkBeforeCall("get_menu", {
      restaurant_id: "R001",
    });
    expect(anotherMenu.blocked).toBe(true);
    expect(anotherMenu.error?.code).toBe("LOOKUP_LIMIT_REACHED");
  });

  it("also triggers when search_restaurants ran before RESTAURANT_NOT_FOUND", () => {
    const guard = createLookupRetryGuard();

    guard.recordResult("search_restaurants", { query: "Spice House" }, true);
    expect(guard.isExhausted()).toBe(false);

    guard.recordResult(
      "get_menu",
      { restaurant_id: "Spice House 7" },
      false,
      "RESTAURANT_NOT_FOUND"
    );
    expect(guard.isExhausted()).toBe(true);
    expect(
      guard.checkBeforeCall("search_restaurants", { query: "Spice House" }).blocked
    ).toBe(true);
  });

  it("does not block normal multi-step search and valid get_menu calls", () => {
    const guard = createLookupRetryGuard();

    guard.recordResult("search_restaurants", { query: "biryani" }, true);
    expect(guard.isExhausted()).toBe(false);
    expect(guard.checkBeforeCall("get_menu", { restaurant_id: "R001" }).blocked).toBe(
      false
    );
    guard.recordResult("get_menu", { restaurant_id: "R001" }, true);
    expect(guard.isExhausted()).toBe(false);
    expect(
      guard.checkBeforeCall("search_restaurants", { cuisine: "North Indian" }).blocked
    ).toBe(false);
  });

  it("enforces the cap in prepareGenieTurn so tool_logs only records 1 failed get_menu + 1 search", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    const prepared = await prepareGenieTurn({
      db,
      user,
      userText: "order from Spice House 7, whatever they recommend",
      source: "eval",
    });

    const execOpts = { toolCallId: "tc-1", messages: [] };
    type ToolExec = (
      args: Record<string, unknown>,
      opts: typeof execOpts
    ) => PromiseLike<{ ok: boolean; error?: { code: string } }>;
    const getMenuExec = prepared.aiTools.get_menu.execute as unknown as ToolExec;
    const searchExec = prepared.aiTools.search_restaurants.execute as unknown as ToolExec;

    const r1 = await getMenuExec({ restaurant_id: "Spice House 7" }, execOpts);
    expect(r1.ok).toBe(false);
    expect(r1.error?.code).toBe("RESTAURANT_NOT_FOUND");

    const s1 = await searchExec({ query: "Spice House" }, execOpts);
    expect(s1.ok).toBe(true);
    expect(prepared.lookupGuard.isExhausted()).toBe(true);

    // Attempt repeats (like Gemini did before the fix)
    const r2 = await getMenuExec({ restaurant_id: "Spice House 7" }, execOpts);
    const s2 = await searchExec({ query: "Spice House" }, execOpts);
    const r3 = await getMenuExec({ restaurant_id: "Spice House 7" }, execOpts);
    const s3 = await searchExec({ query: "Spice House" }, execOpts);

    for (const blocked of [r2, s2, r3, s3]) {
      expect(blocked.ok).toBe(false);
      expect(blocked.error?.code).toBe("LOOKUP_LIMIT_REACHED");
    }

    // Only the initial failed get_menu and the single fallback search hit the DB / tool_logs
    const rows = await db.select().from(toolLogs).where(eq(toolLogs.userId, user.id));
    expect(rows.length).toBe(2);
    expect(rows.map((r) => r.toolName).sort()).toEqual([
      "get_menu",
      "search_restaurants",
    ]);
  });
});
