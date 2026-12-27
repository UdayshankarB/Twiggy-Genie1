import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getDb } from "@/db";
import { authenticateToken } from "@/services/auth";
import { createTwiggyMcpServer } from "@/mcp/server";
import { extractBearerToken } from "@/lib/http-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Accept, mcp-session-id, mcp-protocol-version",
  "Access-Control-Expose-Headers": "mcp-session-id",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

async function handleMcpRequest(req: Request): Promise<Response> {
  const token = extractBearerToken(req);
  if (!token) {
    return withCors(
      Response.json(
        {
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message:
              "Missing Authorization: Bearer <token> header. Generate one via POST /api/eval/token or from your Profile page.",
          },
          id: null,
        },
        { status: 401 }
      )
    );
  }

  const db = await getDb();
  const user = await authenticateToken(db, token, ["mcp"]);
  if (!user) {
    return withCors(
      Response.json(
        {
          jsonrpc: "2.0",
          error: {
            code: -32001,
            message:
              "Invalid, expired, or revoked bearer token. Request a fresh token via POST /api/eval/token.",
          },
          id: null,
        },
        { status: 401 }
      )
    );
  }

  // Stateless Streamable HTTP: fresh transport & server instance per request
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = createTwiggyMcpServer(db, user);

  await server.connect(transport);
  try {
    const response = await transport.handleRequest(req);
    return withCors(response);
  } finally {
    await transport.close();
    await server.close();
  }
}

export async function POST(req: Request) {
  return handleMcpRequest(req);
}

export async function GET(req: Request) {
  return handleMcpRequest(req);
}

export async function DELETE(req: Request) {
  return handleMcpRequest(req);
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
