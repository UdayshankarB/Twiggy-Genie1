import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { previewOrder } from "@/services/orders";
import {
  getOrCreateConversation,
  getEffectiveConstraints,
} from "@/services/conversations";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const body = await req.json().catch(() => ({}));
    const db = await getDb();

    let extraAllergens: string[] = [];
    let stricterDiet = null;
    let budgetLimit: number | null =
      typeof body.budget_limit === "number" ? body.budget_limit : null;
    const conversationId =
      typeof body.conversationId === "string" && body.conversationId
        ? body.conversationId
        : null;

    if (conversationId) {
      const conv = await getOrCreateConversation(db, user.id, conversationId);
      const eff = getEffectiveConstraints(user, conv);
      extraAllergens = conv.extraAllergens ?? [];
      stricterDiet = eff.diet;
      if (budgetLimit === null) budgetLimit = eff.budgetLimit;
    }

    const preview = await previewOrder(db, user, {
      budget_limit: budgetLimit,
      extra_allergens: extraAllergens,
      stricter_diet: stricterDiet,
      conversation_id: conversationId,
    });
    return NextResponse.json(preview);
  } catch (err) {
    return jsonError(err);
  }
}
