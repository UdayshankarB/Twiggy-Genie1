import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { updateUserProfile } from "@/services/auth";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

export async function GET(req: Request) {
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();
  return NextResponse.json({ user });
}

export async function PATCH(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const body = await req.json();
    const db = await getDb();
    const updated = await updateUserProfile(db, user.id, body);
    return NextResponse.json({ user: updated });
  } catch (err) {
    return jsonError(err);
  }
}
