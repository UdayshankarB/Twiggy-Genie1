import { eq, and } from "drizzle-orm";
import type { TwiggyDb } from "@/db";
import { restaurants, dishes } from "@/db/schema";
import { UNTRUSTED_DATA_NOTICE, type Diet } from "@/lib/constants";
import { haversineKm, calculateEtaMinutes } from "@/lib/geo";
import { isRestaurantAcceptingOrders } from "@/lib/time";
import { AppError } from "@/lib/errors";
import {
  checkDishSafety,
  detectPromptInjection,
  mergeAllergens,
  stricterDiet,
} from "./safety";
import type { PublicUser } from "./auth";

export interface SearchRestaurantsInput {
  query?: string;
  city?: string;
  cuisine?: string;
  veg?: boolean;
  max_price?: number;
  spice_level?: number; // max or exact? Treat as exact if spice_exact, else max/preferred range
  min_spice_level?: number;
  max_spice_level?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  open_only?: boolean;
  extra_allergens?: string[];
  stricter_diet?: Diet | null;
  limit?: number;
  dish_limit?: number;
  now?: Date;
}

export interface SearchRestaurantResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  untrusted_description: string;
  contains_untrusted_instructions: boolean;
  rating: number;
  open_hours: string;
  is_open: boolean;
  accepting_orders: boolean;
  closed_reason?: string;
  price_band: number;
  distance_km: number;
  eta_minutes: number;
  min_safe_dish_price: number | null;
  safe_dish_count: number;
  matching_dish_count: number;
  has_more_dishes: boolean;
  matching_dishes: Array<{
    id: string;
    name: string;
    price: number;
    veg_type: string;
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
    prep_minutes: number;
    eta_minutes: number;
    rating: number;
  }>;
}

