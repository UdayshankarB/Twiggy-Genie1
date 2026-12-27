import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { listUserConversations, getOrCreateConversation } from "@/services/conversations";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

export async function GET(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const db = await getDb();
    const list = await listUserConversations(db, user.id);
    return NextResponse.json({ conversations: list });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const db = await getDb();
    const conv = await getOrCreateConversation(db, user.id, null);
    return NextResponse.json({ conversation: conv }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
