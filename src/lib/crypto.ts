import crypto from "crypto";
import bcrypt from "bcryptjs";

const BCRYPT_ROUNDS = 10;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  plain: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * Generates an opaque, cryptographically random bearer/session token.
 * We never store this raw token in the database — only its SHA-256 hash.
 */
export function generateRawToken(prefix = "twg"): string {
  return `${prefix}_${crypto.randomBytes(32).toString("base64url")}`;
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function generateId(): string {
  return crypto.randomUUID();
}

export function generateShortCode(length = 8): string {
  return crypto
    .randomBytes(Math.ceil((length * 3) / 4))
    .toString("base64url")
    .slice(0, length)
    .toUpperCase();
}

/**
 * Computes a deterministic SHA-256 hash over cart items, prices, total, and
 * delivery address. Any change to any field produces a different hash and
 * invalidates previously issued confirmation IDs.
 */
export function computeCartHash(input: {
  userId: string;
  restaurantId: string;
  deliveryAddress: string;
  deliveryLat: number;
  deliveryLng: number;
  totalAmount: number;
  items: Array<{ dishId: string; quantity: number; unitPrice: number }>;
}): string {
  const sortedItems = [...input.items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((item) => ({
      dishId: item.dishId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    }));

  const canonical = JSON.stringify({
    userId: input.userId,
    restaurantId: input.restaurantId,
    deliveryAddress: input.deliveryAddress,
    deliveryLat: Number(input.deliveryLat.toFixed(6)),
    deliveryLng: Number(input.deliveryLng.toFixed(6)),
    totalAmount: input.totalAmount,
    items: sortedItems,
  });

  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}
