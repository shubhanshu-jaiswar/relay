import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { timingSafeStringEqual } from "@/lib/auth";
import { exchangeGoogleCode, getGoogleRedirectUri } from "@/lib/google";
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
  const { searchParams } = new URL(request.url);
  const errorParam = searchParams.get("error");
  const code = searchParams.get("code");
  const state = searchParams.get("state");

  const redirectWithError = (message: string) => {
    const res = NextResponse.redirect(
      `${origin}/settings?google_error=${encodeURIComponent(message)}`
    );
    res.cookies.delete(OAUTH_STATE_COOKIE);
    return res;
  };

  if (!isGoogleConfigured()) {
    return redirectWithError("Google OAuth is not configured on the server.");
  }

  if (errorParam) {
    return redirectWithError(`Google authorization cancelled: ${errorParam}`);
  }

  const cookieStore = await cookies();
  const expectedState = cookieStore.get(OAUTH_STATE_COOKIE)?.value;
  if (!expectedState || !state || !timingSafeStringEqual(expectedState, state)) {
    return redirectWithError("Invalid OAuth state. Please try connecting again.");
  }

  if (!code) {
    return redirectWithError("Google did not return an authorization code.");
  }

  try {
    const redirectUri = getGoogleRedirectUri(request);
    await exchangeGoogleCode({ code, redirectUri });
    const res = NextResponse.redirect(`${origin}/settings?google=connected`);
    res.cookies.delete(OAUTH_STATE_COOKIE);
    return res;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to complete Google OAuth.";
    return redirectWithError(message);
  }
}
