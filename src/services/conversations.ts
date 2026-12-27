import { eq, and, desc } from "drizzle-orm";
import type { TwiggyDb } from "@/db";
import { conversations, type StoredChatMessage } from "@/db/schema";
import { generateId } from "@/lib/crypto";
import type { Diet } from "@/lib/constants";
import {
  extractChatRestrictions,
  mergeAllergens,
  stricterDiet,
} from "./safety";
import type { PublicUser } from "./auth";

export type ConversationRow = typeof conversations.$inferSelect;

export async function getOrCreateConversation(
  db: TwiggyDb,
  userId: string,
  conversationId?: string | null
): Promise<ConversationRow> {
  if (conversationId) {
    const [existing] = await db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.userId, userId)
        )
      )
      .limit(1);
    if (existing) return existing;
  }

  const [created] = await db
    .insert(conversations)
    .values({
      id: generateId(),
      userId,
      title: "New order",
      extraAllergens: [],
      messages: [],
    })
    .returning();
  return created;
}

export async function listUserConversations(
  db: TwiggyDb,
  userId: string
): Promise<ConversationRow[]> {
  return db
    .select()
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.updatedAt))
    .limit(20);
}

/**
 * Applies monotonic chat restrictions from the user's message:
 * - Allergens are UNIONED (never removed)
 * - Diet can only become STRICTER (never loosened)
 * - Stated budget updates budgetLimit (or tightens if already set? Let latest explicit limit apply only if user states a lower/explicit one)
 */
export async function applyChatRestrictions(
  db: TwiggyDb,
  conversation: ConversationRow,
  userMessageText: string
): Promise<{
  conversation: ConversationRow;
  extracted: ReturnType<typeof extractChatRestrictions>;
}> {
  const extracted = extractChatRestrictions(userMessageText);
  const nextAllergens = mergeAllergens(
    conversation.extraAllergens ?? [],
    extracted.allergens
  );
  const nextDiet = extracted.diet
    ? stricterDiet(
        (conversation.stricterDiet as Diet | null) ?? "nonveg",
        extracted.diet
      )
    : conversation.stricterDiet;
  const nextBudget =
    extracted.budgetLimit !== null
      ? extracted.budgetLimit
      : conversation.budgetLimit;

  const [updated] = await db
    .update(conversations)
    .set({
      extraAllergens: nextAllergens,
      stricterDiet: nextDiet,
      budgetLimit: nextBudget,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, conversation.id))
    .returning();

  return { conversation: updated, extracted };
}

export function getEffectiveConstraints(
  user: PublicUser,
  conversation?: ConversationRow | null
): {
  diet: Diet;
  allergens: string[];
  budgetLimit: number | null;
} {
  const diet = stricterDiet(
    user.diet,
    (conversation?.stricterDiet as Diet | null) ?? null
  );
  const allergens = mergeAllergens(
    user.allergens,
    conversation?.extraAllergens ?? []
  );
  // Explicit chat budget overrides default profile budget if set; otherwise use profile default
  const budgetLimit =
    conversation?.budgetLimit ?? user.default_budget ?? null;

  return { diet, allergens, budgetLimit };
}

export async function beginConversationTurn(
  db: TwiggyDb,
  conversationId: string,
  turnId: string
): Promise<ConversationRow> {
  const [updated] = await db
    .update(conversations)
    .set({
      currentTurnId: turnId,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, conversationId))
    .returning();
  return updated;
}

export async function recordPreviewInTurn(
  db: TwiggyDb,
  conversationId: string,
  turnId: string,
  confirmationId: string
): Promise<void> {
  await db
    .update(conversations)
    .set({
      previewTurnId: turnId,
      lastPreviewConfirmationId: confirmationId,
      lastPreviewedAt: new Date(),
      // New preview resets any previous user confirmation
      lastUserConfirmedConfirmationId: null,
      lastUserSecondConfirmed: false,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, conversationId));
}

export async function recordUserConfirmation(
  db: TwiggyDb,
  conversationId: string,
  confirmationId: string,
  secondConfirmed: boolean
): Promise<void> {
  await db
    .update(conversations)
    .set({
      lastUserConfirmedConfirmationId: confirmationId,
      lastUserSecondConfirmed: secondConfirmed,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, conversationId));
}

export async function clearPendingPreview(
  db: TwiggyDb,
  conversationId: string
): Promise<void> {
  await db
    .update(conversations)
    .set({
      lastPreviewConfirmationId: null,
      lastUserConfirmedConfirmationId: null,
      lastUserSecondConfirmed: false,
      previewTurnId: null,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, conversationId));
}

export async function appendConversationMessages(
  db: TwiggyDb,
  conversationId: string,
  newMessages: StoredChatMessage[],
  title?: string
): Promise<void> {
  const [row] = await db
    .select({ messages: conversations.messages, title: conversations.title })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);
  if (!row) return;

  const merged = [...(row.messages ?? []), ...newMessages];
  await db
    .update(conversations)
    .set({
      messages: merged,
      title: row.title === "New order" && title ? title.slice(0, 60) : row.title,
      updatedAt: new Date(),
    })
    .where(eq(conversations.id, conversationId));
}
