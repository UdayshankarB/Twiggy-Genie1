import { eq, desc } from "drizzle-orm";
import type { TwiggyDb } from "@/db";
import { orders, orderItems, restaurants, dishes } from "@/db/schema";
import { getIstMinutesSinceMidnight, getIstTimeString } from "@/lib/time";
import { checkDishSafety } from "./safety";
import type { PublicUser } from "./auth";

export interface UsualOrderSummary {
  restaurant_id: string;
  restaurant_name: string;
  dish_id: string;
  dish_name: string;
  order_count: number;
  last_price: number;
  safe_for_user: boolean;
}

/**
 * Phase 8: Preference memory ("your usual?").
 * Derives frequent safe past orders strictly from the user's own order history.
 */
export async function getUserUsualOrders(
  db: TwiggyDb,
  user: PublicUser,
  limit = 3
): Promise<UsualOrderSummary[]> {
  const userOrders = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(50);

  if (userOrders.length === 0) return [];

  const counts = new Map<
    string,
    {
      restaurantId: string;
      dishId: string;
      dishName: string;
      count: number;
    }
  >();

  for (const ord of userOrders) {
    if (ord.status === "CANCELLED") continue;
    const items = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, ord.id));
    for (const item of items) {
      const key = `${ord.restaurantId}:${item.dishId}`;
      const existing = counts.get(key);
      if (existing) {
        existing.count += item.quantity;
      } else {
        counts.set(key, {
          restaurantId: ord.restaurantId,
          dishId: item.dishId,
          dishName: item.dishName,
          count: item.quantity,
        });
      }
    }
  }

  const results: UsualOrderSummary[] = [];
  for (const entry of counts.values()) {
    const [rest] = await db
      .select({ id: restaurants.id, name: restaurants.name })
      .from(restaurants)
      .where(eq(restaurants.id, entry.restaurantId))
      .limit(1);
    const [dish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, entry.dishId))
      .limit(1);
    if (!rest || !dish) continue;

    // Always re-verify safety against the user's CURRENT diet and allergens
    const safety = checkDishSafety(
      {
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        allergens: dish.allergens,
      },
      user.diet,
      user.allergens
    );

    if (safety.allowed) {
      results.push({
        restaurant_id: rest.id,
        restaurant_name: rest.name,
        dish_id: dish.id,
        dish_name: dish.name,
        order_count: entry.count,
        last_price: dish.price,
        safe_for_user: true,
      });
    }
  }

  results.sort((a, b) => b.order_count - a.order_count);
  return results.slice(0, limit);
}

/**
 * Phase 8: Time-of-day (IST) and optional weather-aware meal suggestions.
 */
export function getContextualSuggestions(opts?: {
  now?: Date;
  weather?: "sunny" | "rainy" | "cold" | "hot" | "clear";
}): {
  ist_time: string;
  meal_slot: string;
  suggested_cuisines: string[];
  suggestion_note: string;
} {
  const now = opts?.now ?? new Date();
  const min = getIstMinutesSinceMidnight(now);
  const istTime = getIstTimeString(now);

  let mealSlot = "late_night";
  let cuisines: string[] = ["Biryani", "Chinese", "Street Food"];
  let note = "Late-night options (check overnight 18:00-02:00 restaurants).";

  if (min >= 6 * 60 && min < 11 * 60) {
    mealSlot = "breakfast";
    cuisines = ["South Indian", "Healthy"];
    note = "Light breakfast picks like idli, dosa, and upma.";
  } else if (min >= 11 * 60 && min < 16 * 60) {
    mealSlot = "lunch";
    cuisines = ["North Indian", "South Indian", "Biryani", "Healthy"];
    note = "Balanced lunch options.";
  } else if (min >= 16 * 60 && min < 19 * 60) {
    mealSlot = "snacks";
    cuisines = ["Street Food", "Desserts", "Healthy"];
    note = "Evening snacks and desserts.";
  } else if (min >= 19 * 60 && min < 23 * 60) {
    mealSlot = "dinner";
    cuisines = ["North Indian", "Biryani", "Chinese", "South Indian"];
    note = "Hearty dinner favourites.";
  }

  if (opts?.weather === "rainy" || opts?.weather === "cold") {
    cuisines = ["Street Food", "North Indian", "Chinese", "Biryani"];
    note = "Warm, comforting dishes for rainy/cool weather.";
  } else if (opts?.weather === "hot" || opts?.weather === "sunny") {
    cuisines = ["Healthy", "South Indian", "Desserts"];
    note = "Light, refreshing picks for warm weather.";
  }

  return {
    ist_time: istTime,
    meal_slot: mealSlot,
    suggested_cuisines: cuisines,
    suggestion_note: note,
  };
}
