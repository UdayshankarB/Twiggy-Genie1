import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { listOrders, placeOrder } from "@/services/orders";
import {
  getOrCreateConversation,
  getEffectiveConstraints,
  clearPendingPreview,
} from "@/services/conversations";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

export async function GET(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const url = new URL(req.url);
    const limitParam = Number(url.searchParams.get("limit") ?? 50);
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(1, Math.floor(limitParam)), 100)
      : 50;
    const db = await getDb();
    const orders = await listOrders(db, user, { limit });
    return NextResponse.json({ orders });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const body = await req.json();
    const db = await getDb();

    let extraAllergens: string[] = [];
    let stricterDiet = null;
    let budgetLimit: number | null = null;
    const conversationId =
      typeof body.conversationId === "string" && body.conversationId
        ? body.conversationId
        : null;

    if (conversationId) {
      const conv = await getOrCreateConversation(db, user.id, conversationId);
      const eff = getEffectiveConstraints(user, conv);
      extraAllergens = conv.extraAllergens ?? [];
      stricterDiet = eff.diet;
      budgetLimit = eff.budgetLimit;
    }

    const order = await placeOrder(db, user, {
      confirmation_id: body.confirmation_id,
      second_confirmed: Boolean(body.second_confirmed),
      idempotency_key: body.idempotency_key,
      extra_allergens: extraAllergens,
      stricter_diet: stricterDiet,
      budget_limit: budgetLimit,
    });

    if (conversationId) {
      await clearPendingPreview(db, conversationId);
    }

    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
