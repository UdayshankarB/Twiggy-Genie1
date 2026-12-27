import { eq, desc } from "drizzle-orm";
import type { TwiggyDb } from "@/db";
import { toolLogs } from "@/db/schema";
import { generateId } from "@/lib/crypto";

export interface LogToolCallInput {
  userId: string;
  conversationId?: string | null;
  source: "mcp" | "genie" | "rest" | "eval";
  toolName: string;
  input: Record<string, unknown>;
  output?: unknown;
  ok: boolean;
  errorCode?: string | null;
  durationMs: number;
}

export async function logToolCall(
  db: TwiggyDb,
  entry: LogToolCallInput
): Promise<void> {
  await db.insert(toolLogs).values({
    id: generateId(),
    userId: entry.userId,
    conversationId: entry.conversationId ?? null,
    source: entry.source,
    toolName: entry.toolName,
    input: entry.input,
    output: entry.output ?? null,
    ok: entry.ok,
    errorCode: entry.errorCode ?? null,
    durationMs: entry.durationMs,
  });
}

export async function getUserToolLogs(
  db: TwiggyDb,
  userId: string,
  limit = 100
) {
  return db
    .select()
    .from(toolLogs)
    .where(eq(toolLogs.userId, userId))
    .orderBy(desc(toolLogs.createdAt))
    .limit(limit);
}
