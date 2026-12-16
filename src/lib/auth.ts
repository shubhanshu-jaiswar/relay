export const SESSION_COOKIE_NAME = "crm_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const APP_SIGNING_SALT = "meeting-crm-session-v1";

interface SessionPayload {
  v: 1;
  iat: number;
  exp: number;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getSigningKey(password: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = encoder.encode(`${APP_SIGNING_SALT}:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", keyMaterial);
  return crypto.subtle.importKey(
    "raw",
    digest,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export function getConfiguredPassword(): string | null {
  const password = process.env.CRM_PASSWORD;
  if (!password || password.trim().length === 0) {
    return null;
  }
  return password;
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export async function createSessionToken(password: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    v: 1,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const encoder = new TextEncoder();
  const payloadEncoded = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await getSigningKey(password);
  const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadEncoded));
  const sigEncoded = toBase64Url(new Uint8Array(sigBuffer));
  return `${payloadEncoded}.${sigEncoded}`;
}

export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const password = getConfiguredPassword();
  if (!password) return false;

  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const [payloadEncoded, sigEncoded] = parts;
  if (!payloadEncoded || !sigEncoded) return false;

  try {
    const encoder = new TextEncoder();
    const key = await getSigningKey(password);
    const sigBytes = fromBase64Url(sigEncoded);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      encoder.encode(payloadEncoded)
    );
    if (!valid) return false;

    const payloadBytes = fromBase64Url(payloadEncoded);
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    return payload.v === 1 && typeof payload.exp === "number" && payload.exp > now;
  } catch {
    return false;
  }
}

export function getSessionCookieOptions() {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_SECONDS,
  };
}

export function verifyWorkerRequest(
  request: Request
): { ok: true } | { ok: false; status: number; error: string } {
  const configuredToken = process.env.WORKER_TOKEN;
  if (!configuredToken || configuredToken.trim().length === 0) {
    return {
      ok: false,
      status: 500,
      error: "WORKER_TOKEN is not configured in environment.",
    };
  }

  const provided = request.headers.get("x-worker-token");
  if (!provided || !timingSafeStringEqual(provided, configuredToken)) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  return { ok: true };
}

export function verifyAgentRequest(
  request: Request
): { ok: true } | { ok: false; status: number; error: string } {
  const configuredToken = process.env.AGENT_TOKEN?.trim();
  if (!configuredToken) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized: AGENT_TOKEN is not configured.",
    };
  }

  const provided = request.headers.get("x-agent-token");
  if (!provided || !timingSafeStringEqual(provided, configuredToken)) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  return { ok: true };
}
