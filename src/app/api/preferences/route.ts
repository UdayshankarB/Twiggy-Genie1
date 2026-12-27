import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getUserUsualOrders, getContextualSuggestions } from "@/services/preferences";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

export async function GET(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const url = new URL(req.url);
    const weather = url.searchParams.get("weather") as
      | "sunny"
      | "rainy"
      | "cold"
      | "hot"
      | "clear"
      | null;
    const db = await getDb();
    const usuals = await getUserUsualOrders(db, user, 4);
    const suggestions = getContextualSuggestions({
      weather: weather ?? undefined,
    });
    return NextResponse.json({ usuals, suggestions });
  } catch (err) {
    return jsonError(err);
  }
}
