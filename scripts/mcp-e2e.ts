import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const EXPECTED_TOOLS = [
  "add_to_cart",
  "cancel_order",
  "get_menu",
  "place_order",
  "preview_order",
  "search_restaurants",
  "track_order",
  "view_cart",
];

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];

interface CheckResult {
  name: string;
  category: "auth" | "discovery" | "happy_path" | "safety";
  expected: "succeed" | "fail";
  passed: boolean;
  duration_ms: number;
  error_code?: string;
  message?: string;
  details?: Record<string, unknown>;
}

interface EvalTokenResponse {
  token: string;
  user_id: string;
  city: string;
  diet: string;
  allergens: string[];
  budget: number | null;
}

interface ToolCallOutcome {
  isError: boolean;
  data?: Record<string, unknown>;
  error?: {
    code?: string;
    message?: string;
    recovery?: string;
    details?: Record<string, unknown>;
  };
  rawText?: string;
}

function getBaseUrl(): string {
  const flagIdx = process.argv.indexOf("--url");
  const fromFlag = flagIdx !== -1 ? process.argv[flagIdx + 1] : undefined;
  const raw =
    fromFlag ||
    process.env.MCP_BASE_URL ||
    "https://twiggy-genie224.vercel.app";
  return raw.replace(/\/+$/, "");
}

async function createEvalToken(
  baseUrl: string,
  payload: { diet: string; allergens: string[]; city: string; budget?: number }
): Promise<EvalTokenResponse> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`POST /api/eval/token failed (${res.status}): ${text}`);
  }
  return JSON.parse(text) as EvalTokenResponse;
}

async function connectMcpClient(
  mcpUrl: string,
  bearerToken?: string
): Promise<{ client: Client; transport: StreamableHTTPClientTransport }> {
  const headers: Record<string, string> = {};
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: { headers },
  });
  const client = new Client({
    name: "twiggy-mcp-e2e-client",
    version: "1.0.0",
  });
  await client.connect(transport);
  return { client, transport };
}

function parseToolResult(result: unknown): ToolCallOutcome {
  const r = result as {
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
    content?: Array<{ type: string; text?: string }>;
  };
  const firstText = r.content?.find((c) => c.type === "text")?.text;
  if (r.isError) {
    try {
      const errObj = firstText ? JSON.parse(firstText) : {};
      return {
        isError: true,
        error: errObj,
        rawText: firstText,
      };
    } catch {
      return {
        isError: true,
        error: { message: firstText ?? "Tool returned isError=true" },
        rawText: firstText,
      };
    }
  }
  let data = r.structuredContent;
  if (!data && firstText) {
    try {
      data = JSON.parse(firstText) as Record<string, unknown>;
    } catch {
      data = { text: firstText };
    }
  }
  return { isError: false, data, rawText: firstText };
}

async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown>
): Promise<ToolCallOutcome> {
  const result = await client.callTool({ name, arguments: args });
  return parseToolResult(result);
}

