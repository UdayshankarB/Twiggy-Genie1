import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { createEvalUserAndToken } from "@/services/auth";
import { jsonError } from "@/lib/http-auth";

/**
 * POST /api/eval/token
 * Body: { diet, allergens, city, budget? }
 * Creates a fresh isolated user at the city centre and returns { token } usable
 * as an MCP Authorization: Bearer <token>. Only the SHA-256 hash is stored.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const db = await getDb();
    const { token, user, expires_at } = await createEvalUserAndToken(db, body);
    return NextResponse.json(
      {
        token,
        user_id: user.id,
        city: user.city,
        address: user.address_line,
        diet: user.diet,
        allergens: user.allergens,
        budget: user.default_budget,
        expires_at,
      },
      { status: 201 }
    );
  } catch (err) {
    return jsonError(err);
  }
}
