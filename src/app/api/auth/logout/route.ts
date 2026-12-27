import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { SESSION_COOKIE_NAME } from "@/lib/constants";
import { revokeToken } from "@/services/auth";
import { clearSessionCookie, jsonError } from "@/lib/http-auth";

export async function POST() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      const db = await getDb();
      await revokeToken(db, token);
    }
    const res = NextResponse.json({ ok: true });
    return clearSessionCookie(res);
  } catch (err) {
    return jsonError(err);
  }
}
