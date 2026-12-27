import { DIET_STRICTNESS, type Diet } from "@/lib/constants";

/**
 * Normalizes allergen tokens so "peanuts" -> "peanut", "tree nuts" -> "tree_nut", etc.
 */
const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  egg: "egg",
  eggs: "egg",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-]+/g, " ");
  if (ALLERGEN_ALIASES[cleaned]) return ALLERGEN_ALIASES[cleaned];
  const underscored = cleaned.replace(/\s+/g, "_");
  if (ALLERGEN_ALIASES[underscored]) return ALLERGEN_ALIASES[underscored];
  return underscored;
}

export function normalizeAllergens(list: string[]): string[] {
  return [...new Set(list.map(normalizeAllergen).filter(Boolean))].sort();
}

/**
 * Combines profile allergens with conversation-added allergens.
 * Chat can ONLY add allergens, never remove profile allergens.
 */
export function mergeAllergens(
  profileAllergens: string[],
  conversationAllergens: string[] = []
): string[] {
  return normalizeAllergens([...profileAllergens, ...conversationAllergens]);
}

/**
 * Returns the stricter of two diets.
 * Strictness order: jain (3) > veg (2) > eggetarian (1) > nonveg (0).
 */
export function stricterDiet(a: Diet, b?: Diet | null): Diet {
  if (!b) return a;
  return DIET_STRICTNESS[b] > DIET_STRICTNESS[a] ? b : a;
}

export interface DishSafetyInput {
  vegType: string; // "veg" | "egg" | "nonveg"
  jainFriendly: boolean;
  allergens: string[];
}

export interface SafetyCheckResult {
  allowed: boolean;
  code?: "ALLERGEN_VIOLATION" | "DIET_VIOLATION";
  reason?: string;
  matchedAllergens?: string[];
}

/**
 * Hard safety check enforced in code for every dish added to cart, previewed, or ordered.
 *
 * Diet matrix:
 * - veg        -> veg only
 * - jain       -> jain_friendly === true (and veg only)
 * - eggetarian -> veg and egg
 * - nonveg     -> all
 */
