import { promises as fs } from "node:fs";
import path from "node:path";
import { getPool } from "./db";

export interface AgentActivity {
  id: string;
  ts: string;
  actor: string;
  action: string;
  meetingId: string | null;
  detail: string;
}

export interface RecordAgentActivityInput {
  actor?: string;
  action: string;
  meetingId?: string | null;
  detail?: string;
}

export interface AgentActivityStatus {
  activities: AgentActivity[];
  lastAgentActionAt: string | null;
  lastAgentActivity: AgentActivity | null;
  agentActiveRecently: boolean;
}

export const AGENT_ACTIVE_WINDOW_MS = 5 * 60_000; // 5 minutes
const MAX_JSON_ACTIVITIES = 500;

const REPO_ACTIVITY_FILE = path.join(process.cwd(), "data", "agent-activity.json");
const TMP_ACTIVITY_FILE = path.join("/tmp", "meeting-crm-agent-activity.json");

let activityWriteQueue: Promise<unknown> = Promise.resolve();
let activeActivityFile: string | null = null;

function enqueueActivityWrite<T>(fn: () => Promise<T>): Promise<T> {
  const next = activityWriteQueue.then(fn, fn);
  activityWriteQueue = next.catch(() => {});
  return next;
}

function isReadOnlyFsError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as NodeJS.ErrnoException).code;
  return code === "EROFS" || code === "EACCES" || code === "EPERM";
}

async function resolveActivityFile(): Promise<string> {
  if (activeActivityFile) return activeActivityFile;

  try {
    await fs.mkdir(path.dirname(REPO_ACTIVITY_FILE), { recursive: true });
    try {
      const fh = await fs.open(REPO_ACTIVITY_FILE, "r+");
      await fh.close();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === "ENOENT") {
        await fs.writeFile(REPO_ACTIVITY_FILE, "[]", "utf8");
      } else {
        throw err;
      }
    }
    activeActivityFile = REPO_ACTIVITY_FILE;
    return activeActivityFile;
  } catch {
    try {
      await fs.access(TMP_ACTIVITY_FILE);
    } catch {
      await fs.writeFile(TMP_ACTIVITY_FILE, "[]", "utf8");
    }
    activeActivityFile = TMP_ACTIVITY_FILE;
    return activeActivityFile;
  }
}

async function readJsonActivities(): Promise<AgentActivity[]> {
  const filePath = await resolveActivityFile();
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed as AgentActivity[];
  } catch {
    return [];
  }
}

async function writeJsonActivities(items: AgentActivity[]): Promise<void> {
  const filePath = await resolveActivityFile();
  const payload = JSON.stringify(items.slice(0, MAX_JSON_ACTIVITIES), null, 2);
  try {
    await fs.writeFile(filePath, payload, "utf8");
  } catch (err) {
    if (filePath !== TMP_ACTIVITY_FILE && isReadOnlyFsError(err)) {
      activeActivityFile = TMP_ACTIVITY_FILE;
      await fs.writeFile(TMP_ACTIVITY_FILE, payload, "utf8");
      return;
    }
    throw err;
  }
}

export function isAgentActor(actor: string): boolean {
  const normalized = actor.trim().toLowerCase();
  return (
    normalized.length > 0 &&
    normalized !== "owner" &&
    normalized !== "user" &&
    normalized !== "system"
  );
}

/**
 * Record an entry in the agent_activity log (Postgres with JSON-file fallback).
 */
export async function recordAgentActivity(
  input: RecordAgentActivityInput
): Promise<AgentActivity> {
  const entry: AgentActivity = {
    id: `act-${crypto.randomUUID().slice(0, 12)}`,
    ts: new Date().toISOString(),
    actor: (input.actor || "agent").trim() || "agent",
    action: input.action.trim(),
    meetingId: input.meetingId ?? null,
    detail: (input.detail ?? "").trim(),
  };

  if (process.env.DATABASE_URL) {
    const pool = await getPool();
    await pool.query(
      `INSERT INTO agent_activity (id, ts, actor, action, "meetingId", detail)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [entry.id, entry.ts, entry.actor, entry.action, entry.meetingId, entry.detail]
    );
    return entry;
  }

  await enqueueActivityWrite(async () => {
    const existing = await readJsonActivities();
    existing.unshift(entry);
    await writeJsonActivities(existing);
  });

  return entry;
}

/**
 * List recent entries from agent_activity, ordered newest first.
 */
export async function listAgentActivities(
  limit = 50
): Promise<AgentActivity[]> {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit) || 50));

  if (process.env.DATABASE_URL) {
    const pool = await getPool();
    const { rows } = await pool.query<{
      id: string;
      ts: Date | string;
      actor: string;
      action: string;
      meetingId: string | null;
      detail: string;
    }>(
      `SELECT id, ts, actor, action, "meetingId", detail
       FROM agent_activity
       ORDER BY ts DESC
       LIMIT $1`,
      [safeLimit]
    );
    return rows.map((row) => ({
      id: row.id,
      ts: new Date(row.ts).toISOString(),
      actor: row.actor,
      action: row.action,
      meetingId: row.meetingId ?? null,
      detail: row.detail ?? "",
    }));
  }

  const all = await readJsonActivities();
  return [...all]
    .sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime())
    .slice(0, safeLimit);
}

/**
 * Return recent activity items plus whether an agent has acted within the last 5 minutes.
 */
export async function getAgentActivityStatus(
  limit = 50
): Promise<AgentActivityStatus> {
  const activities = await listAgentActivities(limit);
  const latestAgent = activities.find((a) => isAgentActor(a.actor)) ?? null;
  const lastAgentActionAt = latestAgent?.ts ?? null;
  const agentActiveRecently =
    lastAgentActionAt !== null &&
    Date.now() - new Date(lastAgentActionAt).getTime() <= AGENT_ACTIVE_WINDOW_MS;

  return {
    activities,
    lastAgentActionAt,
    lastAgentActivity: latestAgent,
    agentActiveRecently,
  };
}