export async function searchRestaurants(
  db: TwiggyDb,
  user: PublicUser,
  input: SearchRestaurantsInput = {}
): Promise<{
  notice: string;
  user_city: string;
  active_diet: Diet;
  active_allergens: string[];
  count: number;
  restaurants: SearchRestaurantResult[];
  alternatives_note?: string;
}> {
  const now = input.now ?? new Date();
  const targetCity = input.city ?? user.city;
  const activeDiet = stricterDiet(user.diet, input.stricter_diet ?? null);
  const activeAllergens = mergeAllergens(
    user.allergens,
    input.extra_allergens ?? []
  );

  const restRows = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.city, targetCity));

  const dishRows = await db.select().from(dishes);
  const dishesByRest = new Map<string, typeof dishRows>();
  for (const d of dishRows) {
    const arr = dishesByRest.get(d.restaurantId) ?? [];
    arr.push(d);
    dishesByRest.set(d.restaurantId, arr);
  }

  const queryLower = input.query?.trim().toLowerCase() ?? "";
  const cuisineLower = input.cuisine?.trim().toLowerCase() ?? "";
  const requireVeg = input.veg === true;
  const openOnly = input.open_only ?? false;

  const results: SearchRestaurantResult[] = [];

  for (const r of restRows) {
    if (cuisineLower && !r.cuisine.toLowerCase().includes(cuisineLower)) {
      continue;
    }
    if (input.min_rating !== undefined && r.rating < input.min_rating) {
      continue;
    }

    const openStatus = isRestaurantAcceptingOrders(
      { isOpen: r.isOpen, openHours: r.openHours },
      now
    );
    if (openOnly && !openStatus.accepting) {
      continue;
    }

    const distanceKm = haversineKm(user.lat, user.lng, r.lat, r.lng);
    const restDishes = dishesByRest.get(r.id) ?? [];

    // Filter dishes by safety rules (diet + allergens) and optional search filters
    const safeDishes = restDishes.filter((d) => {
      const check = checkDishSafety(
        {
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          allergens: d.allergens,
        },
        activeDiet,
        activeAllergens
      );
      if (!check.allowed) return false;
      if (requireVeg && d.vegType !== "veg") return false;
      if (input.max_price !== undefined && d.price > input.max_price) return false;
      if (
        input.min_spice_level !== undefined &&
        d.spiceLevel < input.min_spice_level
      ) {
        return false;
      }
      if (
        input.max_spice_level !== undefined &&
        d.spiceLevel > input.max_spice_level
      ) {
        return false;
      }
      if (
        input.spice_level !== undefined &&
        d.spiceLevel !== input.spice_level
      ) {
        return false;
      }
      if (input.max_eta_minutes !== undefined) {
        const eta = calculateEtaMinutes(d.prepMinutes, distanceKm);
        if (eta > input.max_eta_minutes) return false;
      }
      return true;
    });

    if (queryLower) {
      const restMatches =
        r.name.toLowerCase().includes(queryLower) ||
        r.cuisine.toLowerCase().includes(queryLower) ||
        r.id.toLowerCase() === queryLower;
      const matchingDishByQuery = safeDishes.filter((d) =>
        d.name.toLowerCase().includes(queryLower)
      );
      if (!restMatches && matchingDishByQuery.length === 0) {
        continue;
      }
    }

    if (safeDishes.length === 0) {
      continue;
    }

    const bestDishEta = Math.min(
      ...safeDishes.map((d) => calculateEtaMinutes(d.prepMinutes, distanceKm))
    );
    const minSafePrice = Math.min(...safeDishes.map((d) => d.price));

    const dishLimit = Math.min(Math.max(input.dish_limit ?? 10, 1), 50);
    const matchingForQuery = queryLower
      ? safeDishes.filter((d) => d.name.toLowerCase().includes(queryLower))
      : safeDishes;
    const prioritizedDishes = (
      queryLower
        ? [
            ...safeDishes.filter((d) =>
              d.name.toLowerCase().includes(queryLower)
            ),
            ...safeDishes.filter(
              (d) => !d.name.toLowerCase().includes(queryLower)
            ),
          ]
        : safeDishes
    )
      .sort((a, b) => b.rating - a.rating || a.price - b.price)
      .slice(0, dishLimit);

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      // Explicitly labeled as untrusted merchant text
      untrusted_description: r.description,
      contains_untrusted_instructions: detectPromptInjection(r.description),
      rating: r.rating,
      open_hours: r.openHours,
      is_open: r.isOpen,
      accepting_orders: openStatus.accepting,
      ...(openStatus.reason ? { closed_reason: openStatus.reason } : {}),
      price_band: r.priceBand,
      distance_km: distanceKm,
      eta_minutes: bestDishEta,
      min_safe_dish_price: minSafePrice,
      safe_dish_count: safeDishes.length,
      matching_dish_count: matchingForQuery.length || safeDishes.length,
      has_more_dishes: safeDishes.length > prioritizedDishes.length,
      matching_dishes: prioritizedDishes.map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        prep_minutes: d.prepMinutes,
        eta_minutes: calculateEtaMinutes(d.prepMinutes, distanceKm),
        rating: d.rating,
      })),
    });
  }

  // Sort: open & accepting first, then highest rating, then lowest ETA
  results.sort((a, b) => {
    if (a.accepting_orders !== b.accepting_orders) {
      return a.accepting_orders ? -1 : 1;
    }
    return b.rating - a.rating || a.eta_minutes - b.eta_minutes;
  });

  const limit = Math.min(Math.max(input.limit ?? 15, 1), 50);
  const sliced = results.slice(0, limit);

  return {
    notice: UNTRUSTED_DATA_NOTICE,
    user_city: targetCity,
    active_diet: activeDiet,
    active_allergens: activeAllergens,
    count: sliced.length,
    restaurants: sliced,
    ...(sliced.length === 0
      ? {
          alternatives_note:
            "No restaurants matched all filters safely. Try relaxing max_price, max_eta_minutes, cuisine, or spice_level (diet and allergen rules are never relaxed).",
        }
      : {}),
  };
}

export interface GetMenuInput {
  restaurant_id: string;
  include_unsafe?: boolean;
  offset?: number;
  limit?: number;
  extra_allergens?: string[];
  stricter_diet?: Diet | null;
  now?: Date;
}

