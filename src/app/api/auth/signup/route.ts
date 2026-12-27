import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { signupUser } from "@/services/auth";
import { jsonError, setSessionCookie } from "@/lib/http-auth";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const db = await getDb();
    const { user, sessionToken, expiresAt } = await signupUser(db, body);
    const res = NextResponse.json({ user }, { status: 201 });
    return setSessionCookie(res, sessionToken, expiresAt);
  } catch (err) {
    return jsonError(err);
  }
}