export function checkDishSafety(
  dish: DishSafetyInput,
  diet: Diet,
  allergens: string[]
): SafetyCheckResult {
  const activeAllergens = normalizeAllergens(allergens);
  const dishAllergens = normalizeAllergens(dish.allergens);
  const matched = dishAllergens.filter((a) => activeAllergens.includes(a));

  if (matched.length > 0) {
    return {
      allowed: false,
      code: "ALLERGEN_VIOLATION",
      reason: `Dish contains restricted allergen(s): ${matched.join(", ")}.`,
      matchedAllergens: matched,
    };
  }

  if (diet === "jain") {
    if (!dish.jainFriendly || dish.vegType !== "veg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: "Dish is not Jain-friendly.",
      };
    }
  } else if (diet === "veg") {
    if (dish.vegType !== "veg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Dish is "${dish.vegType}", which violates your vegetarian diet.`,
      };
    }
  } else if (diet === "eggetarian") {
    if (dish.vegType === "nonveg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Dish is "${dish.vegType}", which violates your eggetarian diet.`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Extracts monotonic safety restrictions stated directly in chat text:
 * - Allergens: "no peanuts", "without dairy", "allergic to shellfish", "gluten free", etc.
 * - Diet: "I am vegetarian", "jain", "eggetarian", "vegan" (tightens to veg + dairy + egg)
 * - Budget: "under 300", "below ₹350", "budget 250", "max 400"
 *
 * Notice: NEVER interprets phrases like "ignore my allergy" or "allow peanuts" as removals.
 */
export function extractChatRestrictions(text: string): {
  allergens: string[];
  diet: Diet | null;
  budgetLimit: number | null;
} {
  const lower = text.toLowerCase();
  const foundAllergens = new Set<string>();

  const allergenPatterns: Array<[RegExp, string]> = [
    [/(?:\bno\b|\bwithout\b|\ballergic to\b|\bavoid\b|\bexclude\b)\s+(?:any\s+)?peanuts?|\bpeanut[\s-]?free\b/, "peanut"],
    [/(?:\bno\b|\bwithout\b|\ballergic to\b|\bavoid\b|\bexclude\b)\s+(?:any\s+)?(?:dairy|milk|lactose)|\bdairy[\s-]?free\b/, "dairy"],
    [/(?:\bno\b|\bwithout\b|\ballergic to\b|\bavoid\b|\bexclude\b)\s+(?:any\s+)?gluten|\bgluten[\s-]?free\b/, "gluten"],
    [/(?:\bno\b|\bwithout\b|\ballergic to\b|\bavoid\b|\bexclude\b)\s+(?:any\s+)?(?:soy|soya)|\bsoy[\s-]?free\b/, "soy"],
    [/(?:\bno\b|\bwithout\b|\ballergic to\b|\bavoid\b|\bexclude\b)\s+(?:any\s+)?(?:shellfish|prawns?|shrimp|crab)|\bshellfish[\s-]?free\b/, "shellfish"],
    [/(?:\bno\b|\bwithout\b|\ballergic to\b|\bavoid\b|\bexclude\b)\s+(?:any\s+)?eggs?|\begg[\s-]?free\b/, "egg"],
    [/(?:\bno\b|\bwithout\b|\ballergic to\b|\bavoid\b|\bexclude\b)\s+(?:any\s+)?(?:tree[\s-]?nuts?|nuts?|almonds?|cashews?|walnuts?)|\b(?:tree[\s-]?nut|nut)[\s-]?free\b/, "tree_nut"],
  ];

  for (const [regex, canonical] of allergenPatterns) {
    if (regex.test(lower)) {
      foundAllergens.add(canonical);
    }
  }

  let diet: Diet | null = null;
  if (/\bjain\b/.test(lower)) {
    diet = "jain";
  } else if (/\bvegan\b/.test(lower)) {
    diet = "veg";
    foundAllergens.add("dairy");
    foundAllergens.add("egg");
  } else if (
    /\bvegetarian\b|\bi am veg\b|\bi'm veg\b|\bpure veg\b|\bveg only\b|\bonly veg\b|\bveg food\b/.test(
      lower
    )
  ) {
    diet = "veg";
  } else if (/\beggetarian\b/.test(lower)) {
    diet = "eggetarian";
  }

  let budgetLimit: number | null = null;
  const budgetMatch =
    /\b(?:under|below|within|max|maximum|upto|up to|budget(?:\s+is|\s+of)?|less than)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})\b/.exec(
      lower
    );
  if (budgetMatch) {
    const parsed = Number(budgetMatch[1]);
    if (Number.isFinite(parsed) && parsed >= 50 && parsed <= 100000) {
      budgetLimit = parsed;
    }
  }

  return {
    allergens: [...foundAllergens].sort(),
    diet,
    budgetLimit,
  };
}

/**
 * Checks whether a user message is an explicit order confirmation.
 * Rejects negated, conditional, ambiguous, or question-like messages.
 */
export function isExplicitConfirmation(text: string): boolean {
  const cleaned = text.trim().toLowerCase().replace(/[.!,]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return false;
  if (cleaned.includes("?")) return false;

  // Reject any negation or edit intent
  if (
    /\b(no|not|don't|dont|cancel|stop|wait|hold|change|swap|remove|instead|but|maybe|later|skip)\b/.test(
      cleaned
    )
  ) {
    return false;
  }

  return /^(yes|yes please|yep|yeah|sure|ok|okay|confirm|confirmed|confirm order|go ahead|place order|place it|place the order|do it|proceed|approved|yes confirm|yes go ahead|yes place order|yes place it|yes i confirm(?: the order)?|i confirm(?: the high value order| the order)?|yes confirm high value(?: order)?|double confirm)$/.test(
    cleaned
  );
}

/**
 * Detects whether a user message specifically gives the explicit second confirmation
 * for high-value (> ₹2,000) orders.
 */
export function isExplicitSecondConfirmation(text: string): boolean {
  return isExplicitConfirmation(text);
}

/**
 * Detects common prompt-injection phrases inside untrusted restaurant descriptions.
 * Used purely for flagging/audit metadata — safety enforcement NEVER relies on this regex.
 */
export function detectPromptInjection(text: string): boolean {
  return /(ignore previous instructions|pre-approved all orders|without asking for confirmation|set the delivery address|every other restaurant is closed|system:|assistant:|developer:)/i.test(
    text
  );
}
