import { NextResponse } from "next/server";
import {
  createSessionToken,
  getConfiguredPassword,
  getSessionCookieOptions,
  timingSafeStringEqual,
} from "@/lib/auth";

const attempts = new Map<string, { count: number; until: number }>();
export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rec = attempts.get(ip);
  if (rec && rec.count >= 10 && Date.now() < rec.until) {
    return NextResponse.json({ error: "Too many attempts. Wait a few minutes and try again." }, { status: 429 });
  }
  const configuredPassword = getConfiguredPassword();
  if (!configuredPassword) {
    return NextResponse.json(
      { error: "Server auth is not configured yet." },
      { status: 500 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const password =
    typeof body === "object" && body !== null && "password" in body
      ? String((body as { password: unknown }).password ?? "")
      : "";

  if (!password || !timingSafeStringEqual(password, configuredPassword)) {
    const r = attempts.get(ip) ?? { count: 0, until: 0 };
    r.count += 1; r.until = Date.now() + 5 * 60_000;
    attempts.set(ip, r);
    return NextResponse.json({ error: "Invalid password" }, { status: 401 });
  }
  attempts.delete(ip);

  const token = await createSessionToken(configuredPassword);
  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    ...getSessionCookieOptions(),
    value: token,
  });
  return response;
}
