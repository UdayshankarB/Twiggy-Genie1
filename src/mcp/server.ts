import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TwiggyDb } from "@/db";
import type { PublicUser } from "@/services/auth";
import { TWIGGY_TOOL_LIST } from "./tools";

/**
 * Builds a fresh, stateless MCP Server instance bound to a single authenticated user.
 * Because Vercel serverless cannot rely on sticky memory sessions, every HTTP request
 * to /mcp instantiates this server, registers the 8 typed tools, handles the request,
 * and cleans up.
 */
export function createTwiggyMcpServer(db: TwiggyDb, user: PublicUser): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  for (const tool of TWIGGY_TOOL_LIST) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema.shape,
        outputSchema: tool.outputSchema.shape,
      },
      async (args: Record<string, unknown>) => {
        const parsedArgs = tool.inputSchema.parse(args ?? {});
        const result = await tool.execute(
          {
            db,
            user,
            source: "mcp",
          },
          parsedArgs as never
        );

        if (!result.ok) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: JSON.stringify(result.error, null, 2),
              },
            ],
          };
        }

        return {
          structuredContent: result.data as Record<string, unknown>,
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result.data, null, 2),
            },
          ],
        };
      }
    );
  }

  return server;
}
