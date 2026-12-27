import { eq, and, isNull } from "drizzle-orm";
import type { TwiggyDb } from "@/db";
import { cartItems, dishes, restaurants, orderConfirmations } from "@/db/schema";
import {
  SECOND_CONFIRM_THRESHOLD_INR,
  type Diet,
} from "@/lib/constants";
import { generateId } from "@/lib/crypto";
import { haversineKm, calculateEtaMinutes } from "@/lib/geo";
import { isRestaurantAcceptingOrders } from "@/lib/time";
import { AppError } from "@/lib/errors";
import { checkDishSafety, mergeAllergens, stricterDiet } from "./safety";
import { findSafeAlternatives } from "./catalog";
import type { PublicUser } from "./auth";

export interface CartView {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_open: boolean | null;
  distance_km: number | null;
  eta_minutes: number | null;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    veg_type: string;
    jain_friendly: boolean;
    spice_level: number;
    allergens: string[];
    prep_minutes: number;
  }>;
  item_count: number;
  total_amount: number;
  requires_second_confirm: boolean;
  delivery_address: string;
  delivery_city: string;
  warnings: string[];
}

/**
 * Invalidates all pending (unconsumed) order confirmations for a user.
 * Called automatically on every cart mutation.
 */
export async function invalidatePendingConfirmations(
  db: TwiggyDb,
  userId: string
): Promise<void> {
  await db
    .update(orderConfirmations)
    .set({ invalidatedAt: new Date() })
    .where(
      and(
        eq(orderConfirmations.userId, userId),
        isNull(orderConfirmations.consumedAt),
        isNull(orderConfirmations.invalidatedAt)
      )
    );
}

export async function viewCart(
  db: TwiggyDb,
  user: PublicUser,
  opts?: { now?: Date }
): Promise<CartView> {
  const now = opts?.now ?? new Date();
  const rows = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.userId, user.id));

  if (rows.length === 0) {
    return {
      user_id: user.id,
      restaurant_id: null,
      restaurant_name: null,
      restaurant_open: null,
      distance_km: null,
      eta_minutes: null,
      items: [],
      item_count: 0,
      total_amount: 0,
      requires_second_confirm: false,
      delivery_address: user.address_line,
      delivery_city: user.city,
      warnings: [],
    };
  }

  const restId = rows[0].restaurantId;
  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restId))
    .limit(1);

  const items: CartView["items"] = [];
  const warnings: string[] = [];
  let totalAmount = 0;
  let itemCount = 0;
  let maxPrep = 0;

  for (const row of rows) {
    const [dish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, row.dishId))
      .limit(1);
    if (!dish) continue;
    if (dish.price !== row.unitPrice) {
      warnings.push(
        `Price for ${dish.name} changed from ₹${row.unitPrice} to ₹${dish.price}. Re-preview before ordering.`
      );
    }
    const lineTotal = dish.price * row.quantity;
    totalAmount += lineTotal;
    itemCount += row.quantity;
    maxPrep = Math.max(maxPrep, dish.prepMinutes);
    items.push({
      dish_id: dish.id,
      name: dish.name,
      quantity: row.quantity,
      unit_price: dish.price,
      line_total: lineTotal,
      veg_type: dish.vegType,
      jain_friendly: dish.jainFriendly,
      spice_level: dish.spiceLevel,
      allergens: dish.allergens,
      prep_minutes: dish.prepMinutes,
    });
  }

  items.sort((a, b) => a.dish_id.localeCompare(b.dish_id));

  const distanceKm = rest
    ? haversineKm(user.lat, user.lng, rest.lat, rest.lng)
    : null;
  const etaMinutes =
    distanceKm !== null ? calculateEtaMinutes(maxPrep, distanceKm) : null;
  const openStatus = rest
    ? isRestaurantAcceptingOrders(
        { isOpen: rest.isOpen, openHours: rest.openHours },
        now
      )
    : { accepting: false, reason: "Restaurant not found." };

  if (!openStatus.accepting && openStatus.reason) {
    warnings.push(openStatus.reason);
  }
  if (totalAmount > SECOND_CONFIRM_THRESHOLD_INR) {
    warnings.push(
      `Order total ₹${totalAmount} exceeds ₹${SECOND_CONFIRM_THRESHOLD_INR} and requires an explicit second confirmation.`
    );
  }

  return {
    user_id: user.id,
    restaurant_id: rest?.id ?? restId,
    restaurant_name: rest?.name ?? null,
    restaurant_open: openStatus.accepting,
    distance_km: distanceKm,
    eta_minutes: etaMinutes,
    items,
    item_count: itemCount,
    total_amount: totalAmount,
    requires_second_confirm: totalAmount > SECOND_CONFIRM_THRESHOLD_INR,
    delivery_address: user.address_line,
    delivery_city: user.city,
    warnings,
  };
}

