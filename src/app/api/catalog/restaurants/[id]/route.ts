import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getMenu } from "@/services/catalog";
import { CITY_CENTRES } from "@/lib/constants";
import {
  getOrCreateConversation,
  getEffectiveConstraints,
} from "@/services/conversations";
import { getAuthenticatedUser, jsonError } from "@/lib/http-auth";
import type { PublicUser } from "@/services/auth";

/**
 * GET /api/catalog/restaurants/[id]
 * Read-only paginated menu endpoint for the Restaurant page.
 * Personalizes diet/allergens/ETA when signed in; falls back to guest preview
 * (ordering always requires sign-in via add_to_cart).
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authedUser = await getAuthenticatedUser(req);
    const { id } = await context.params;
    const url = new URL(req.url);
    const offsetParam = url.searchParams.get("offset");
    const limitParam = url.searchParams.get("limit");
    const conversationId = url.searchParams.get("conversationId");

    const db = await getDb();
    let extraAllergens: string[] = [];
    let stricterDiet = null;

    if (authedUser && conversationId) {
      const conv = await getOrCreateConversation(db, authedUser.id, conversationId);
      const eff = getEffectiveConstraints(authedUser, conv);
      extraAllergens = conv.extraAllergens ?? [];
      stricterDiet = eff.diet;
    }

    const effectiveUser: PublicUser = authedUser ?? {
      id: "guest",
      email: "",
      name: "Guest",
      city: "Bengaluru",
      address_line: CITY_CENTRES.Bengaluru.address,
      lat: CITY_CENTRES.Bengaluru.lat,
      lng: CITY_CENTRES.Bengaluru.lng,
      diet: "nonveg",
      allergens: [],
      default_budget: null,
      language_preference: "en",
      is_eval_user: false,
    };

    const data = await getMenu(db, effectiveUser, {
      restaurant_id: id,
      include_unsafe: true,
      offset: offsetParam !== null ? Number(offsetParam) : 0,
      limit: limitParam !== null ? Number(limitParam) : 10,
      extra_allergens: extraAllergens,
      stricter_diet: stricterDiet,
    });

    return NextResponse.json({
      ...data,
      personalized: Boolean(authedUser),
    });
  } catch (err) {
    return jsonError(err);
  }
}
