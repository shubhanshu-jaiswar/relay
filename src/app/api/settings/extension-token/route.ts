import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

/**
 * Reveal the agent token to the signed-in owner only, so it can be pasted
 * into the Relay Meet extension Settings. POST (never GET) so it is not
 * prefetched or cached; the proxy also requires a session for /api/settings/*.
 * The token value is never logged.
 */
export async function POST() {
  const cookieStore = await cookies();
  const session = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const isAuthenticated = await verifySessionToken(session);
  if (!isAuthenticated) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = process.env.AGENT_TOKEN?.trim();
  if (!token) {
    return NextResponse.json(
      { ok: false, error: "Agent token is not configured on the server." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true, token },
    { headers: { "Cache-Control": "no-store" } }
  );
}
