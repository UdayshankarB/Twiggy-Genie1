import { streamText } from "ai";
import { getDb } from "@/db";
import {
  getGeminiModelName,
  getGeminiProvider,
  prepareGenieTurn,
} from "@/lib/genie-agent";
import { appendConversationMessages } from "@/services/conversations";
import { generateId } from "@/lib/crypto";
import { getAuthenticatedUser, jsonError, unauthorizedResponse } from "@/lib/http-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return unauthorizedResponse();

    const google = getGeminiProvider();
    if (!google) {
      return Response.json(
        {
          error: {
            code: "MISSING_GEMINI_API_KEY",
            message:
              "GEMINI_API_KEY is not configured on the server. Add it to .env.local to chat with Genie.",
            recovery:
              "Set GEMINI_API_KEY and GEMINI_MODEL (e.g. gemini-2.0-flash) in .env.local and restart the server. You can still use the REST API, Profile, Cart, and MCP server without a Gemini key.",
          },
        },
        { status: 503 }
      );
    }

    const body = await req.json();
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const lastUserMessage = [...rawMessages]
      .reverse()
      .find((m: { role?: string; content?: string }) => m.role === "user");
    const userText =
      typeof lastUserMessage?.content === "string"
        ? lastUserMessage.content
        : "";

    if (!userText.trim()) {
      return Response.json(
        {
          error: {
            code: "EMPTY_MESSAGE",
            message: "Message cannot be empty.",
            recovery: "Type what you'd like to eat.",
          },
        },
        { status: 400 }
      );
    }

    const db = await getDb();
    const prepared = await prepareGenieTurn({
      db,
      user,
      userText,
      conversationId: body.conversationId ?? null,
      weather: body.weather,
    });

    const coreMessages = rawMessages
      .filter(
        (m: { role?: string; content?: unknown }) =>
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string" &&
          m.content.trim().length > 0
      )
      .slice(-20)
      .map((m: { role: "user" | "assistant"; content: string }) => ({
        role: m.role,
        content: m.content,
      }));

    const modelName = getGeminiModelName();
    const result = streamText({
      model: google(modelName),
      system: prepared.systemPrompt,
      messages: coreMessages,
      tools: prepared.aiTools,
      maxSteps: 8,
      onFinish: async ({ text }) => {
        await appendConversationMessages(
          db,
          prepared.conversation.id,
          [
            {
              id: generateId(),
              role: "user",
              content: userText,
              createdAt: new Date().toISOString(),
            },
            {
              id: generateId(),
              role: "assistant",
              content: text || "",
              toolTraces: prepared.toolTraces,
              createdAt: new Date().toISOString(),
            },
          ],
          userText
        );
      },
    });

    const response = result.toDataStreamResponse({
      getErrorMessage: (err) => {
        console.error("[chat] stream error:", err);
        if (err instanceof Error) return err.message;
        if (typeof err === "string") return err;
        return "Genie encountered an error while generating a reply.";
      },
    });
    response.headers.set("x-conversation-id", prepared.conversation.id);
    response.headers.set("x-turn-id", prepared.turnId);
    return response;
  } catch (err) {
    return jsonError(err);
  }
}
