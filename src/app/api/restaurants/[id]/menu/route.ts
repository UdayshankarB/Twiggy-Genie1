import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getMenu } from "@/services/catalog";
import {
  getOrCreateConversation,
  getEffectiveConstraints,
} from "@/services/conversations";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const { id } = await context.params;
    const url = new URL(req.url);
    const includeUnsafe = url.searchParams.get("include_unsafe") === "true";
    const offsetParam = url.searchParams.get("offset");
    const limitParam = url.searchParams.get("limit");
    const conversationId = url.searchParams.get("conversationId");

    const db = await getDb();
    let extraAllergens: string[] = [];
    let stricterDiet = null;
    if (conversationId) {
      const conv = await getOrCreateConversation(db, user.id, conversationId);
      const eff = getEffectiveConstraints(user, conv);
      extraAllergens = conv.extraAllergens ?? [];
      stricterDiet = eff.diet;
    }

    const data = await getMenu(db, user, {
      restaurant_id: id,
      include_unsafe: includeUnsafe,
      offset: offsetParam !== null ? Number(offsetParam) : undefined,
      limit: limitParam !== null ? Number(limitParam) : undefined,
      extra_allergens: extraAllergens,
      stricter_diet: stricterDiet,
    });
    return NextResponse.json(data);
  } catch (err) {
    return jsonError(err);
  }
}
