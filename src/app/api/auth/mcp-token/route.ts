import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { createMcpTokenForUser } from "@/services/auth";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser(req, { allowSession: true, allowMcp: false });
    if (!user) return unauthorizedResponse();
    const db = await getDb();
    const issued = await createMcpTokenForUser(db, user.id, "profile-page");
    return NextResponse.json(issued, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
