import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { SESSION_COOKIE_NAME } from "@/lib/constants";
import { authenticateToken, type PublicUser } from "@/services/auth";
import { toStructuredError } from "@/lib/errors";

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (!auth) return null;
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match ? match[1].trim() : null;
}

/**
 * Authenticates an API route via Bearer token (preferred for MCP/eval) OR HttpOnly session cookie.
 */
export async function getAuthenticatedUser(
  req: Request,
  opts?: { allowSession?: boolean; allowMcp?: boolean }
): Promise<PublicUser | null> {
  const db = await getDb();
  const allowMcp = opts?.allowMcp ?? true;
  const allowSession = opts?.allowSession ?? true;

  const bearer = extractBearerToken(req);
  if (bearer && allowMcp) {
    const user = await authenticateToken(db, bearer, ["mcp"]);
    if (user) return user;
  }

  if (allowSession) {
    const cookieStore = await cookies();
    const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (sessionToken) {
      const user = await authenticateToken(db, sessionToken, ["session"]);
      if (user) return user;
    }
  }

  return null;
}

export async function getSessionUserFromCookies(): Promise<PublicUser | null> {
  const db = await getDb();
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionToken) return null;
  return authenticateToken(db, sessionToken, ["session"]);
}

export function setSessionCookie(
  res: NextResponse,
  sessionToken: string,
  expiresAt: Date
): NextResponse {
  res.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return res;
}

export function clearSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}

export function jsonError(err: unknown) {
  const structured = toStructuredError(err);
  return NextResponse.json(
    {
      error: {
        code: structured.code,
        message: structured.message,
        recovery: structured.recovery,
        ...(structured.details ? { details: structured.details } : {}),
      },
    },
    { status: structured.httpStatus }
  );
}

export function unauthorizedResponse(
  message = "Authentication required.",
  recovery = "Sign in or provide a valid Authorization: Bearer <token> header."
) {
  return NextResponse.json(
    {
      error: {
        code: "UNAUTHORIZED",
        message,
        recovery,
      },
    },
    { status: 401 }
  );
}
