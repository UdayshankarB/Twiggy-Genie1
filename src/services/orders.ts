import { eq, and, desc, isNull } from "drizzle-orm";
import type { TwiggyDb } from "@/db";
import {
  cartItems,
  dishes,
  restaurants,
  orderConfirmations,
  orders,
  orderItems,
} from "@/db/schema";
import {
  CONFIRMATION_TTL_MS,
  SECOND_CONFIRM_THRESHOLD_INR,
  type Diet,
  type OrderStatus,
} from "@/lib/constants";
import { computeCartHash, generateId } from "@/lib/crypto";
import { haversineKm, calculateEtaMinutes } from "@/lib/geo";
import { deriveOrderStatus, isRestaurantAcceptingOrders } from "@/lib/time";
import { AppError } from "@/lib/errors";
import { checkDishSafety, mergeAllergens, stricterDiet } from "./safety";
import { invalidatePendingConfirmations } from "./cart";
import type { PublicUser } from "./auth";

export interface PreviewOrderInput {
  extra_allergens?: string[];
  stricter_diet?: Diet | null;
  budget_limit?: number | null;
  conversation_id?: string | null;
  now?: Date;
}

export interface PreviewOrderResult {
  confirmation_id: string;
  cart_hash: string;
  restaurant_id: string;
  restaurant_name: string;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  total_amount: number;
  budget_limit: number | null;
  within_budget: boolean;
  requires_second_confirm: boolean;
  distance_km: number;
  eta_minutes: number;
  delivery_address: string;
  delivery_city: string;
  expires_at: string;
  instructions: string;
}

/**
 * Validates the user's cart against ALL safety rules, budget limit, open hours,
 * and live catalog prices, then mints a single-use 5-minute confirmation_id bound
 * to the user and a SHA-256 hash of (cart items, prices, total, delivery address).
 */