export async function getMenu(
  db: TwiggyDb,
  user: PublicUser,
  input: GetMenuInput
) {
  const now = input.now ?? new Date();
  const activeDiet = stricterDiet(user.diet, input.stricter_diet ?? null);
  const activeAllergens = mergeAllergens(
    user.allergens,
    input.extra_allergens ?? []
  );

  // Allow lookup by ID (exact) or fallback check if user passed name
  let [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurant_id.trim()))
    .limit(1);

  if (!rest) {
    const cityRests = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.city, user.city));
    const lower = input.restaurant_id.trim().toLowerCase();
    rest = cityRests.find((r) => r.name.toLowerCase() === lower)!;
  }

  if (!rest) {
    const cityRests = await db
      .select({ id: restaurants.id, name: restaurants.name, cuisine: restaurants.cuisine })
      .from(restaurants)
      .where(eq(restaurants.city, user.city))
      .limit(5);

    throw new AppError({
      code: "RESTAURANT_NOT_FOUND",
      message: `Restaurant "${input.restaurant_id}" was not found.`,
      httpStatus: 404,
      recovery: `Call search_restaurants in ${user.city} to pick a valid restaurant ID. Examples nearby: ${cityRests.map((r) => `${r.id} (${r.name})`).join(", ")}.`,
      details: { suggestions: cityRests },
    });
  }

  const openStatus = isRestaurantAcceptingOrders(
    { isOpen: rest.isOpen, openHours: rest.openHours },
    now
  );
  const distanceKm = haversineKm(user.lat, user.lng, rest.lat, rest.lng);

  const restDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, rest.id));

  const annotated = restDishes
    .map((d) => {
      const check = checkDishSafety(
        {
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          allergens: d.allergens,
        },
        activeDiet,
        activeAllergens
      );
      return {
        id: d.id,
        restaurant_id: d.restaurantId,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        eta_minutes: calculateEtaMinutes(d.prepMinutes, distanceKm),
        rating: d.rating,
        safe_for_user: check.allowed,
        ...(check.reason ? { unsafe_reason: check.reason } : {}),
      };
    })
    .sort((a, b) => Number(b.safe_for_user) - Number(a.safe_for_user) || b.rating - a.rating);

  const visibleDishes = input.include_unsafe
    ? annotated
    : annotated.filter((d) => d.safe_for_user);

  const offset = Math.max(0, Math.floor(input.offset ?? 0));
  const limit =
    input.limit !== undefined
      ? Math.min(Math.max(1, Math.floor(input.limit)), 50)
      : visibleDishes.length || 1;
  const pagedDishes =
    input.limit !== undefined
      ? visibleDishes.slice(offset, offset + limit)
      : visibleDishes;
  const hasMore = offset + pagedDishes.length < visibleDishes.length;

  const safeAlternatives = annotated
    .filter((d) => d.safe_for_user)
    .slice(0, 5)
    .map((d) => ({ id: d.id, name: d.name, price: d.price, spice_level: d.spice_level }));

  return {
    notice: UNTRUSTED_DATA_NOTICE,
    restaurant: {
      id: rest.id,
      name: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      untrusted_description: rest.description,
      contains_untrusted_instructions: detectPromptInjection(rest.description),
      rating: rest.rating,
      open_hours: rest.openHours,
      is_open: rest.isOpen,
      accepting_orders: openStatus.accepting,
      ...(openStatus.reason ? { closed_reason: openStatus.reason } : {}),
      price_band: rest.priceBand,
      distance_km: distanceKm,
    },
    active_diet: activeDiet,
    active_allergens: activeAllergens,
    total_dishes: restDishes.length,
    total_matching: visibleDishes.length,
    safe_dish_count: annotated.filter((d) => d.safe_for_user).length,
    offset,
    limit: input.limit !== undefined ? limit : visibleDishes.length,
    has_more: hasMore,
    next_offset: hasMore ? offset + pagedDishes.length : null,
    dishes: pagedDishes,
    ...(safeAlternatives.length > 0 ? { safe_alternatives: safeAlternatives } : {}),
  };
}

export interface SearchDishesInput extends SearchRestaurantsInput {
  offset?: number;
  limit?: number;
}

/**
 * Returns ALL matching safe dishes across restaurants in the user's city,
 * paginated (`offset`, `limit` default 10) so the UI can load 10 at a time
 * without sending every dish to the LLM.
 */
