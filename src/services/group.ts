import { eq, and } from "drizzle-orm";
import type { TwiggyDb } from "@/db";
import {
  groupOrders,
  groupParticipants,
  groupItems,
  dishes,
  restaurants,
} from "@/db/schema";
import { generateId, generateShortCode } from "@/lib/crypto";
import { AppError } from "@/lib/errors";
import { isRestaurantAcceptingOrders } from "@/lib/time";
import {
  checkDishSafety,
  mergeAllergens,
  normalizeAllergens,
  stricterDiet,
} from "./safety";
import type { Diet } from "@/lib/constants";
import type { PublicUser } from "./auth";

/**
 * Phase 8: Group orders from a shared link.
 * Safety rule: EVERY dish added to a group order MUST satisfy the COMBINED
 * strictest diet and UNION of allergens across ALL participants in the group.
 */
export async function createGroupOrder(
  db: TwiggyDb,
  host: PublicUser,
  input: { title?: string; restaurant_id?: string | null }
) {
  const id = generateId();
  const code = generateShortCode(8);
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2 hours

  const [created] = await db
    .insert(groupOrders)
    .values({
      id,
      code,
      hostUserId: host.id,
      title: input.title?.trim() || `${host.name || "Host"}'s Group Order`,
      city: host.city,
      restaurantId: input.restaurant_id ?? null,
      status: "OPEN",
      expiresAt,
    })
    .returning();

  // Host is automatically added as the first participant with their profile safety rules
  await db.insert(groupParticipants).values({
    id: generateId(),
    groupId: id,
    name: host.name || host.email.split("@")[0],
    diet: host.diet,
    allergens: host.allergens,
  });

  return getGroupOrderDetails(db, code);
}

export async function getGroupOrderDetails(db: TwiggyDb, code: string) {
  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.code, code.toUpperCase()))
    .limit(1);

  if (!group) {
    throw new AppError({
      code: "GROUP_NOT_FOUND",
      message: `Group order "${code}" was not found.`,
      httpStatus: 404,
      recovery: "Check the shared group link code or create a new group order.",
    });
  }

  const participants = await db
    .select()
    .from(groupParticipants)
    .where(eq(groupParticipants.groupId, group.id));

  const itemsRaw = await db
    .select()
    .from(groupItems)
    .where(eq(groupItems.groupId, group.id));

  // Combined strictest safety rules across EVERY participant
  let combinedDiet: Diet = "nonveg";
  let combinedAllergens: string[] = [];
  for (const p of participants) {
    combinedDiet = stricterDiet(combinedDiet, p.diet as Diet);
    combinedAllergens = mergeAllergens(combinedAllergens, p.allergens ?? []);
  }

  const items = [];
  let totalAmount = 0;
  for (const item of itemsRaw) {
    const [dish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, item.dishId))
      .limit(1);
    const participant = participants.find((p) => p.id === item.participantId);
    const lineTotal = (dish?.price ?? item.unitPrice) * item.quantity;
    totalAmount += lineTotal;
    items.push({
      id: item.id,
      dish_id: item.dishId,
      dish_name: dish?.name ?? item.dishId,
      participant_id: item.participantId,
      participant_name: participant?.name ?? "Guest",
      quantity: item.quantity,
      unit_price: dish?.price ?? item.unitPrice,
      line_total: lineTotal,
    });
  }

  let restaurantName: string | null = null;
  if (group.restaurantId) {
    const [rest] = await db
      .select({ name: restaurants.name })
      .from(restaurants)
      .where(eq(restaurants.id, group.restaurantId))
      .limit(1);
    restaurantName = rest?.name ?? null;
  }

  return {
    id: group.id,
    code: group.code,
    title: group.title,
    city: group.city,
    status: group.status,
    restaurant_id: group.restaurantId,
    restaurant_name: restaurantName,
    combined_diet: combinedDiet,
    combined_allergens: combinedAllergens,
    participants: participants.map((p) => ({
      id: p.id,
      name: p.name,
      diet: p.diet,
      allergens: p.allergens,
    })),
    items,
    total_amount: totalAmount,
    expires_at: group.expiresAt.toISOString(),
  };
}

