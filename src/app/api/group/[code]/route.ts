import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getGroupOrderDetails } from "@/services/group";
import { jsonError } from "@/lib/http-auth";

export async function GET(
  _req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const db = await getDb();
    const group = await getGroupOrderDetails(db, code);
    return NextResponse.json(group);
  } catch (err) {
    return jsonError(err);
  }
}
