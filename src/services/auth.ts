import { eq, and, isNull, gt } from "drizzle-orm";
import { z } from "zod";
import type { TwiggyDb } from "@/db";
import { users, authTokens } from "@/db/schema";
import {
  CITIES,
  CITY_CENTRES,
  DIETS,
  MCP_TOKEN_TTL_MS,
  SESSION_TTL_MS,
  type City,
  type Diet,
} from "@/lib/constants";
import {
  generateId,
  generateRawToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "@/lib/crypto";
import { AppError } from "@/lib/errors";
import { normalizeAllergens } from "./safety";

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  city: City;
  address_line: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  default_budget: number | null;
  language_preference: "en";
  is_eval_user: boolean;
}

export function toPublicUser(row: typeof users.$inferSelect): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: (CITIES.includes(row.city as City) ? row.city : "Bengaluru") as City,
    address_line: row.addressLine,
    lat: row.lat,
    lng: row.lng,
    diet: (DIETS.includes(row.diet as Diet) ? row.diet : "veg") as Diet,
    allergens: row.allergens ?? [],
    default_budget: row.defaultBudget ?? null,
    language_preference: "en",
    is_eval_user: row.isEvalUser,
  };
}

export const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6, "Password must be at least 6 characters."),
  name: z.string().min(1).max(80).optional(),
  city: z.enum(CITIES).default("Bengaluru"),
  address_line: z.string().min(3).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: z.enum(DIETS).default("veg"),
  allergens: z.array(z.string()).default([]),
  default_budget: z.number().int().positive().max(100000).nullable().optional(),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const ProfileUpdateSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.enum(CITIES).optional(),
  address_line: z.string().min(3).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: z.enum(DIETS).optional(),
  allergens: z.array(z.string()).optional(),
  default_budget: z.number().int().positive().max(100000).nullable().optional(),
});

export const EvalTokenSchema = z.object({
  diet: z.enum(DIETS).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.enum(CITIES).default("Bengaluru"),
  budget: z.number().int().positive().max(100000).nullable().optional(),
});

async function issueToken(
  db: TwiggyDb,
  userId: string,
  kind: "session" | "mcp",
  label = ""
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateRawToken(kind === "session" ? "twgs" : "twgm");
  const tokenHash = hashToken(rawToken);
  const ttl = kind === "session" ? SESSION_TTL_MS : MCP_TOKEN_TTL_MS;
  const expiresAt = new Date(Date.now() + ttl);

  await db.insert(authTokens).values({
    id: generateId(),
    userId,
    tokenHash,
    kind,
    label,
    expiresAt,
  });

  return { rawToken, expiresAt };
}

export async function signupUser(
  db: TwiggyDb,
  input: z.input<typeof SignupSchema>
): Promise<{ user: PublicUser; sessionToken: string; expiresAt: Date }> {
  const parsed = SignupSchema.parse(input);
  const email = parsed.email.trim().toLowerCase();

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existing.length > 0) {
    throw new AppError({
      code: "EMAIL_TAKEN",
      message: "An account with this email already exists.",
      httpStatus: 409,
      recovery: "Try logging in instead, or sign up with a different email.",
    });
  }

  const centre = CITY_CENTRES[parsed.city];
  const id = generateId();
  const passwordHash = await hashPassword(parsed.password);

  const [created] = await db
    .insert(users)
    .values({
      id,
      email,
      passwordHash,
      name: parsed.name ?? email.split("@")[0],
      city: parsed.city,
      addressLine: parsed.address_line ?? centre.address,
      lat: parsed.lat ?? centre.lat,
      lng: parsed.lng ?? centre.lng,
      diet: parsed.diet,
      allergens: normalizeAllergens(parsed.allergens),
      defaultBudget: parsed.default_budget ?? null,
      languagePreference: "en",
      isEvalUser: false,
    })
    .returning();

  const { rawToken, expiresAt } = await issueToken(db, id, "session", "web-signup");
  return { user: toPublicUser(created), sessionToken: rawToken, expiresAt };
}

export async function loginUser(
  db: TwiggyDb,
  input: z.input<typeof LoginSchema>
): Promise<{ user: PublicUser; sessionToken: string; expiresAt: Date }> {
  const parsed = LoginSchema.parse(input);
  const email = parsed.email.trim().toLowerCase();

  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (!row) {
    throw new AppError({
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password.",
      httpStatus: 401,
      recovery: "Double-check your email and password, or create a new account.",
    });
  }

  const ok = await verifyPassword(parsed.password, row.passwordHash);
  if (!ok) {
    throw new AppError({
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password.",
      httpStatus: 401,
      recovery: "Double-check your email and password, or create a new account.",
    });
  }

  const { rawToken, expiresAt } = await issueToken(db, row.id, "session", "web-login");
  return { user: toPublicUser(row), sessionToken: rawToken, expiresAt };
}

