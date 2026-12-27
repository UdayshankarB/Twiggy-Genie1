import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, type TwiggyDb } from "@/db";
import { authTokens, users } from "@/db/schema";
import {
  signupUser,
  loginUser,
  authenticateToken,
  revokeToken,
  updateUserProfile,
  createEvalUserAndToken,
} from "@/services/auth";
import { addToCart, viewCart } from "@/services/cart";

describe("Phase 2: Auth, sessions, profiles, and eval tokens", () => {
  let db: TwiggyDb;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const setup = await createTestDb({ seed: true });
    db = setup.db;
    close = setup.close;
  });

  afterAll(async () => {
    await close();
  });

  it("hashes passwords and stores only SHA-256 hashes of session tokens", async () => {
    const { user, sessionToken } = await signupUser(db, {
      email: "alice@example.com",
      password: "secret-password-123",
      name: "Alice",
      city: "Bengaluru",
      diet: "veg",
      allergens: ["peanuts"],
      default_budget: 450,
    });

    expect(user.allergens).toEqual(["peanut"]); // normalized!
    expect(user.default_budget).toBe(450);

    const [dbUser] = await db.select().from(users).where(eq(users.id, user.id));
    expect(dbUser.passwordHash).not.toBe("secret-password-123");
    expect(dbUser.passwordHash.startsWith("$2")).toBe(true);

    // Raw token must NOT be stored anywhere in auth_tokens
    const tokens = await db
      .select()
      .from(authTokens)
      .where(eq(authTokens.userId, user.id));
    expect(tokens.length).toBe(1);
    expect(tokens[0].tokenHash).not.toBe(sessionToken);
    expect(tokens[0].tokenHash).toMatch(/^[a-f0-9]{64}$/);

    // Authenticating with raw token succeeds
    const authed = await authenticateToken(db, sessionToken, ["session"]);
    expect(authed?.id).toBe(user.id);

    // Revoking invalidates token
    await revokeToken(db, sessionToken);
    expect(await authenticateToken(db, sessionToken, ["session"])).toBeNull();
  });

  it("logs in with correct password and rejects wrong password", async () => {
    const { user, sessionToken } = await loginUser(db, {
      email: "alice@example.com",
      password: "secret-password-123",
    });
    expect(user.email).toBe("alice@example.com");
    expect(await authenticateToken(db, sessionToken)).not.toBeNull();

    await expect(
      loginUser(db, { email: "alice@example.com", password: "wrong" })
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  });

  it("updates profile cleanly including city centre fallback", async () => {
    const { user } = await createEvalUserAndToken(db, {
      diet: "nonveg",
      allergens: [],
      city: "Mumbai",
      budget: 500,
    });
    const updated = await updateUserProfile(db, user.id, {
      city: "Delhi",
      diet: "jain",
      allergens: ["dairy", "soy"],
    });
    expect(updated.city).toBe("Delhi");
    expect(updated.diet).toBe("jain");
    expect(updated.allergens).toEqual(["dairy", "soy"]);
    expect(updated.address_line).toContain("Delhi");
  });

  it("creates fresh eval users usable as MCP bearer tokens with isolated carts", async () => {
    const evalA = await createEvalUserAndToken(db, {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 300,
    });
    const evalB = await createEvalUserAndToken(db, {
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    expect(evalA.user.id).not.toBe(evalB.user.id);
    const authedA = await authenticateToken(db, evalA.token, ["mcp"]);
    expect(authedA?.id).toBe(evalA.user.id);
    // MCP token should NOT be accepted as a web session cookie token
    expect(await authenticateToken(db, evalA.token, ["session"])).toBeNull();

    // Cart isolation check at 12:00 IST (within 10:00-23:00 open hours)
    const noonIst = new Date("2026-12-24T06:30:00.000Z"); // 12:00 IST
    await addToCart(db, evalA.user, {
      dish_id: "D0001", // Mysore Masala Dosa at R001 (veg, no allergens)
      quantity: 1,
      now: noonIst,
    });

    const cartA = await viewCart(db, evalA.user, { now: noonIst });
    const cartB = await viewCart(db, evalB.user, { now: noonIst });
    expect(cartA.items.length).toBe(1);
    expect(cartB.items.length).toBe(0);
  });
});
