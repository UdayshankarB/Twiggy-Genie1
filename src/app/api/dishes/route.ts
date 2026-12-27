import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { searchMatchingDishes } from "@/services/catalog";
import {
  getOrCreateConversation,
  getEffectiveConstraints,
} from "@/services/conversations";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

/**
 * GET /api/dishes
 * Paginated endpoint returning ALL matching safe dishes (10 at a time by default)
 * so the Genie UI can load more dishes without sending every dish to the LLM.
 */
export async function GET(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const url = new URL(req.url);
    const num = (k: string) => {
      const v = url.searchParams.get(k);
      return v !== null && v !== "" ? Number(v) : undefined;
    };

    const db = await getDb();
    const conversationId = url.searchParams.get("conversationId");
    let extraAllergens: string[] = [];
    let stricterDiet = null;
    if (conversationId) {
      const conv = await getOrCreateConversation(db, user.id, conversationId);
      const eff = getEffectiveConstraints(user, conv);
      extraAllergens = conv.extraAllergens ?? [];
      stricterDiet = eff.diet;
    }

    const data = await searchMatchingDishes(db, user, {
      query: url.searchParams.get("query") ?? undefined,
      city: url.searchParams.get("city") ?? undefined,
      cuisine: url.searchParams.get("cuisine") ?? undefined,
      veg: url.searchParams.get("veg") === "true" ? true : undefined,
      max_price: num("max_price"),
      spice_level: num("spice_level"),
      min_spice_level: num("min_spice_level"),
      max_spice_level: num("max_spice_level"),
      min_rating: num("min_rating"),
      max_eta_minutes: num("max_eta_minutes"),
      open_only: url.searchParams.get("open_only") === "true",
      offset: num("offset") ?? 0,
      limit: num("limit") ?? 10,
      extra_allergens: extraAllergens,
      stricter_diet: stricterDiet,
    });
    return NextResponse.json(data);
  } catch (err) {
    return jsonError(err);
  }
}