export async function joinGroupOrder(
  db: TwiggyDb,
  code: string,
  input: { name: string; diet: Diet; allergens: string[] }
) {
  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.code, code.toUpperCase()))
    .limit(1);

  if (!group || group.status !== "OPEN") {
    throw new AppError({
      code: "GROUP_CLOSED",
      message: "This group order is not open for joining.",
      httpStatus: 409,
      recovery: "Ask the host to create a new group order link.",
    });
  }

  const normalized = normalizeAllergens(input.allergens);
  const participantId = generateId();
  await db.insert(groupParticipants).values({
    id: participantId,
    groupId: group.id,
    name: input.name.trim(),
    diet: input.diet,
    allergens: normalized,
  });

  // Check if any existing group items now violate the newly joined participant's rules
  const existingItems = await db
    .select()
    .from(groupItems)
    .where(eq(groupItems.groupId, group.id));
  const warnings: string[] = [];
  for (const item of existingItems) {
    const [dish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, item.dishId))
      .limit(1);
    if (!dish) continue;
    const check = checkDishSafety(
      {
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        allergens: dish.allergens,
      },
      input.diet,
      normalized
    );
    if (!check.allowed) {
      // Remove unsafe item automatically to preserve group-wide safety invariant!
      await db.delete(groupItems).where(eq(groupItems.id, item.id));
      warnings.push(
        `Removed "${dish.name}" because it conflicts with ${input.name}'s dietary/allergen safety rules (${check.reason}).`
      );
    }
  }

  const details = await getGroupOrderDetails(db, code);
  return { ...details, participant_id: participantId, warnings };
}

export async function addGroupItem(
  db: TwiggyDb,
  code: string,
  input: {
    participant_id: string;
    dish_id: string;
    quantity: number;
    now?: Date;
  }
) {
  const details = await getGroupOrderDetails(db, code);
  if (details.status !== "OPEN") {
    throw new AppError({
      code: "GROUP_CLOSED",
      message: "This group order is no longer open.",
      httpStatus: 409,
      recovery: "Start a new group order.",
    });
  }

  const participant = details.participants.find(
    (p) => p.id === input.participant_id
  );
  if (!participant) {
    throw new AppError({
      code: "PARTICIPANT_NOT_FOUND",
      message: "Join the group order before adding items.",
      httpStatus: 404,
      recovery: "Submit your name, diet, and allergens to join first.",
    });
  }

  if (input.quantity === 0) {
    await db
      .delete(groupItems)
      .where(
        and(
          eq(groupItems.groupId, details.id),
          eq(groupItems.participantId, input.participant_id),
          eq(groupItems.dishId, input.dish_id)
        )
      );
    return getGroupOrderDetails(db, code);
  }

  const [dish] = await db
    .select()
    .from(dishes)
    .where(eq(dishes.id, input.dish_id))
    .limit(1);
  if (!dish) {
    throw new AppError({
      code: "DISH_NOT_FOUND",
      message: `Dish "${input.dish_id}" not found.`,
      httpStatus: 404,
      recovery: "Choose a valid dish ID.",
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
      message: "Restaurant not found.",
      httpStatus: 404,
      recovery: "Choose a dish from an active restaurant.",
    });
  }

  const openCheck = isRestaurantAcceptingOrders(
    { isOpen: rest.isOpen, openHours: rest.openHours },
    input.now ?? new Date()
  );
  if (!openCheck.accepting) {
    throw new AppError({
      code: "RESTAURANT_CLOSED",
      message: `${rest.name} is closed right now. ${openCheck.reason}`,
      httpStatus: 409,
      recovery: "Pick a restaurant currently open in IST.",
    });
  }

  if (details.restaurant_id && details.restaurant_id !== rest.id) {
    throw new AppError({
      code: "DIFFERENT_RESTAURANT",
      message: `This group order is already locked to restaurant ${details.restaurant_id}.`,
      httpStatus: 409,
      recovery: `Choose a dish from ${details.restaurant_name ?? details.restaurant_id}.`,
    });
  }

  // Enforce combined strictest diet & UNION of allergens across ALL participants!
  const safety = checkDishSafety(
    {
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: dish.allergens,
    },
    details.combined_diet,
    details.combined_allergens
  );
  if (!safety.allowed) {
    throw new AppError({
      code: safety.code ?? "GROUP_SAFETY_VIOLATION",
      message: `Blocked "${dish.name}" for the group: ${safety.reason} (group requires diet=${details.combined_diet}, allergens=[${details.combined_allergens.join(", ")}]).`,
      httpStatus: 422,
      recovery:
        "Pick a dish that is safe for EVERY participant in the group order.",
    });
  }

  if (!details.restaurant_id) {
    await db
      .update(groupOrders)
      .set({ restaurantId: rest.id })
      .where(eq(groupOrders.id, details.id));
  }

  await db.insert(groupItems).values({
    id: generateId(),
    groupId: details.id,
    participantId: input.participant_id,
    dishId: dish.id,
    restaurantId: rest.id,
    quantity: input.quantity,
    unitPrice: dish.price,
  });

  return getGroupOrderDetails(db, code);
}