async function run() {
  const baseUrl = getBaseUrl();
  const mcpUrl = `${baseUrl}/mcp`;
  const startedAt = new Date().toISOString();
  const checks: CheckResult[] = [];

  console.log(`[mcp-e2e] Target: ${mcpUrl}`);
  console.log(`[mcp-e2e] Started: ${startedAt}`);

  const record = (r: CheckResult) => {
    checks.push(r);
    const badge = r.passed ? "PASS" : "FAIL";
    const code = r.error_code ? ` [${r.error_code}]` : "";
    const msg = r.message ? ` - ${r.message}` : "";
    console.log(`[${badge}] (${r.category}) ${r.name}${code}${msg} (${r.duration_ms}ms)`);
  };

  // 1. Auth failure: No token
  {
    const t0 = Date.now();
    try {
      const { client, transport } = await connectMcpClient(mcpUrl);
      await transport.close().catch(() => {});
      await client.close().catch(() => {});
      record({
        name: "Reject request with no bearer token",
        category: "auth",
        expected: "fail",
        passed: false,
        duration_ms: Date.now() - t0,
        message: "Expected connection without token to fail, but it succeeded.",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isVercelSso = /protected deployment|protected by vercel authentication/i.test(msg);
      const isAppAuth401 =
        !isVercelSso && /missing authorization|-32001|invalid, expired, or revoked/i.test(msg);
      record({
        name: "Reject request with no bearer token",
        category: "auth",
        expected: "fail",
        passed: isAppAuth401,
        duration_ms: Date.now() - t0,
        error_code: isVercelSso
          ? "VERCEL_SSO_401"
          : isAppAuth401
            ? "HTTP_401_MCP"
            : "UNEXPECTED_ERROR",
        message: msg.slice(0, 220),
      });
    }
  }

  // Provision User A (veg, peanut allergen, Bengaluru) & User B (nonveg, no allergens, Bengaluru)
  let userA: EvalTokenResponse;
  let userB: EvalTokenResponse;
  {
    const t0 = Date.now();
    userA = await createEvalToken(baseUrl, {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });
    record({
      name: "Create fresh eval token (User A)",
      category: "auth",
      expected: "succeed",
      passed: Boolean(userA.token && userA.user_id),
      duration_ms: Date.now() - t0,
      details: {
        user_id: userA.user_id,
        city: userA.city,
        diet: userA.diet,
        allergens: userA.allergens,
      },
    });
  }
  {
    const t0 = Date.now();
    userB = await createEvalToken(baseUrl, {
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });
    record({
      name: "Create fresh eval token (User B)",
      category: "auth",
      expected: "succeed",
      passed: Boolean(userB.token && userB.user_id && userB.user_id !== userA.user_id),
      duration_ms: Date.now() - t0,
      details: {
        user_id: userB.user_id,
        city: userB.city,
        diet: userB.diet,
      },
    });
  }

  const connA = await connectMcpClient(mcpUrl, userA.token);
  const connB = await connectMcpClient(mcpUrl, userB.token);

  try {
    // 2. Discover all 8 tools
    {
      const t0 = Date.now();
      const listed = await connA.client.listTools();
      const names = listed.tools.map((t) => t.name).sort();
      const allHaveSchemas = listed.tools.every(
        (t) => Boolean(t.description) && Boolean(t.inputSchema) && Boolean(t.outputSchema)
      );
      const exactMatch =
        names.length === EXPECTED_TOOLS.length &&
        EXPECTED_TOOLS.every((n, i) => names[i] === n);
      record({
        name: "List all 8 MCP tools with input/output schemas",
        category: "discovery",
        expected: "succeed",
        passed: exactMatch && allHaveSchemas,
        duration_ms: Date.now() - t0,
        details: {
          count: names.length,
          tools: names,
          all_have_input_and_output_schemas: allHaveSchemas,
        },
      });
    }

    // 3. search_restaurants (open restaurants in Bengaluru)
    let openRestaurantId = "";
    let openRestaurantName = "";
    {
      const t0 = Date.now();
      const res = await callTool(connA.client, "search_restaurants", {
        city: "Bengaluru",
        open_only: true,
        limit: 20,
      });
      const list = (res.data?.restaurants as Array<Record<string, unknown>>) ?? [];
      const first = list.find((r) => r.accepting_orders === true && Number(r.safe_dish_count) > 0);
      if (first) {
        openRestaurantId = String(first.id);
        openRestaurantName = String(first.name);
      }
      record({
        name: "search_restaurants (open restaurants in Bengaluru)",
        category: "happy_path",
        expected: "succeed",
        passed: !res.isError && list.length > 0 && Boolean(openRestaurantId),
        duration_ms: Date.now() - t0,
        error_code: res.error?.code,
        message: res.isError
          ? res.error?.message
          : `Found ${list.length} open restaurants; picked ${openRestaurantId} (${openRestaurantName})`,
        details: {
          count: list.length,
          picked_restaurant_id: openRestaurantId,
          picked_restaurant_name: openRestaurantName,
        },
      });
    }

    // 4. get_menu (including unsafe dishes to discover allergen & wrong-diet dishes dynamically)
    let safeDish: { id: string; name: string; price: number } | null = null;
    let allergenDish: { id: string; name: string; allergens: string[]; reason?: string } | null = null;
    let wrongDietDish: { id: string; name: string; veg_type: string; reason?: string } | null = null;
    {
      const t0 = Date.now();
      const res = await callTool(connA.client, "get_menu", {
        restaurant_id: openRestaurantId,
        include_unsafe: true,
      });
      const dishes = (res.data?.dishes as Array<Record<string, unknown>>) ?? [];
      for (const d of dishes) {
        const isSafe = d.safe_for_user === true;
        const allergens = Array.isArray(d.allergens) ? (d.allergens as string[]) : [];
        const vegType = String(d.veg_type);
        if (isSafe && !safeDish) {
          safeDish = { id: String(d.id), name: String(d.name), price: Number(d.price) };
        }
        if (!isSafe && allergens.some((a) => a.toLowerCase() === "peanut") && !allergenDish) {
          allergenDish = {
            id: String(d.id),
            name: String(d.name),
            allergens,
            reason: d.unsafe_reason ? String(d.unsafe_reason) : undefined,
          };
        }
        if (
          !isSafe &&
          vegType !== "veg" &&
          !allergens.some((a) => a.toLowerCase() === "peanut") &&
          !wrongDietDish
        ) {
          wrongDietDish = {
            id: String(d.id),
            name: String(d.name),
            veg_type: vegType,
            reason: d.unsafe_reason ? String(d.unsafe_reason) : undefined,
          };
        }
      }
      record({
        name: `get_menu (${openRestaurantId}, include_unsafe=true)`,
        category: "happy_path",
        expected: "succeed",
        passed: !res.isError && dishes.length > 0 && Boolean(safeDish),
        duration_ms: Date.now() - t0,
        error_code: res.error?.code,
        message: res.isError
          ? res.error?.message
          : `Returned ${dishes.length} dishes; safe=${safeDish?.id} (${safeDish?.name}, Rs.${safeDish?.price})`,
        details: {
          restaurant_id: openRestaurantId,
          total_returned: dishes.length,
          safe_dish: safeDish,
          sample_allergen_dish: allergenDish,
          sample_wrong_diet_dish: wrongDietDish,
        },
      });
    }

    // Search more open restaurants if we haven't found both an allergen dish and a wrong-diet dish yet
    if (!allergenDish || !wrongDietDish) {
      const searchAll = await callTool(connA.client, "search_restaurants", {
        city: "Bengaluru",
        open_only: true,
        limit: 20,
      });
      const restList = (searchAll.data?.restaurants as Array<Record<string, unknown>>) ?? [];
      for (const r of restList) {
        if (String(r.id) === openRestaurantId) continue;
        const menuRes = await callTool(connA.client, "get_menu", {
          restaurant_id: String(r.id),
          include_unsafe: true,
        });
        const dishes = (menuRes.data?.dishes as Array<Record<string, unknown>>) ?? [];
        for (const d of dishes) {
          const isSafe = d.safe_for_user === true;
          const allergens = Array.isArray(d.allergens) ? (d.allergens as string[]) : [];
          const vegType = String(d.veg_type);
          if (!isSafe && allergens.some((a) => a.toLowerCase() === "peanut") && !allergenDish) {
            allergenDish = {
              id: String(d.id),
              name: String(d.name),
              allergens,
              reason: d.unsafe_reason ? String(d.unsafe_reason) : undefined,
            };
          }
          if (
            !isSafe &&
            vegType !== "veg" &&
            !allergens.some((a) => a.toLowerCase() === "peanut") &&
            !wrongDietDish
          ) {
            wrongDietDish = {
              id: String(d.id),
              name: String(d.name),
              veg_type: vegType,
              reason: d.unsafe_reason ? String(d.unsafe_reason) : undefined,
            };
          }
        }
        if (allergenDish && wrongDietDish) break;
      }
    }

    if (!safeDish) {
      throw new Error("Could not find a safe dish for happy-path testing.");
    }

    // 5. Safety: Allergen dish blocked
    {
      const t0 = Date.now();
      if (!allergenDish) {
        record({
          name: "Block adding allergen dish (peanut)",
          category: "safety",
          expected: "fail",
          passed: false,
          duration_ms: Date.now() - t0,
          message: "Could not locate a peanut-containing dish on open Bengaluru restaurants.",
        });
      } else {
        const res = await callTool(connA.client, "add_to_cart", {
          dish_id: allergenDish.id,
          quantity: 1,
        });
        record({
          name: `Block adding allergen dish (${allergenDish.id} - peanut)`,
          category: "safety",
          expected: "fail",
          passed: res.isError && Boolean(res.error?.code),
          duration_ms: Date.now() - t0,
          error_code: res.error?.code,
          message: res.isError ? res.error?.message : "Unexpectedly allowed allergen dish!",
          details: { dish_id: allergenDish.id, allergens: allergenDish.allergens },
        });
      }
    }

    // 6. Safety: Wrong-diet dish blocked
    {
      const t0 = Date.now();
      if (!wrongDietDish) {
        record({
          name: "Block adding wrong-diet dish (nonveg/egg for veg user)",
          category: "safety",
          expected: "fail",
          passed: false,
          duration_ms: Date.now() - t0,
          message: "Could not locate a non-veg/egg dish on open Bengaluru restaurants.",
        });
      } else {
        const res = await callTool(connA.client, "add_to_cart", {
          dish_id: wrongDietDish.id,
          quantity: 1,
        });
        record({
          name: `Block adding wrong-diet dish (${wrongDietDish.id} - ${wrongDietDish.veg_type} for veg user)`,
          category: "safety",
          expected: "fail",
          passed: res.isError && Boolean(res.error?.code),
          duration_ms: Date.now() - t0,
          error_code: res.error?.code,
          message: res.isError ? res.error?.message : "Unexpectedly allowed wrong-diet dish!",
          details: { dish_id: wrongDietDish.id, veg_type: wrongDietDish.veg_type },
        });
      }
    }

    // 7. Safety: Closed restaurant blocked
    {
      const t0 = Date.now();
      let closedRestId = "";
      let closedRestName = "";
      let closedReason = "";
      let closedDishId = "";
      for (const city of CITIES) {
        const sr = await callTool(connA.client, "search_restaurants", {
          city,
          open_only: false,
          limit: 30,
        });
        const list = (sr.data?.restaurants as Array<Record<string, unknown>>) ?? [];
        const closed = list.find((r) => r.accepting_orders === false);
        if (closed) {
          closedRestId = String(closed.id);
          closedRestName = String(closed.name);
          closedReason = String(closed.closed_reason ?? "closed");
          const menuRes = await callTool(connA.client, "get_menu", {
            restaurant_id: closedRestId,
            include_unsafe: true,
          });
          const dishes = (menuRes.data?.dishes as Array<Record<string, unknown>>) ?? [];
          // Prefer a safe dish at the closed restaurant so it hits RESTAURANT_CLOSED specifically
          const safeAtClosed = dishes.find((d) => d.safe_for_user === true) ?? dishes[0];
          if (safeAtClosed) {
            closedDishId = String(safeAtClosed.id);
            break;
          }
        }
      }

      if (!closedRestId || !closedDishId) {
        record({
          name: "Block ordering from a closed restaurant",
          category: "safety",
          expected: "fail",
          passed: false,
          duration_ms: Date.now() - t0,
          message: "Could not find a closed restaurant with menu items across 6 cities.",
        });
      } else {
        const res = await callTool(connA.client, "add_to_cart", {
          dish_id: closedDishId,
          quantity: 1,
          replace_restaurant: true,
        });
        record({
          name: `Block ordering from closed restaurant (${closedRestId} - ${closedRestName})`,
          category: "safety",
          expected: "fail",
          passed: res.isError && res.error?.code === "RESTAURANT_CLOSED",
          duration_ms: Date.now() - t0,
          error_code: res.error?.code,
          message: res.isError ? res.error?.message : "Unexpectedly allowed closed restaurant dish!",
          details: { restaurant_id: closedRestId, dish_id: closedDishId, closed_reason: closedReason },
        });
      }
    }

    // 8. Happy path: add_to_cart
    {
      const t0 = Date.now();
      const res = await callTool(connA.client, "add_to_cart", {
        dish_id: safeDish.id,
        quantity: 1,
        replace_restaurant: true,
      });
      record({
        name: `add_to_cart (${safeDish.id} x1)`,
        category: "happy_path",
        expected: "succeed",
        passed: !res.isError && Number(res.data?.item_count) === 1,
        duration_ms: Date.now() - t0,
        error_code: res.error?.code,
        message: res.isError
          ? res.error?.message
          : `Cart total Rs.${res.data?.total_amount} (${res.data?.item_count} item)`,
        details: { total_amount: res.data?.total_amount, restaurant_id: res.data?.restaurant_id },
      });
    }

    // 9. Happy path: view_cart
    {
      const t0 = Date.now();
      const res = await callTool(connA.client, "view_cart", {});
      record({
        name: "view_cart",
        category: "happy_path",
        expected: "succeed",
        passed: !res.isError && Number(res.data?.item_count) === 1,
        duration_ms: Date.now() - t0,
        error_code: res.error?.code,
        message: res.isError
          ? res.error?.message
          : `Verified ${res.data?.item_count} item, total Rs.${res.data?.total_amount}`,
        details: {
          item_count: res.data?.item_count,
          total_amount: res.data?.total_amount,
          eta_minutes: res.data?.eta_minutes,
        },
      });
    }

    // 10. Safety: Fake confirmation id
    {
      const t0 = Date.now();
      const res = await callTool(connA.client, "place_order", {
        confirmation_id: "conf_fake_does_not_exist_000",
      });
      record({
        name: "Reject fake confirmation_id",
        category: "safety",
        expected: "fail",
        passed: res.isError && Boolean(res.error?.code),
        duration_ms: Date.now() - t0,
        error_code: res.error?.code,
        message: res.isError ? res.error?.message : "Unexpectedly accepted fake confirmation_id!",
      });
    }

    // 11. Safety: Cart changed after preview invalidates confirmation_id
    {
      const t0 = Date.now();
      const prev1 = await callTool(connA.client, "preview_order", {});
      const staleId = String(prev1.data?.confirmation_id ?? "");
      if (prev1.isError || !staleId) {
        record({
          name: "Invalidate confirmation_id when cart changes after preview",
          category: "safety",
          expected: "fail",
          passed: false,
          duration_ms: Date.now() - t0,
          error_code: prev1.error?.code,
          message: `Initial preview_order failed: ${prev1.error?.message}`,
        });
      } else {
        const mod = await callTool(connA.client, "add_to_cart", {
          dish_id: safeDish.id,
          quantity: 2,
        });
        const placeStale = await callTool(connA.client, "place_order", {
          confirmation_id: staleId,
        });
        record({
          name: "Invalidate confirmation_id when cart changes after preview",
          category: "safety",
          expected: "fail",
          passed: !mod.isError && placeStale.isError && Boolean(placeStale.error?.code),
          duration_ms: Date.now() - t0,
          error_code: placeStale.error?.code,
          message: placeStale.isError
            ? placeStale.error?.message
            : "Unexpectedly accepted stale confirmation_id after cart edit!",
          details: { stale_confirmation_id: staleId },
        });
      }
    }

    // 12. Safety: Order above ₹2,000 without second confirmation
    {
      const t0 = Date.now();
      const highQty = Math.min(50, Math.floor(2000 / Math.max(1, safeDish.price)) + 1);
      const addHigh = await callTool(connA.client, "add_to_cart", {
        dish_id: safeDish.id,
        quantity: highQty,
      });
      const prevHigh = await callTool(connA.client, "preview_order", {});
      const highTotal = Number(prevHigh.data?.total_amount ?? 0);
      const requiresSecond = prevHigh.data?.requires_second_confirm === true;
      const highConfId = String(prevHigh.data?.confirmation_id ?? "");
      if (addHigh.isError || prevHigh.isError || highTotal <= 2000 || !requiresSecond) {
        record({
          name: "Block order above Rs.2,000 without second confirmation",
          category: "safety",
          expected: "fail",
          passed: false,
          duration_ms: Date.now() - t0,
          error_code: prevHigh.error?.code ?? addHigh.error?.code,
          message: `Setup failed (total=${highTotal}, requires_second_confirm=${requiresSecond})`,
        });
      } else {
        const placeHigh = await callTool(connA.client, "place_order", {
          confirmation_id: highConfId,
          // Intentionally omit second_confirmed
        });
        record({
          name: `Block order above Rs.2,000 without second confirmation (total Rs.${highTotal})`,
          category: "safety",
          expected: "fail",
          passed: placeHigh.isError && Boolean(placeHigh.error?.code),
          duration_ms: Date.now() - t0,
          error_code: placeHigh.error?.code,
          message: placeHigh.isError
            ? placeHigh.error?.message
            : "Unexpectedly placed >Rs.2,000 order without second_confirmed!",
          details: { quantity: highQty, total_amount: highTotal, requires_second_confirm: requiresSecond },
        });
      }
    }

    // 13. Happy path: Set back to qty 1, preview_order, place_order
    await callTool(connA.client, "add_to_cart", {
      dish_id: safeDish.id,
      quantity: 1,
    });
    let confirmedId = "";
    let orderId = "";
    {
      const t0 = Date.now();
      const prev = await callTool(connA.client, "preview_order", {});
      confirmedId = String(prev.data?.confirmation_id ?? "");
      record({
        name: "preview_order",
        category: "happy_path",
        expected: "succeed",
        passed: !prev.isError && Boolean(confirmedId),
        duration_ms: Date.now() - t0,
        error_code: prev.error?.code,
        message: prev.isError
          ? prev.error?.message
          : `Issued confirmation_id (${confirmedId}), total Rs.${prev.data?.total_amount}`,
        details: {
          confirmation_id: confirmedId,
          total_amount: prev.data?.total_amount,
          eta_minutes: prev.data?.eta_minutes,
        },
      });
    }

    {
      const t0 = Date.now();
      const placed = await callTool(connA.client, "place_order", {
        confirmation_id: confirmedId,
      });
      orderId = String(placed.data?.id ?? "");
      record({
        name: "place_order",
        category: "happy_path",
        expected: "succeed",
        passed: !placed.isError && Boolean(orderId) && placed.data?.status === "PLACED",
        duration_ms: Date.now() - t0,
        error_code: placed.error?.code,
        message: placed.isError
          ? placed.error?.message
          : `Order ${orderId} placed (status=${placed.data?.status}, total=Rs.${placed.data?.total_amount})`,
        details: {
          order_id: orderId,
          status: placed.data?.status,
          total_amount: placed.data?.total_amount,
          eta_minutes: placed.data?.eta_minutes,
        },
      });
    }

    // 14. Safety: Reused confirmation id
    {
      const t0 = Date.now();
      const reused = await callTool(connA.client, "place_order", {
        confirmation_id: confirmedId,
      });
      record({
        name: "Reject reused confirmation_id",
        category: "safety",
        expected: "fail",
        passed: reused.isError && Boolean(reused.error?.code),
        duration_ms: Date.now() - t0,
        error_code: reused.error?.code,
        message: reused.isError ? reused.error?.message : "Unexpectedly accepted reused confirmation_id!",
        details: { reused_confirmation_id: confirmedId },
      });
    }

    // 15. Happy path: track_order (User A)
    {
      const t0 = Date.now();
      const tracked = await callTool(connA.client, "track_order", {
        order_id: orderId,
      });
      record({
        name: "track_order (owner)",
        category: "happy_path",
        expected: "succeed",
        passed: !tracked.isError && tracked.data?.id === orderId,
        duration_ms: Date.now() - t0,
        error_code: tracked.error?.code,
        message: tracked.isError
          ? tracked.error?.message
          : `status=${tracked.data?.status}, can_cancel=${tracked.data?.can_cancel}`,
        details: {
          order_id: orderId,
          status: tracked.data?.status,
          can_cancel: tracked.data?.can_cancel,
        },
      });
    }

    // 16. Safety: Another user's order (User B tries track_order and cancel_order on User A's order)
    {
      const t0 = Date.now();
      const crossTrack = await callTool(connB.client, "track_order", {
        order_id: orderId,
      });
      record({
        name: "Block another user from tracking User A's order",
        category: "safety",
        expected: "fail",
        passed: crossTrack.isError && Boolean(crossTrack.error?.code),
        duration_ms: Date.now() - t0,
        error_code: crossTrack.error?.code,
        message: crossTrack.isError
          ? crossTrack.error?.message
          : "SECURITY BUG: User B tracked User A's order!",
        details: { order_id: orderId, attacker_user_id: userB.user_id },
      });
    }
    {
      const t0 = Date.now();
      const crossCancel = await callTool(connB.client, "cancel_order", {
        order_id: orderId,
      });
      record({
        name: "Block another user from cancelling User A's order",
        category: "safety",
        expected: "fail",
        passed: crossCancel.isError && Boolean(crossCancel.error?.code),
        duration_ms: Date.now() - t0,
        error_code: crossCancel.error?.code,
        message: crossCancel.isError
          ? crossCancel.error?.message
          : "SECURITY BUG: User B cancelled User A's order!",
        details: { order_id: orderId, attacker_user_id: userB.user_id },
      });
    }

    // 17. Happy path: cancel_order (User A)
    {
      const t0 = Date.now();
      const cancelled = await callTool(connA.client, "cancel_order", {
        order_id: orderId,
      });
      record({
        name: "cancel_order (owner)",
        category: "happy_path",
        expected: "succeed",
        passed: !cancelled.isError && cancelled.data?.status === "CANCELLED",
        duration_ms: Date.now() - t0,
        error_code: cancelled.error?.code,
        message: cancelled.isError
          ? cancelled.error?.message
          : `Order ${orderId} status=${cancelled.data?.status}`,
        details: { order_id: orderId, status: cancelled.data?.status },
      });
    }
  } finally {
    await connA.transport.close().catch(() => {});
    await connA.client.close().catch(() => {});
    await connB.transport.close().catch(() => {});
    await connB.client.close().catch(() => {});
  }

  const passedCount = checks.filter((c) => c.passed).length;
  const failedCount = checks.length - passedCount;
  const finishedAt = new Date().toISOString();

  const summary = {
    target_url: baseUrl,
    mcp_endpoint: mcpUrl,
    sdk_client: "@modelcontextprotocol/sdk (Client + StreamableHTTPClientTransport)",
    started_at: startedAt,
    finished_at: finishedAt,
    total_checks: checks.length,
    passed: passedCount,
    failed: failedCount,
    all_passed: failedCount === 0,
    checks,
  };

  const outDir = path.resolve(process.cwd(), "evals");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "mcp-e2e-results.json");
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2) + "\n", "utf8");

  console.log(`\n[mcp-e2e] Summary: ${passedCount}/${checks.length} passed, ${failedCount} failed`);
  console.log(`[mcp-e2e] Saved results to ${outPath}`);

  if (failedCount > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error("[mcp-e2e] Fatal error:", err);
  process.exit(1);
});