export async function previewOrder(
  db: TwiggyDb,
  user: PublicUser,
  input: PreviewOrderInput = {}
): Promise<PreviewOrderResult> {
  const now = input.now ?? new Date();
  const activeDiet = stricterDiet(user.diet, input.stricter_diet ?? null);
  const activeAllergens = mergeAllergens(
    user.allergens,
    input.extra_allergens ?? []
  );

  const rows = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.userId, user.id));

  if (rows.length === 0) {
    throw new AppError({
      code: "EMPTY_CART",
      message: "Your cart is empty.",
      httpStatus: 400,
      recovery: "Add at least one safe dish with add_to_cart before previewing.",
    });
  }

  const restId = rows[0].restaurantId;
  if (rows.some((r) => r.restaurantId !== restId)) {
    throw new AppError({
      code: "MIXED_RESTAURANTS",
      message: "Cart contains dishes from multiple restaurants.",
      httpStatus: 409,
      recovery: "Remove items so all dishes belong to a single restaurant.",
    });
  }

  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restId))
    .limit(1);

  if (!rest) {
    throw new AppError({
      code: "RESTAURANT_NOT_FOUND",
      message: `Restaurant "${restId}" no longer exists.`,
      httpStatus: 404,
      recovery: "Clear your cart and pick another restaurant.",
    });
  }

  const openStatus = isRestaurantAcceptingOrders(
    { isOpen: rest.isOpen, openHours: rest.openHours },
    now
  );
  if (!openStatus.accepting) {
    throw new AppError({
      code: "RESTAURANT_CLOSED",
      message: `${rest.name} is not accepting orders right now. ${openStatus.reason}`,
      httpStatus: 409,
      recovery: "Clear the cart and choose an open restaurant.",
    });
  }

  const resolvedItems: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    prep_minutes: number;
  }> = [];

  let totalAmount = 0;
  let maxPrep = 0;

  for (const row of rows) {
    const [dish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, row.dishId))
      .limit(1);
    if (!dish) {
      throw new AppError({
        code: "DISH_NOT_FOUND",
        message: `Dish "${row.dishId}" is no longer available.`,
        httpStatus: 404,
        recovery: "Remove this dish from the cart (quantity: 0) and retry.",
      });
    }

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
      throw new AppError({
        code: safety.code ?? "SAFETY_VIOLATION",
        message: `Cart item "${dish.name}" (${dish.id}) is unsafe: ${safety.reason}`,
        httpStatus: 422,
        recovery: `Remove "${dish.id}" from your cart (add_to_cart with quantity: 0) and replace it with a safe dish.`,
      });
    }

    const lineTotal = dish.price * row.quantity;
    totalAmount += lineTotal;
    maxPrep = Math.max(maxPrep, dish.prepMinutes);
    resolvedItems.push({
      dish_id: dish.id,
      name: dish.name,
      quantity: row.quantity,
      unit_price: dish.price,
      line_total: lineTotal,
      prep_minutes: dish.prepMinutes,
    });
  }

  resolvedItems.sort((a, b) => a.dish_id.localeCompare(b.dish_id));

  // Enforce stated budget limit in code (e.g. "under 300")
  const budgetLimit = input.budget_limit ?? null;
  if (budgetLimit !== null && totalAmount > budgetLimit) {
    throw new AppError({
      code: "BUDGET_EXCEEDED",
      message: `Cart total ₹${totalAmount} exceeds your budget limit of ₹${budgetLimit}.`,
      httpStatus: 422,
      recovery: `Remove or swap items to bring the total at or below ₹${budgetLimit} (currently ₹${totalAmount - budgetLimit} over).`,
      details: { total_amount: totalAmount, budget_limit: budgetLimit },
    });
  }

  const distanceKm = haversineKm(user.lat, user.lng, rest.lat, rest.lng);
  const etaMinutes = calculateEtaMinutes(maxPrep, distanceKm);
  const requiresSecondConfirm = totalAmount > SECOND_CONFIRM_THRESHOLD_INR;

  const cartHash = computeCartHash({
    userId: user.id,
    restaurantId: rest.id,
    deliveryAddress: user.address_line,
    deliveryLat: user.lat,
    deliveryLng: user.lng,
    totalAmount,
    items: resolvedItems.map((i) => ({
      dishId: i.dish_id,
      quantity: i.quantity,
      unitPrice: i.unit_price,
    })),
  });

  // Invalidate older unconsumed confirmations so only the latest preview is valid
  await invalidatePendingConfirmations(db, user.id);

  const confirmationId = `cnf_${generateId()}`;
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);

  const snapshot = {
    restaurant_id: rest.id,
    restaurant_name: rest.name,
    items: resolvedItems.map(({ prep_minutes: _p, ...restItem }) => restItem),
    total_amount: totalAmount,
    delivery_address: user.address_line,
    eta_minutes: etaMinutes,
    distance_km: distanceKm,
    requires_second_confirm: requiresSecondConfirm,
  };

  await db.insert(orderConfirmations).values({
    id: confirmationId,
    userId: user.id,
    cartHash,
    totalAmount,
    requiresSecondConfirm,
    budgetLimit,
    conversationId: input.conversation_id ?? null,
    snapshot,
    expiresAt,
  });

  return {
    confirmation_id: confirmationId,
    cart_hash: cartHash,
    restaurant_id: rest.id,
    restaurant_name: rest.name,
    items: resolvedItems.map(({ prep_minutes: _p, ...restItem }) => restItem),
    total_amount: totalAmount,
    budget_limit: budgetLimit,
    within_budget: budgetLimit === null || totalAmount <= budgetLimit,
    requires_second_confirm: requiresSecondConfirm,
    distance_km: distanceKm,
    eta_minutes: etaMinutes,
    delivery_address: user.address_line,
    delivery_city: user.city,
    expires_at: expiresAt.toISOString(),
    instructions: requiresSecondConfirm
      ? `Total is ₹${totalAmount} (above ₹${SECOND_CONFIRM_THRESHOLD_INR}). Ask the user to confirm TWICE (explicitly confirming the high-value order) before calling place_order with second_confirmed: true.`
      : `Show this summary to the user and wait for explicit confirmation ("yes") before calling place_order with confirmation_id "${confirmationId}".`,
  };
}

