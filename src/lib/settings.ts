import { promises as fs } from "node:fs";
import path from "node:path";
import { getPool } from "./db";

export interface GoogleConnectionStored {
  email: string;
  refreshToken: string;
  accessToken?: string;
  accessTokenExpiresAt?: number;
  scope?: string;
  connectedAt: string;
  lastSyncAt?: string;
  lastSyncSummary?: string;
}

export interface GoogleConnectionStatus {
  configured: boolean;
  connected: boolean;
  email?: string;
  connectedAt?: string;
  lastSyncAt?: string;
  lastSyncSummary?: string;
}

const GOOGLE_OAUTH_KEY = "google_oauth";
const REPO_SETTINGS_FILE = path.join(process.cwd(), "data", "settings.json");
const TMP_SETTINGS_FILE = path.join("/tmp", "meeting-crm-settings.json");

let settingsWriteQueue: Promise<unknown> = Promise.resolve();

function enqueueSettingsWrite<T>(fn: () => Promise<T>): Promise<T> {
  const next = settingsWriteQueue.then(fn, fn);
  settingsWriteQueue = next.catch(() => {});
  return next;
}

async function resolveSettingsFile(): Promise<string> {
  try {
    await fs.mkdir(path.dirname(REPO_SETTINGS_FILE), { recursive: true });
    try {
      const fh = await fs.open(REPO_SETTINGS_FILE, "r+");
      await fh.close();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === "ENOENT") {
        await fs.writeFile(REPO_SETTINGS_FILE, "{}", "utf8");
      } else {
        throw err;
      }
    }
    return REPO_SETTINGS_FILE;
  } catch {
    try {
      await fs.access(TMP_SETTINGS_FILE);
    } catch {
      await fs.writeFile(TMP_SETTINGS_FILE, "{}", "utf8");
    }
    return TMP_SETTINGS_FILE;
  }
}

async function readJsonSetting<T>(key: string): Promise<T | null> {
  const filePath = await resolveSettingsFile();
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return (parsed[key] as T | undefined) ?? null;
  } catch {
    return null;
  }
}

async function writeJsonSetting<T>(key: string, value: T | null): Promise<void> {
  await enqueueSettingsWrite(async () => {
    const filePath = await resolveSettingsFile();
    let parsed: Record<string, unknown> = {};
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const candidate = JSON.parse(raw) as unknown;
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = {};
    }

    if (value === null) {
      delete parsed[key];
    } else {
      parsed[key] = value;
    }

    await fs.writeFile(filePath, JSON.stringify(parsed, null, 2), "utf8");
  });
}

export function isGoogleConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export async function getSetting<T>(key: string): Promise<T | null> {
  if (process.env.DATABASE_URL) {
    const pool = await getPool();
    const { rows } = await pool.query<{ value: T }>(
      "SELECT value FROM meeting_crm_settings WHERE key = $1 LIMIT 1",
      [key]
    );
    return rows.length ? rows[0].value : null;
  }
  return readJsonSetting<T>(key);
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  if (process.env.DATABASE_URL) {
    const pool = await getPool();
    await pool.query(
      `INSERT INTO meeting_crm_settings (key, value, updated_at)
       VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value)]
    );
    return;
  }
  await writeJsonSetting(key, value);
}

export async function deleteSetting(key: string): Promise<void> {
  if (process.env.DATABASE_URL) {
    const pool = await getPool();
    await pool.query("DELETE FROM meeting_crm_settings WHERE key = $1", [key]);
    return;
  }
  await writeJsonSetting(key, null);
}

export async function getGoogleConnectionStored(): Promise<GoogleConnectionStored | null> {
  return getSetting<GoogleConnectionStored>(GOOGLE_OAUTH_KEY);
}

export async function saveGoogleConnectionStored(
  conn: GoogleConnectionStored
): Promise<void> {
  await setSetting(GOOGLE_OAUTH_KEY, conn);
}

export async function clearGoogleConnectionStored(): Promise<void> {
  await deleteSetting(GOOGLE_OAUTH_KEY);
}

/**
 * Returns only non-secret Google connection metadata for client rendering.
 * Refresh and access tokens are never exposed outside the server.
 */
export async function getGoogleConnectionStatus(): Promise<GoogleConnectionStatus> {
  const configured = isGoogleConfigured();
  if (!configured) {
    return { configured: false, connected: false };
  }

  const stored = await getGoogleConnectionStored();
  if (!stored || !stored.refreshToken) {
    return { configured: true, connected: false };
  }

  return {
    configured: true,
    connected: true,
    email: stored.email,
    connectedAt: stored.connectedAt,
    lastSyncAt: stored.lastSyncAt,
    lastSyncSummary: stored.lastSyncSummary,
  };
}
