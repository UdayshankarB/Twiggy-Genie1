import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { trackOrder } from "@/services/orders";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();
    const { id } = await context.params;
    const db = await getDb();
    const order = await trackOrder(db, user, id);
    return NextResponse.json(order);
  } catch (err) {
    return jsonError(err);
  }
}