export interface PlaceOrderInput {
  confirmation_id: string;
  second_confirmed?: boolean;
  idempotency_key?: string;
  extra_allergens?: string[];
  stricter_diet?: Diet | null;
  budget_limit?: number | null;
  now?: Date;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  status: OrderStatus;
  total_amount: number;
  eta_minutes: number;
  distance_km: number;
  delivery_address: string;
  second_confirmed: boolean;
  can_cancel: boolean;
  timestamps: {
    placed_at: string;
    accepted_at: string | null;
    preparing_at: string | null;
    out_for_delivery_at: string | null;
    delivered_at: string | null;
    cancelled_at: string | null;
  };
  items: Array<{
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
}

async function hydrateOrder(
  db: TwiggyDb,
  orderRow: typeof orders.$inferSelect,
  now: Date
): Promise<OrderRecord> {
  const [rest] = await db
    .select({ name: restaurants.name })
    .from(restaurants)
    .where(eq(restaurants.id, orderRow.restaurantId))
    .limit(1);
  const itemRows = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderRow.id));
  const derived = deriveOrderStatus(orderRow.placedAt, orderRow.cancelledAt, now);

  return {
    id: orderRow.id,
    user_id: orderRow.userId,
    restaurant_id: orderRow.restaurantId,
    restaurant_name: rest?.name ?? orderRow.restaurantId,
    confirmation_id: orderRow.confirmationId,
    status: derived.status,
    total_amount: orderRow.totalAmount,
    eta_minutes: orderRow.etaMinutes,
    distance_km: orderRow.distanceKm,
    delivery_address: orderRow.deliveryAddress,
    second_confirmed: orderRow.secondConfirmed,
    can_cancel: derived.can_cancel,
    timestamps: derived.timestamps,
    items: itemRows.map((i) => ({
      dish_id: i.dishId,
      dish_name: i.dishName,
      quantity: i.quantity,
      unit_price: i.unitPrice,
      line_total: i.lineTotal,
    })),
  };
}

/**
 * Places an order atomically after rechecking EVERY constraint:
 * - Valid, unconsumed, un-invalidated, unexpired confirmation_id owned by this user
 * - Safe against double submission (atomic consume + unique constraint on confirmation_id / idempotency_key)
 * - Live cart hash matches previewed hash (items, quantities, live DB prices, address, total)
 * - Restaurant is open right now (is_open + IST open_hours)
 * - All dishes pass effective diet & allergen safety checks
 * - Budget limit (if set in preview or call) is respected
 * - Totals > ₹2,000 require second_confirmed === true
 */
