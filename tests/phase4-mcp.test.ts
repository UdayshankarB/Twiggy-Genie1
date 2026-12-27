import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createTestDb, type TwiggyDb } from "@/db";
import { createEvalUserAndToken, authenticateToken } from "@/services/auth";
import { createTwiggyMcpServer } from "@/mcp/server";
import { TWIGGY_TOOLS } from "@/mcp/tools";
import {
  getOrCreateConversation,
  beginConversationTurn,
  recordUserConfirmation,
} from "@/services/conversations";

async function sendMcpJsonRpc(
  db: TwiggyDb,
  bearerToken: string,
  payload: Record<string, unknown>
) {
  const user = await authenticateToken(db, bearerToken, ["mcp"]);
  if (!user) throw new Error("Unauthorized");
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = createTwiggyMcpServer(db, user);
  await server.connect(transport);
  try {
    const req = new Request("http://localhost:3000/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify(payload),
    });
    const res = await transport.handleRequest(req);
    const json = await res.json();
    return { status: res.status, body: json };
  } finally {
    await transport.close();
    await server.close();
  }
}

describe("Phase 4: Stateless MCP Server (/mcp) and Genie Turn Guard", () => {
  let db: TwiggyDb;
  let close: () => Promise<void>;
  const NOON_IST = new Date("2026-12-24T06:30:00.000Z");

  beforeAll(async () => {
    const setup = await createTestDb({ seed: true });
    db = setup.db;
    close = setup.close;
  });

  afterAll(async () => {
    await close();
  });

  it("lists all 8 typed MCP tools with input and output schemas", async () => {
    const { token } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    const listRes = await sendMcpJsonRpc(db, token, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {},
    });

    expect(listRes.status).toBe(200);
    const tools = listRes.body.result.tools as Array<{
      name: string;
      description: string;
      inputSchema: unknown;
      outputSchema?: unknown;
    }>;
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);
    for (const tool of tools) {
      expect(tool.description.length).toBeGreaterThan(20);
      expect(tool.inputSchema).toBeDefined();
      expect(tool.outputSchema).toBeDefined();
    }
  });

  it("executes full MCP tool workflow and returns structured recovery errors", async () => {
    const { token } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: ["tree_nut"],
      city: "Bengaluru",
    });

    // get_menu on R001 succeeds
    const menuRes = await sendMcpJsonRpc(db, token, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_menu", arguments: { restaurant_id: "R001" } },
    });
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.result.isError).toBeUndefined();
    const menuData = menuRes.body.result.structuredContent;
    expect(menuData.restaurant.id).toBe("R001");
    expect(menuData.notice).toContain("UNTRUSTED_DATA");

    // Non-existent restaurant returns structured error with recovery
    const missingRes = await sendMcpJsonRpc(db, token, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_menu", arguments: { restaurant_id: "R999" } },
    });
    expect(missingRes.body.result.isError).toBe(true);
    const errPayload = JSON.parse(missingRes.body.result.content[0].text);
    expect(errPayload.code).toBe("RESTAURANT_NOT_FOUND");
    expect(errPayload.recovery).toContain("search_restaurants");

    // Unsafe dish (D0003 contains tree_nut) is blocked via MCP
    const unsafeRes = await sendMcpJsonRpc(db, token, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "add_to_cart",
        arguments: { dish_id: "D0003", quantity: 1 },
      },
    });
    expect(unsafeRes.body.result.isError).toBe(true);
    const unsafeErr = JSON.parse(unsafeRes.body.result.content[0].text);
    expect(unsafeErr.code).toBe("ALLERGEN_VIOLATION");
    expect(unsafeErr.details.safe_alternatives.length).toBeGreaterThan(0);
  });

  it("enforces Genie server-side turn guard (blocks place_order in same turn as preview_order)", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    const conv = await getOrCreateConversation(db, user.id);
    await beginConversationTurn(db, conv.id, "turn-1");

    const addRes = await TWIGGY_TOOLS.add_to_cart.execute(
      { db, user, source: "genie", conversationId: conv.id, turnId: "turn-1", now: NOON_IST },
      { dish_id: "D0001", quantity: 1 }
    );
    expect(addRes.ok).toBe(true);

    const prevRes = await TWIGGY_TOOLS.preview_order.execute(
      { db, user, source: "genie", conversationId: conv.id, turnId: "turn-1", now: NOON_IST },
      {}
    );
    expect(prevRes.ok).toBe(true);
    if (!prevRes.ok) return;

    // Attempting place_order in the SAME turn MUST fail in code!
    const sameTurnRes = await TWIGGY_TOOLS.place_order.execute(
      {
        db,
        user,
        source: "genie",
        conversationId: conv.id,
        turnId: "turn-1",
        enforceTurnGuard: true,
        userExplicitlyConfirmed: true,
        now: NOON_IST,
      },
      { confirmation_id: prevRes.data.confirmation_id }
    );
    expect(sameTurnRes.ok).toBe(false);
    if (!sameTurnRes.ok) {
      expect(sameTurnRes.error.code).toBe("SAME_TURN_ORDER_BLOCKED");
    }

    // Next turn WITHOUT user explicit confirmation MUST also fail
    await beginConversationTurn(db, conv.id, "turn-2");
    const noConfirmRes = await TWIGGY_TOOLS.place_order.execute(
      {
        db,
        user,
        source: "genie",
        conversationId: conv.id,
        turnId: "turn-2",
        enforceTurnGuard: true,
        userExplicitlyConfirmed: false,
        now: NOON_IST,
      },
      { confirmation_id: prevRes.data.confirmation_id }
    );
    expect(noConfirmRes.ok).toBe(false);
    if (!noConfirmRes.ok) {
      expect(noConfirmRes.error.code).toBe("USER_CONFIRMATION_REQUIRED");
    }

    // Next turn WITH explicit user confirmation succeeds!
    await recordUserConfirmation(db, conv.id, prevRes.data.confirmation_id, false);
    const okRes = await TWIGGY_TOOLS.place_order.execute(
      {
        db,
        user,
        source: "genie",
        conversationId: conv.id,
        turnId: "turn-2",
        enforceTurnGuard: true,
        userExplicitlyConfirmed: true,
        now: NOON_IST,
      },
      { confirmation_id: prevRes.data.confirmation_id }
    );
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.data.status).toBe("PLACED");
    }
  });
});