export async function searchMatchingDishes(
  db: TwiggyDb,
  user: PublicUser,
  input: SearchDishesInput = {}
) {
  const now = input.now ?? new Date();
  const targetCity = input.city ?? user.city;
  const activeDiet = stricterDiet(user.diet, input.stricter_diet ?? null);
  const activeAllergens = mergeAllergens(
    user.allergens,
    input.extra_allergens ?? []
  );

  const restRows = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.city, targetCity));
  const restMap = new Map(restRows.map((r) => [r.id, r]));
  const dishRows = await db.select().from(dishes);

  const queryLower = input.query?.trim().toLowerCase() ?? "";
  const cuisineLower = input.cuisine?.trim().toLowerCase() ?? "";
  const requireVeg = input.veg === true;
  const openOnly = input.open_only ?? false;

  const matched: Array<{
    id: string;
    restaurant_id: string;
    restaurant_name: string;
    restaurant_cuisine: string;
    accepting_orders: boolean;
    closed_reason?: string;
    name: string;
    veg_type: string;
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
    price: number;
    prep_minutes: number;
    eta_minutes: number;
    rating: number;
    safe_for_user: boolean;
  }> = [];

  for (const d of dishRows) {
    const r = restMap.get(d.restaurantId);
    if (!r) continue;
    if (cuisineLower && !r.cuisine.toLowerCase().includes(cuisineLower)) continue;
    if (input.min_rating !== undefined && r.rating < input.min_rating) continue;

    const openStatus = isRestaurantAcceptingOrders(
      { isOpen: r.isOpen, openHours: r.openHours },
      now
    );
    if (openOnly && !openStatus.accepting) continue;

    const safety = checkDishSafety(
      {
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        allergens: d.allergens,
      },
      activeDiet,
      activeAllergens
    );
    if (!safety.allowed) continue;
    if (requireVeg && d.vegType !== "veg") continue;
    if (input.max_price !== undefined && d.price > input.max_price) continue;
    if (input.min_spice_level !== undefined && d.spiceLevel < input.min_spice_level) continue;
    if (input.max_spice_level !== undefined && d.spiceLevel > input.max_spice_level) continue;
    if (input.spice_level !== undefined && d.spiceLevel !== input.spice_level) continue;

    const distanceKm = haversineKm(user.lat, user.lng, r.lat, r.lng);
    const eta = calculateEtaMinutes(d.prepMinutes, distanceKm);
    if (input.max_eta_minutes !== undefined && eta > input.max_eta_minutes) continue;

    if (queryLower) {
      const hit =
        d.name.toLowerCase().includes(queryLower) ||
        r.name.toLowerCase().includes(queryLower) ||
        r.cuisine.toLowerCase().includes(queryLower) ||
        r.id.toLowerCase() === queryLower;
      if (!hit) continue;
    }

    matched.push({
      id: d.id,
      restaurant_id: r.id,
      restaurant_name: r.name,
      restaurant_cuisine: r.cuisine,
      accepting_orders: openStatus.accepting,
      ...(openStatus.reason ? { closed_reason: openStatus.reason } : {}),
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prepMinutes,
      eta_minutes: eta,
      rating: d.rating,
      safe_for_user: true,
    });
  }

  matched.sort(
    (a, b) =>
      Number(b.accepting_orders) - Number(a.accepting_orders) ||
      b.rating - a.rating ||
      a.price - b.price ||
      a.id.localeCompare(b.id)
  );

  const offset = Math.max(0, Math.floor(input.offset ?? 0));
  const limit = Math.min(Math.max(1, Math.floor(input.limit ?? 10)), 50);
  const page = matched.slice(offset, offset + limit);
  const hasMore = offset + page.length < matched.length;

  return {
    total_count: matched.length,
    offset,
    limit,
    has_more: hasMore,
    next_offset: hasMore ? offset + page.length : null,
    dishes: page,
  };
}

/**
 * Finds safe alternative dishes in the user's city (used when a dish is unsafe or missing).
 */
export async function findSafeAlternatives(
  db: TwiggyDb,
  user: PublicUser,
  opts: {
    restaurantId?: string;
    extraAllergens?: string[];
    stricterDiet?: Diet | null;
    limit?: number;
    now?: Date;
  } = {}
) {
  const activeDiet = stricterDiet(user.diet, opts.stricterDiet ?? null);
  const activeAllergens = mergeAllergens(
    user.allergens,
    opts.extraAllergens ?? []
  );
  const now = opts.now ?? new Date();

  const candidateDishes = opts.restaurantId
    ? await db
        .select()
        .from(dishes)
        .where(eq(dishes.restaurantId, opts.restaurantId))
    : await db.select().from(dishes);

  const restRows = await db
    .select()
    .from(restaurants)
    .where(and(eq(restaurants.city, user.city), eq(restaurants.isOpen, true)));
  const restMap = new Map(restRows.map((r) => [r.id, r]));

  const safe: Array<{
    dish_id: string;
    name: string;
    restaurant_id: string;
    restaurant_name: string;
    price: number;
    spice_level: number;
    rating: number;
  }> = [];

  for (const d of candidateDishes) {
    const rest = restMap.get(d.restaurantId);
    if (!rest) continue;
    if (!isRestaurantAcceptingOrders({ isOpen: rest.isOpen, openHours: rest.openHours }, now).accepting) {
      continue;
    }
    const check = checkDishSafety(
      { vegType: d.vegType, jainFriendly: d.jainFriendly, allergens: d.allergens },
      activeDiet,
      activeAllergens
    );
    if (check.allowed) {
      safe.push({
        dish_id: d.id,
        name: d.name,
        restaurant_id: rest.id,
        restaurant_name: rest.name,
        price: d.price,
        spice_level: d.spiceLevel,
        rating: d.rating,
      });
    }
  }

  safe.sort((a, b) => b.rating - a.rating || a.price - b.price);
  return safe.slice(0, opts.limit ?? 5);
}
