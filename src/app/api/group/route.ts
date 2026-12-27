import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { createGroupOrder } from "@/services/group";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const body = await req.json().catch(() => ({}));
    const db = await getDb();
    const group = await createGroupOrder(db, user, {
      title: body.title,
      restaurant_id: body.restaurant_id ?? null,
    });
    return NextResponse.json(group, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
