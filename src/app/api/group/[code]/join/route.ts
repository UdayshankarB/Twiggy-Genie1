import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { joinGroupOrder } from "@/services/group";
import { DIETS } from "@/lib/constants";
import { jsonError } from "@/lib/http-auth";

const JoinSchema = z.object({
  name: z.string().min(1).max(60),
  diet: z.enum(DIETS).default("veg"),
  allergens: z.array(z.string()).default([]),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = JoinSchema.parse(await req.json());
    const db = await getDb();
    const result = await joinGroupOrder(db, code, body);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