export async function revokeToken(db: TwiggyDb, rawToken: string): Promise<void> {
  const tokenHash = hashToken(rawToken);
  await db
    .update(authTokens)
    .set({ revokedAt: new Date() })
    .where(eq(authTokens.tokenHash, tokenHash));
}

export async function authenticateToken(
  db: TwiggyDb,
  rawToken: string | null | undefined,
  allowedKinds: Array<"session" | "mcp"> = ["session", "mcp"]
): Promise<PublicUser | null> {
  if (!rawToken || !rawToken.trim()) return null;
  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();

  const [tokenRow] = await db
    .select()
    .from(authTokens)
    .where(
      and(
        eq(authTokens.tokenHash, tokenHash),
        isNull(authTokens.revokedAt),
        gt(authTokens.expiresAt, now)
      )
    )
    .limit(1);

  if (!tokenRow) return null;
  if (!allowedKinds.includes(tokenRow.kind as "session" | "mcp")) return null;

  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.id, tokenRow.userId))
    .limit(1);

  return userRow ? toPublicUser(userRow) : null;
}

export async function createMcpTokenForUser(
  db: TwiggyDb,
  userId: string,
  label = "user-mcp-token"
): Promise<{ token: string; expires_at: string }> {
  const { rawToken, expiresAt } = await issueToken(db, userId, "mcp", label);
  return { token: rawToken, expires_at: expiresAt.toISOString() };
}

/**
 * Used by POST /api/eval/token:
 * Creates a fresh isolated user with the city centre as their delivery address
 * and returns an opaque MCP bearer token (only its SHA-256 hash is stored).
 */
export async function createEvalUserAndToken(
  db: TwiggyDb,
  input: z.input<typeof EvalTokenSchema>
): Promise<{ token: string; user: PublicUser; expires_at: string }> {
  const parsed = EvalTokenSchema.parse(input);
  const id = generateId();
  const centre = CITY_CENTRES[parsed.city];
  const email = `eval-${id.slice(0, 12)}@twiggy.local`;
  const passwordHash = await hashPassword(generateRawToken("pw"));

  const [created] = await db
    .insert(users)
    .values({
      id,
      email,
      passwordHash,
      name: `Eval User (${parsed.city})`,
      city: parsed.city,
      addressLine: centre.address,
      lat: centre.lat,
      lng: centre.lng,
      diet: parsed.diet,
      allergens: normalizeAllergens(parsed.allergens),
      defaultBudget: parsed.budget ?? null,
      languagePreference: "en",
      isEvalUser: true,
    })
    .returning();

  const { rawToken, expiresAt } = await issueToken(db, id, "mcp", "eval-token");
  return {
    token: rawToken,
    user: toPublicUser(created),
    expires_at: expiresAt.toISOString(),
  };
}

export async function getUserById(
  db: TwiggyDb,
  userId: string
): Promise<PublicUser | null> {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row ? toPublicUser(row) : null;
}

export async function updateUserProfile(
  db: TwiggyDb,
  userId: string,
  input: z.input<typeof ProfileUpdateSchema>
): Promise<PublicUser> {
  const parsed = ProfileUpdateSchema.parse(input);
  const current = await getUserById(db, userId);
  if (!current) {
    throw new AppError({
      code: "USER_NOT_FOUND",
      message: "User not found.",
      httpStatus: 404,
      recovery: "Log in again.",
    });
  }

  const nextCity = parsed.city ?? current.city;
  const centre = CITY_CENTRES[nextCity];
  const cityChanged = parsed.city && parsed.city !== current.city;

  const [updated] = await db
    .update(users)
    .set({
      name: parsed.name ?? current.name,
      city: nextCity,
      addressLine:
        parsed.address_line ??
        (cityChanged ? centre.address : current.address_line),
      lat: parsed.lat ?? (cityChanged ? centre.lat : current.lat),
      lng: parsed.lng ?? (cityChanged ? centre.lng : current.lng),
      diet: parsed.diet ?? current.diet,
      allergens:
        parsed.allergens !== undefined
          ? normalizeAllergens(parsed.allergens)
          : current.allergens,
      defaultBudget:
        parsed.default_budget !== undefined
          ? parsed.default_budget
          : current.default_budget,
      languagePreference: "en",
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();

  return toPublicUser(updated);
}
