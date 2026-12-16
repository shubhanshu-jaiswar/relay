import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { buildGoogleAuthUrl, getGoogleRedirectUri } from "@/lib/google";
import { isGoogleConfigured } from "@/lib/settings";

const OAUTH_STATE_COOKIE = "google_oauth_state";

function getPublicOrigin(request: Request): string {
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    new URL(request.url).protocol.replace(":", "");
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.trim() ||
    new URL(request.url).host;
  return `${proto}://${host}`;
}

export async function GET(request: Request) {
  const origin = getPublicOrigin(request);
  if (!isGoogleConfigured()) {
    return NextResponse.redirect(
      `${origin}/settings?google_error=${encodeURIComponent(
        "Google OAuth is not configured on the server."
      )}`
    );
  }

  const state = crypto.randomBytes(24).toString("base64url");
  const redirectUri = getGoogleRedirectUri(request);
  const authUrl = buildGoogleAuthUrl({ redirectUri, state });

  const response = NextResponse.redirect(authUrl);
  response.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 600,
  });
  return response;
}
