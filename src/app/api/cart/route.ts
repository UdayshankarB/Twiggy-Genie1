import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { viewCart, clearCart } from "@/services/cart";
import { TWIGGY_TOOLS } from "@/mcp/tools";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

const ERROR_CODE_STATUS: Record<string, number> = {
  INVALID_QUANTITY: 400,
  DISH_NOT_FOUND: 404,
  RESTAURANT_NOT_FOUND: 404,
  RESTAURANT_CLOSED: 409,
  DIFFERENT_RESTAURANT: 409,
  ALLERGEN_VIOLATION: 422,
  DIET_VIOLATION: 422,
  SAFETY_VIOLATION: 422,
};

export async function GET(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const db = await getDb();
    const cart = await viewCart(db, user);
    return NextResponse.json(cart);
  } catch (err) {
    return jsonError(err);
  }
}

/**
 * Uses the exact same `add_to_cart` MCP tool definition as external clients and Genie,
 * guaranteeing identical allergen/diet/open-hours checks, monotonic conversation
 * restrictions, and tool_logs auditing.
 */
export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const body = await req.json();
    const db = await getDb();

    const parsed = TWIGGY_TOOLS.add_to_cart.inputSchema.safeParse({
      dish_id: body.dish_id,
      quantity: Number(body.quantity),
      mode: body.mode,
      replace_restaurant: body.replace_restaurant
        ? Boolean(body.replace_restaurant)
        : undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_INPUT",
            message: parsed.error.issues[0]?.message ?? "Invalid cart request.",
            recovery: "Provide a valid dish_id and integer quantity (0..50).",
          },
        },
        { status: 400 }
      );
    }

    const result = await TWIGGY_TOOLS.add_to_cart.execute(
      {
        db,
        user,
        source: body.source === "genie" ? "genie" : "rest",
        conversationId:
          typeof body.conversationId === "string" && body.conversationId
            ? body.conversationId
            : null,
      },
      parsed.data
    );

    if (!result.ok) {
      const status = ERROR_CODE_STATUS[result.error.code] ?? 400;
      return NextResponse.json({ error: result.error }, { status });
    }
    return NextResponse.json(result.data);
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const db = await getDb();
    await clearCart(db, user.id);
    const cart = await viewCart(db, user);
    return NextResponse.json(cart);
  } catch (err) {
    return jsonError(err);
  }
}
