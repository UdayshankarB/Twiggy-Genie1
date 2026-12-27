import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { addGroupItem } from "@/services/group";
import { jsonError } from "@/lib/http-auth";

const GroupItemSchema = z.object({
  participant_id: z.string().min(1),
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(20),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = GroupItemSchema.parse(await req.json());
    const db = await getDb();
    const result = await addGroupItem(db, code, body);
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
