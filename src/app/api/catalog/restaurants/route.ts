import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { searchRestaurants } from "@/services/catalog";
import { CITIES, CITY_CENTRES, type City } from "@/lib/constants";
import { getAuthenticatedUser, jsonError } from "@/lib/http-auth";
import type { PublicUser } from "@/services/auth";

/**
 * GET /api/catalog/restaurants
 * Read-only restaurant browse endpoint for the Home page.
 * - When signed in: uses the user's exact address, city, diet, and allergens.
 * - When signed out: uses the chosen city centre and nonveg/no-allergens preview
 *   (no personal data exposed; cart/ordering still requires login).
 */
export async function GET(req: Request) {
  try {
    const authedUser = await getAuthenticatedUser(req);
    const url = new URL(req.url);
    const requestedCity = url.searchParams.get("city");
    const validCity: City =
      requestedCity && CITIES.includes(requestedCity as City)
        ? (requestedCity as City)
        : authedUser?.city ?? "Bengaluru";

    const centre = CITY_CENTRES[validCity];
    const effectiveUser: PublicUser = authedUser ?? {
      id: "guest",
      email: "",
      name: "Guest",
      city: validCity,
      address_line: centre.address,
      lat: centre.lat,
      lng: centre.lng,
      diet: "nonveg",
      allergens: [],
      default_budget: null,
      language_preference: "en",
      is_eval_user: false,
    };

    const num = (k: string) => {
      const v = url.searchParams.get(k);
      return v !== null && v !== "" ? Number(v) : undefined;
    };

    const db = await getDb();
    const data = await searchRestaurants(db, effectiveUser, {
      query: url.searchParams.get("query") ?? undefined,
      city: validCity,
      cuisine: url.searchParams.get("cuisine") ?? undefined,
      veg: url.searchParams.get("veg") === "true" ? true : undefined,
      max_price: num("max_price"),
      min_rating: num("min_rating"),
      max_eta_minutes: num("max_eta_minutes"),
      open_only: url.searchParams.get("open_only") === "true",
      limit: num("limit") ?? 40,
    });

    return NextResponse.json({
      ...data,
      personalized: Boolean(authedUser),
    });
  } catch (err) {
    return jsonError(err);
  }
}
