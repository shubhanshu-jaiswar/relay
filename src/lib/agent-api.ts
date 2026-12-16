import { NextResponse } from "next/server";
import { verifyAgentRequest } from "./auth";
import { resolveMeetingWindow, toLocalDateKey } from "./format";
import type { ActionItem, Attendee, Meeting, MeetingStatus } from "./types";

export const VALID_MEETING_STATUSES: ReadonlySet<MeetingStatus> = new Set([
  "completed",
  "pending_summary",
  "processing",
  "scheduled",
  "draft",
]);

export function agentOk<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

export function agentError(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

/**
 * Enforce x-agent-token authentication on /api/agent/* endpoints.
 */
export function requireAgentAuth(request: Request): NextResponse | null {
  const auth = verifyAgentRequest(request);
  if (!auth.ok) {
    return agentError(auth.error, auth.status);
  }
  return null;
}

/**
 * Resolve the actor name for activity logging (defaults to "agent").
 */
export function resolveAgentActor(request: Request): string {
  const header = request.headers.get("x-agent-actor")?.trim();
  if (header && header.length > 0 && header.length <= 64) {
    return header;
  }
  return "agent";
}

export function normalizeAttendeesInput(raw: unknown): Attendee[] {
  if (!Array.isArray(raw)) return [];
  const list: Attendee[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) list.push({ name: trimmed });
      continue;
    }
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const name = typeof rec.name === "string" ? rec.name.trim() : "";
      const email =
        typeof rec.email === "string" && rec.email.trim()
          ? rec.email.trim()
          : undefined;
      const role =
        typeof rec.role === "string" && rec.role.trim()
          ? rec.role.trim()
          : undefined;
      if (name || email) {
        list.push({
          name: name || email || "Unknown",
          ...(email ? { email } : {}),
          ...(role ? { role } : {}),
        });
      }
    }
  }
  return list;
}

export function parseDateBoundary(
  value: string | null,
  boundary: "start" | "end"
): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = boundary === "start" ? "T00:00:00.000Z" : "T23:59:59.999Z";
    const ts = new Date(`${trimmed}${suffix}`).getTime();
    return Number.isNaN(ts) ? null : ts;
  }
  const ts = new Date(trimmed).getTime();
  return Number.isNaN(ts) ? null : ts;
}

export function matchesMeetingSearch(meeting: Meeting, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    meeting.title,
    meeting.agenda ?? "",
    meeting.summary,
    meeting.transcript,
    meeting.status,
    meeting.location ?? "",
    ...meeting.decisions,
    ...meeting.actionItems.flatMap((a) => [a.task, a.owner]),
    ...meeting.attendees.flatMap((a) => [a.name, a.email ?? "", a.role ?? ""]),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

export function filterAgentMeetings(
  meetings: Meeting[],
  params: {
    status?: string | null;
    q?: string | null;
    from?: string | null;
    to?: string | null;
    limit?: number | null;
  }
): { total: number; meetings: Meeting[] } {
  const status = params.status?.trim() || "";
  const q = params.q?.trim() || "";
  const fromTs = parseDateBoundary(params.from ?? null, "start");
  const toTs = parseDateBoundary(params.to ?? null, "end");

  const filtered = meetings.filter((m) => {
    if (status && m.status !== status) return false;
    if (q && !matchesMeetingSearch(m, q)) return false;
    if (fromTs !== null || toTs !== null) {
      const win = resolveMeetingWindow(m);
      const startTs = win.start.getTime();
      if (fromTs !== null && startTs < fromTs) return false;
      if (toTs !== null && startTs > toTs) return false;
    }
    return true;
  });

  const total = filtered.length;
  const limit =
    typeof params.limit === "number" &&
    Number.isFinite(params.limit) &&
    params.limit > 0
      ? Math.floor(params.limit)
      : null;

  return {
    total,
    meetings: limit !== null ? filtered.slice(0, limit) : filtered,
  };
}

export interface FlattenedActionItem {
  id: string;
  task: string;
  owner: string;
  dueDate: string;
  completed: boolean;
  overdue: boolean;
  overdueDays: number;
  meetingId: string;
  meetingTitle: string;
  meetingDate: string;
  meetingStatus: MeetingStatus;
}

export function isIsoDateString(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

export function computeOverdueInfo(
  item: ActionItem,
  todayKey = toLocalDateKey(new Date())
): { overdue: boolean; overdueDays: number } {
  if (item.completed) return { overdue: false, overdueDays: 0 };
  const due = item.dueDate?.trim() || "";
  if (!isIsoDateString(due) || due >= todayKey) {
    return { overdue: false, overdueDays: 0 };
  }
  const dueMs = new Date(`${due}T00:00:00Z`).getTime();
  const todayMs = new Date(`${todayKey}T00:00:00Z`).getTime();
  if (Number.isNaN(dueMs) || Number.isNaN(todayMs)) {
    return { overdue: false, overdueDays: 0 };
  }
  return {
    overdue: true,
    overdueDays: Math.max(1, Math.round((todayMs - dueMs) / 86_400_000)),
  };
}

export function collectActionItemsAcrossMeetings(
  meetings: Meeting[],
  filter: "open" | "overdue" | "all" = "open"
): {
  actions: FlattenedActionItem[];
  openCount: number;
  overdueCount: number;
} {
  const todayKey = toLocalDateKey(new Date());
  const allFlattened: FlattenedActionItem[] = [];
  let openCount = 0;
  let overdueCount = 0;

  for (const m of meetings) {
    for (const item of m.actionItems) {
      const { overdue, overdueDays } = computeOverdueInfo(item, todayKey);
      if (!item.completed) openCount += 1;
      if (overdue) overdueCount += 1;

      allFlattened.push({
        id: item.id,
        task: item.task,
        owner: item.owner,
        dueDate: item.dueDate,
        completed: item.completed,
        overdue,
        overdueDays,
        meetingId: m.id,
        meetingTitle: m.title,
        meetingDate: m.startsAt || m.date,
        meetingStatus: m.status,
      });
    }
  }

  const filtered = allFlattened.filter((a) => {
    if (filter === "all") return true;
    if (filter === "overdue") return !a.completed && a.overdue;
    return !a.completed;
  });

  filtered.sort((a, b) => {
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    const aDated = isIsoDateString(a.dueDate);
    const bDated = isIsoDateString(b.dueDate);
    if (aDated && bDated) return a.dueDate.localeCompare(b.dueDate);
    if (aDated !== bDated) return aDated ? -1 : 1;
    return new Date(b.meetingDate).getTime() - new Date(a.meetingDate).getTime();
  });

  return { actions: filtered, openCount, overdueCount };
}
