import { getDb } from "@/db";
import { trackOrder } from "@/services/orders";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/http-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Phase 8 extra: Live order tracking over Server-Sent Events (SSE).
 * Emits timestamp-derived status updates every 3 seconds until DELIVERED or CANCELLED.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();
  const { id } = await context.params;
  const db = await getDb();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      let closed = false;
      req.signal.addEventListener("abort", () => {
        closed = true;
      });

      try {
        // Stream up to 20 updates (~60s per SSE connection; EventSource reconnects automatically)
        for (let i = 0; i < 20 && !closed; i++) {
          const order = await trackOrder(db, user, id);
          send("status", order);
          if (order.status === "DELIVERED" || order.status === "CANCELLED") {
            break;
          }
          await new Promise((r) => setTimeout(r, 3000));
        }
      } catch (err) {
        send("error", {
          message: err instanceof Error ? err.message : "Order tracking error",
        });
      } finally {
        if (!closed) controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