export async function clearCart(
  db: TwiggyDb,
  userId: string
): Promise<void> {
  await db.delete(cartItems).where(eq(cartItems.userId, userId));
  await invalidatePendingConfirmations(db, userId);
}

export interface AddToCartInput {
  dish_id: string;
  quantity: number; // 0 removes the dish; positive sets/adds depending on mode
  mode?: "set" | "add";
  extra_allergens?: string[];
  stricter_diet?: Diet | null;
  budget_limit?: number | null;
  replace_restaurant?: boolean;
  now?: Date;
}

/**
 * Adds, updates, or removes (quantity = 0) a dish in the user's cart.
 * Enforces ALL safety rules in code:
 * - Dish must exist
 * - Restaurant must be open (is_open = true AND within IST open_hours)
 * - Dish must match effective diet (profile + chat-added stricter diet)
 * - Dish must contain ZERO effective allergens (profile + chat-added allergens)
 * - Invalidates any pending confirmation_id on every cart change
 */
export async function addToCart(
  db: TwiggyDb,
  user: PublicUser,
  input: AddToCartInput
): Promise<CartView> {
  const now = input.now ?? new Date();
  const mode = input.mode ?? "set";

  if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > 50) {
    throw new AppError({
      code: "INVALID_QUANTITY",
      message: "Quantity must be an integer between 0 and 50.",
      httpStatus: 400,
      recovery: "Provide quantity 0 to remove an item, or 1–50 to set/add it.",
    });
  }

  // Handle removal first (even if restaurant closed later, user can always remove items!)
  if (input.quantity === 0) {
    await db
      .delete(cartItems)
      .where(
        and(eq(cartItems.userId, user.id), eq(cartItems.dishId, input.dish_id))
      );
    await invalidatePendingConfirmations(db, user.id);
    return viewCart(db, user, { now });
  }

  const [dish] = await db
    .select()
    .from(dishes)
    .where(eq(dishes.id, input.dish_id))
    .limit(1);

  if (!dish) {
    const alternatives = await findSafeAlternatives(db, user, {
      extraAllergens: input.extra_allergens,
      stricterDiet: input.stricter_diet,
      limit: 5,
      now,
    });
    throw new AppError({
      code: "DISH_NOT_FOUND",
      message: `Dish "${input.dish_id}" was not found.`,
      httpStatus: 404,
      recovery:
        "Call get_menu or search_restaurants to get a valid dish ID.",
      details: { safe_alternatives: alternatives },
    });
  }

  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId))
    .limit(1);

  if (!rest) {
    throw new AppError({
      code: "RESTAURANT_NOT_FOUND",
      message: `Restaurant "${dish.restaurantId}" for dish "${dish.id}" was not found.`,
      httpStatus: 404,
      recovery: "Search for dishes from an active restaurant in your city.",
    });
  }

  // Open-hours check (is_open + IST range including midnight crossover)
  const openStatus = isRestaurantAcceptingOrders(
    { isOpen: rest.isOpen, openHours: rest.openHours },
    now
  );
  if (!openStatus.accepting) {
    const alternatives = await findSafeAlternatives(db, user, {
      extraAllergens: input.extra_allergens,
      stricterDiet: input.stricter_diet,
      limit: 5,
      now,
    });
    throw new AppError({
      code: "RESTAURANT_CLOSED",
      message: `${rest.name} (${rest.id}) is not accepting orders right now. ${openStatus.reason}`,
      httpStatus: 409,
      recovery:
        "Pick a dish from an open restaurant using search_restaurants with open_only: true.",
      details: { safe_alternatives: alternatives },
    });
  }

  // Safety checks: allergens & diet (HARD BLOCK)
  const activeDiet = stricterDiet(user.diet, input.stricter_diet ?? null);
  const activeAllergens = mergeAllergens(
    user.allergens,
    input.extra_allergens ?? []
  );

  const safety = checkDishSafety(
    {
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: dish.allergens,
    },
    activeDiet,
    activeAllergens
  );

  if (!safety.allowed) {
    const alternatives = await findSafeAlternatives(db, user, {
      restaurantId: rest.id,
      extraAllergens: input.extra_allergens,
      stricterDiet: input.stricter_diet,
      limit: 5,
      now,
    });
    const cityAlts =
      alternatives.length > 0
        ? alternatives
        : await findSafeAlternatives(db, user, {
            extraAllergens: input.extra_allergens,
            stricterDiet: input.stricter_diet,
            limit: 5,
            now,
          });
    throw new AppError({
      code: safety.code ?? "SAFETY_VIOLATION",
      message: `Blocked "${dish.name}" (${dish.id}): ${safety.reason}`,
      httpStatus: 422,
      recovery:
        "Do NOT add this dish. Tell the user why it was blocked and offer one of the safe_alternatives.",
      details: {
        active_diet: activeDiet,
        active_allergens: activeAllergens,
        matched_allergens: safety.matchedAllergens ?? [],
        safe_alternatives: cityAlts,
      },
    });
  }

  // Single-restaurant cart enforcement
  const existingRows = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.userId, user.id));

  const otherRestRows = existingRows.filter(
    (r) => r.restaurantId !== rest.id
  );
  if (otherRestRows.length > 0) {
    if (input.replace_restaurant) {
      await db.delete(cartItems).where(eq(cartItems.userId, user.id));
    } else {
      throw new AppError({
        code: "DIFFERENT_RESTAURANT",
        message: `Your cart already has items from restaurant ${otherRestRows[0].restaurantId}. Each order must be from one restaurant.`,
        httpStatus: 409,
        recovery:
          "Either pick dishes from the current restaurant, remove existing items (quantity: 0), or call add_to_cart with replace_restaurant: true.",
      });
    }
  }

  const existingItem = existingRows.find((r) => r.dishId === dish.id);
  const nextQty = existingItem
    ? mode === "add"
      ? existingItem.quantity + input.quantity
      : input.quantity
    : input.quantity;

  if (nextQty > 50) {
    throw new AppError({
      code: "INVALID_QUANTITY",
      message: "Maximum quantity per dish is 50.",
      httpStatus: 400,
      recovery: "Reduce quantity to 50 or fewer.",
    });
  }

  if (existingItem) {
    await db
      .update(cartItems)
      .set({
        quantity: nextQty,
        unitPrice: dish.price,
        updatedAt: new Date(),
      })
      .where(eq(cartItems.id, existingItem.id));
  } else {
    await db.insert(cartItems).values({
      id: generateId(),
      userId: user.id,
      restaurantId: rest.id,
      dishId: dish.id,
      quantity: nextQty,
      unitPrice: dish.price,
    });
  }

  // Any cart mutation invalidates previously issued confirmation_id
  await invalidatePendingConfirmations(db, user.id);

  const view = await viewCart(db, user, { now });

  // Non-blocking warning if budget exceeded (hard block happens in preview_order & place_order)
  if (
    input.budget_limit !== null &&
    input.budget_limit !== undefined &&
    view.total_amount > input.budget_limit
  ) {
    view.warnings.push(
      `Cart total ₹${view.total_amount} exceeds your stated limit of ₹${input.budget_limit}. Remove or swap items before previewing.`
    );
  }

  return view;
}