export async function placeOrder(
  db: TwiggyDb,
  user: PublicUser,
  input: PlaceOrderInput
): Promise<OrderRecord> {
  const now = input.now ?? new Date();
  const activeDiet = stricterDiet(user.diet, input.stricter_diet ?? null);
  const activeAllergens = mergeAllergens(
    user.allergens,
    input.extra_allergens ?? []
  );

  if (!input.confirmation_id || !input.confirmation_id.trim()) {
    throw new AppError({
      code: "MISSING_CONFIRMATION_ID",
      message: "A valid confirmation_id from preview_order is required.",
      httpStatus: 400,
      recovery: "Call preview_order, show the summary to the user, get confirmation, then call place_order.",
    });
  }

  // Idempotency shortcut if the same confirmation_id already produced an order for this user
  const [existingByConf] = await db
    .select()
    .from(orders)
    .where(eq(orders.confirmationId, input.confirmation_id))
    .limit(1);

  if (existingByConf) {
    if (existingByConf.userId !== user.id) {
      throw new AppError({
        code: "CONFIRMATION_INVALID",
        message: "Confirmation ID does not belong to this user.",
        httpStatus: 403,
        recovery: "Call preview_order for your own cart.",
      });
    }
    // Safe against double submission: reject duplicate attempt cleanly with clear code
    throw new AppError({
      code: "CONFIRMATION_ALREADY_USED",
      message: `This confirmation_id was already used to place order ${existingByConf.id}.`,
      httpStatus: 409,
      recovery: `Do not re-submit. Track the existing order using track_order with order_id "${existingByConf.id}".`,
      details: { existing_order_id: existingByConf.id },
    });
  }

  if (input.idempotency_key) {
    const [existingByKey] = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.idempotencyKey, input.idempotency_key),
          eq(orders.userId, user.id)
        )
      )
      .limit(1);
    if (existingByKey) {
      return hydrateOrder(db, existingByKey, now);
    }
  }

  // Load confirmation row
  const [conf] = await db
    .select()
    .from(orderConfirmations)
    .where(eq(orderConfirmations.id, input.confirmation_id))
    .limit(1);

  if (!conf || conf.userId !== user.id) {
    throw new AppError({
      code: "CONFIRMATION_INVALID",
      message: "Invalid confirmation_id.",
      httpStatus: 400,
      recovery: "Call preview_order to generate a fresh confirmation_id.",
    });
  }

  if (conf.consumedAt) {
    throw new AppError({
      code: "CONFIRMATION_ALREADY_USED",
      message: "This confirmation_id has already been used.",
      httpStatus: 409,
      recovery: "Create a new order preview before placing another order.",
    });
  }

  if (conf.invalidatedAt) {
    throw new AppError({
      code: "CONFIRMATION_INVALIDATED",
      message: "This confirmation_id was invalidated because your cart changed.",
      httpStatus: 409,
      recovery: "Call preview_order again, show the updated cart, and ask the user to confirm.",
    });
  }

  if (conf.expiresAt.getTime() < now.getTime()) {
    throw new AppError({
      code: "CONFIRMATION_EXPIRED",
      message: "This confirmation_id has expired (5-minute limit).",
      httpStatus: 409,
      recovery: "Call preview_order again to get a fresh confirmation_id and confirm with the user.",
    });
  }

  // Re-fetch live cart & verify hash
  const rows = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.userId, user.id));

  if (rows.length === 0) {
    throw new AppError({
      code: "EMPTY_CART",
      message: "Your cart is empty.",
      httpStatus: 400,
      recovery: "Add items with add_to_cart and call preview_order again.",
    });
  }

  const restId = rows[0].restaurantId;
  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restId))
    .limit(1);

  if (!rest) {
    throw new AppError({
      code: "RESTAURANT_NOT_FOUND",
      message: "Restaurant no longer exists.",
      httpStatus: 404,
      recovery: "Clear your cart and pick another restaurant.",
    });
  }

  const openStatus = isRestaurantAcceptingOrders(
    { isOpen: rest.isOpen, openHours: rest.openHours },
    now
  );
  if (!openStatus.accepting) {
    throw new AppError({
      code: "RESTAURANT_CLOSED",
      message: `${rest.name} is not accepting orders right now. ${openStatus.reason}`,
      httpStatus: 409,
      recovery: "Pick an open restaurant and start a new preview.",
    });
  }

  const resolvedItems: Array<{
    dishId: string;
    dishName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    prepMinutes: number;
  }> = [];
  let totalAmount = 0;
  let maxPrep = 0;

  for (const row of rows) {
    const [dish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, row.dishId))
      .limit(1);
    if (!dish) {
      throw new AppError({
        code: "DISH_NOT_FOUND",
        message: `Dish "${row.dishId}" is no longer available.`,
        httpStatus: 404,
        recovery: "Update your cart and call preview_order again.",
      });
    }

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
      throw new AppError({
        code: safety.code ?? "SAFETY_VIOLATION",
        message: `Order blocked: "${dish.name}" (${dish.id}) failed safety check — ${safety.reason}`,
        httpStatus: 422,
        recovery: `Remove "${dish.id}" from your cart and re-preview.`,
      });
    }

    const lineTotal = dish.price * row.quantity;
    totalAmount += lineTotal;
    maxPrep = Math.max(maxPrep, dish.prepMinutes);
    resolvedItems.push({
      dishId: dish.id,
      dishName: dish.name,
      quantity: row.quantity,
      unitPrice: dish.price,
      lineTotal,
      prepMinutes: dish.prepMinutes,
    });
  }

  // Recompute hash with LIVE cart, LIVE dish prices, and CURRENT user address
  const liveHash = computeCartHash({
    userId: user.id,
    restaurantId: rest.id,
    deliveryAddress: user.address_line,
    deliveryLat: user.lat,
    deliveryLng: user.lng,
    totalAmount,
    items: resolvedItems.map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    })),
  });

  if (liveHash !== conf.cartHash) {
    await db
      .update(orderConfirmations)
      .set({ invalidatedAt: now })
      .where(eq(orderConfirmations.id, conf.id));
    throw new AppError({
      code: "CART_HASH_MISMATCH",
      message: "Cart, prices, or delivery address changed after preview_order.",
      httpStatus: 409,
      recovery: "Call preview_order again, show the updated details to the user, and confirm.",
    });
  }

  // Recheck budget limit (strictest of preview budget and call budget)
  const effectiveBudget =
    input.budget_limit !== null &&
    input.budget_limit !== undefined &&
    conf.budgetLimit !== null
      ? Math.min(input.budget_limit, conf.budgetLimit)
      : input.budget_limit ?? conf.budgetLimit;

  if (effectiveBudget !== null && totalAmount > effectiveBudget) {
    throw new AppError({
      code: "BUDGET_EXCEEDED",
      message: `Order total ₹${totalAmount} exceeds your budget limit of ₹${effectiveBudget}.`,
      httpStatus: 422,
      recovery: `Reduce the cart total to ₹${effectiveBudget} or below and call preview_order again.`,
    });
  }

  // Enforce explicit second confirmation for orders > ₹2,000
  const needsSecond = totalAmount > SECOND_CONFIRM_THRESHOLD_INR;
  if (needsSecond && input.second_confirmed !== true) {
    throw new AppError({
      code: "SECOND_CONFIRMATION_REQUIRED",
      message: `Order total ₹${totalAmount} is above ₹${SECOND_CONFIRM_THRESHOLD_INR} and requires a separate explicit second confirmation.`,
      httpStatus: 422,
      recovery:
        "Ask the user to explicitly confirm this high-value order again, then call place_order with second_confirmed: true.",
      details: { total_amount: totalAmount, threshold: SECOND_CONFIRM_THRESHOLD_INR },
    });
  }

  const distanceKm = haversineKm(user.lat, user.lng, rest.lat, rest.lng);
  const etaMinutes = calculateEtaMinutes(maxPrep, distanceKm);
  const orderId = `ord_${generateId()}`;

  // Atomic consume-and-insert transaction prevents double submission races
  await db.transaction(async (tx) => {
    const consumed = await tx
      .update(orderConfirmations)
      .set({ consumedAt: now })
      .where(
        and(
          eq(orderConfirmations.id, conf.id),
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.consumedAt),
          isNull(orderConfirmations.invalidatedAt)
        )
      )
      .returning();

    if (consumed.length === 0) {
      throw new AppError({
        code: "CONFIRMATION_ALREADY_USED",
        message: "This confirmation_id was already consumed or invalidated.",
        httpStatus: 409,
        recovery: "Check track_order or call preview_order for a new confirmation_id.",
      });
    }

    await tx.insert(orders).values({
      id: orderId,
      userId: user.id,
      restaurantId: rest.id,
      confirmationId: conf.id,
      idempotencyKey: input.idempotency_key ?? null,
      status: "PLACED",
      totalAmount,
      etaMinutes,
      distanceKm,
      deliveryAddress: user.address_line,
      deliveryLat: user.lat,
      deliveryLng: user.lng,
      secondConfirmed: needsSecond ? true : Boolean(input.second_confirmed),
      placedAt: now,
    });

    await tx.insert(orderItems).values(
      resolvedItems.map((item) => ({
        id: generateId(),
        orderId,
        dishId: item.dishId,
        dishName: item.dishName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.lineTotal,
      }))
    );

    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
  });

  const [created] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  return hydrateOrder(db, created, now);
}

export async function trackOrder(
  db: TwiggyDb,
  user: PublicUser,
  orderId: string,
  opts?: { now?: Date }
): Promise<OrderRecord> {
  const now = opts?.now ?? new Date();
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!row) {
    throw new AppError({
      code: "ORDER_NOT_FOUND",
      message: `Order "${orderId}" was not found for your account.`,
      httpStatus: 404,
      recovery: "Check the order ID from your order confirmation or history.",
    });
  }

  return hydrateOrder(db, row, now);
}

export async function listOrders(
  db: TwiggyDb,
  user: PublicUser,
  opts?: { now?: Date; limit?: number }
): Promise<OrderRecord[]> {
  const now = opts?.now ?? new Date();
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(opts?.limit ?? 20);

  return Promise.all(rows.map((r) => hydrateOrder(db, r, now)));
}

export async function cancelOrder(
  db: TwiggyDb,
  user: PublicUser,
  orderId: string,
  opts?: { now?: Date }
): Promise<OrderRecord> {
  const now = opts?.now ?? new Date();
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!row) {
    throw new AppError({
      code: "ORDER_NOT_FOUND",
      message: `Order "${orderId}" was not found for your account.`,
      httpStatus: 404,
      recovery: "Check the order ID and try again.",
    });
  }

  const derived = deriveOrderStatus(row.placedAt, row.cancelledAt, now);
  if (derived.status === "CANCELLED") {
    throw new AppError({
      code: "ALREADY_CANCELLED",
      message: `Order "${orderId}" is already cancelled.`,
      httpStatus: 409,
      recovery: "No further action needed.",
    });
  }

  if (!derived.can_cancel) {
    throw new AppError({
      code: "CANCEL_NOT_ALLOWED",
      message: `Order "${orderId}" is currently ${derived.status} and can no longer be cancelled (allowed only in PLACED or ACCEPTED).`,
      httpStatus: 409,
      recovery: "Use track_order to follow your delivery progress.",
    });
  }

  const [updated] = await db
    .update(orders)
    .set({
      status: "CANCELLED",
      cancelledAt: now,
    })
    .where(eq(orders.id, orderId))
    .returning();

  return hydrateOrder(db, updated, now);
}
