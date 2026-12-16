import { promises as fs } from "node:fs";
import path from "node:path";
import { isRemovedPerson } from "./audiences";
import { getPool } from "./db";
import { normalizeMeetingRecord, resolveMeetingWindow } from "./format";
import { SEED_MEETINGS } from "./seed";
import { notifySummaryTrigger } from "./trigger";
import type {
  ContactSummary,
  CreateMeetingInput,
  Meeting,
  UpdateMeetingInput,
} from "./types";

function buildMeetingRecord(id: string, input: CreateMeetingInput, now: string): Meeting {
  const window = resolveMeetingWindow({
    date: input.date || input.startsAt || now,
    startsAt: input.startsAt || input.date || now,
    endsAt: input.endsAt,
    durationMinutes: input.durationMinutes,
  });

  return {
    id,
    title: input.title.trim(),
    organizer: input.organizer?.trim() || undefined,
    momOwner: input.momOwner?.trim() || undefined,
    momSentAt: input.momSentAt || undefined,
    threadLinks: input.threadLinks ?? [],
    date: window.startsAt,
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    durationMinutes: window.durationMinutes,
    agenda: input.agenda?.trim() || undefined,
    location: input.location?.trim() || undefined,
    meetLink: input.meetLink?.trim() || undefined,
    googleEventId: input.googleEventId?.trim() || undefined,
    googleCalendarId: input.googleCalendarId?.trim() || undefined,
    googleRecurringEventId: input.googleRecurringEventId?.trim() || undefined,
    summaryProvider: input.summaryProvider?.trim() || undefined,
    status: input.status ?? "completed",
    attendees: input.attendees,
    transcript: input.transcript,
    cleanedTranscript: input.cleanedTranscript || undefined,
    summary: input.summary,
    decisions: input.decisions,
    openQuestions: input.openQuestions ?? [],
    actionItems: input.actionItems.map((item, idx) => ({
      id: item.id || `ai-${id}-${idx + 1}`,
      task: item.task,
      owner: item.owner || "Unassigned",
      dueDate: item.dueDate || "TBD",
      completed: Boolean(item.completed),
    })),
    followUpEmail: input.followUpEmail,
    emailTimeline: input.emailTimeline ?? [],
    createdAt: now,
    updatedAt: now,
  };
}

function mergeMeetingPatch(existing: Meeting, patch: UpdateMeetingInput): Meeting {
  const startChanged = patch.startsAt !== undefined || patch.date !== undefined;
  const durationChanged = patch.durationMinutes !== undefined;
  const endChanged = patch.endsAt !== undefined;

  const baseStart = patch.startsAt ?? patch.date ?? existing.startsAt ?? existing.date;
  const baseDuration =
    patch.durationMinutes ??
    (endChanged && !durationChanged ? undefined : existing.durationMinutes);
  const baseEnd =
    patch.endsAt ??
    (startChanged || durationChanged ? undefined : existing.endsAt);

  const window = resolveMeetingWindow({
    date: baseStart,
    startsAt: baseStart,
    endsAt: baseEnd,
    durationMinutes: baseDuration,
  });

  return {
    ...existing,
    ...patch,
    id: existing.id,
    date: window.startsAt,
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    durationMinutes: window.durationMinutes,
    agenda:
      patch.agenda !== undefined
        ? patch.agenda.trim() || undefined
        : existing.agenda,
    location:
      patch.location !== undefined
        ? patch.location.trim() || undefined
        : existing.location,
    meetLink:
      patch.meetLink !== undefined
        ? patch.meetLink.trim() || undefined
        : existing.meetLink,
    googleEventId:
      patch.googleEventId !== undefined
        ? patch.googleEventId.trim() || undefined
        : existing.googleEventId,
    summaryProvider:
      patch.summaryProvider !== undefined
        ? patch.summaryProvider.trim() || undefined
        : existing.summaryProvider,
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString(),
  };
}

export interface MeetingStore {
  listMeetings(query?: string): Promise<Meeting[]>;
  getMeetingById(id: string): Promise<Meeting | null>;
  getMeetingByGoogleEventId(googleEventId: string): Promise<Meeting | null>;
  createMeeting(input: CreateMeetingInput): Promise<Meeting>;
  updateMeeting(id: string, patch: UpdateMeetingInput): Promise<Meeting | null>;
  deleteMeeting(id: string): Promise<boolean>;
  listContacts(query?: string): Promise<ContactSummary[]>;
}

const REPO_DATA_FILE = path.join(process.cwd(), "data", "meetings.json");
const TMP_DATA_FILE = path.join("/tmp", "meeting-crm-meetings.json");

let writeQueue: Promise<unknown> = Promise.resolve();

function enqueueWrite<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => {});
  return next;
}

function isReadOnlyFsError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as NodeJS.ErrnoException).code;
  return code === "EROFS" || code === "EACCES" || code === "EPERM";
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readSeedFromRepoOrConstant(): Promise<Meeting[]> {
  try {
    const raw = await fs.readFile(REPO_DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed as Meeting[];
    }
  } catch {
    // Fall back to in-memory seed constant
  }
  return structuredClone(SEED_MEETINGS);
}

class JsonFileMeetingStore implements MeetingStore {
  private activeFilePath: string | null = null;

  private async resolveStoreFile(): Promise<string> {
    if (this.activeFilePath) {
      return this.activeFilePath;
    }

    // Prefer the project's data/meetings.json locally; fall back to /tmp on read-only serverless filesystems (e.g. Vercel).
    try {
      await fs.mkdir(path.dirname(REPO_DATA_FILE), { recursive: true });
      if (!(await fileExists(REPO_DATA_FILE))) {
        await fs.writeFile(
          REPO_DATA_FILE,
          JSON.stringify(SEED_MEETINGS, null, 2),
          "utf8"
        );
      } else {
        // Probe writability without mutating contents
        const fh = await fs.open(REPO_DATA_FILE, "r+");
        await fh.close();
      }
      this.activeFilePath = REPO_DATA_FILE;
      return this.activeFilePath;
    } catch (err) {
      if (!isReadOnlyFsError(err)) {
        // Still try /tmp fallback if repo path isn't writable
      }
      if (!(await fileExists(TMP_DATA_FILE))) {
        const seed = await readSeedFromRepoOrConstant();
        await fs.writeFile(TMP_DATA_FILE, JSON.stringify(seed, null, 2), "utf8");
      }
      this.activeFilePath = TMP_DATA_FILE;
      return this.activeFilePath;
    }
  }

  private async readAll(): Promise<Meeting[]> {
    const filePath = await this.resolveStoreFile();
    try {
      const raw = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) {
        return structuredClone(SEED_MEETINGS).map(normalizeMeetingRecord);
      }
      return (parsed as Meeting[]).map(normalizeMeetingRecord);
    } catch {
      return structuredClone(SEED_MEETINGS).map(normalizeMeetingRecord);
    }
  }

  private async writeAll(meetings: Meeting[]): Promise<void> {
    const filePath = await this.resolveStoreFile();
    const payload = JSON.stringify(meetings, null, 2);
    try {
      await fs.writeFile(filePath, payload, "utf8");
    } catch (err) {
      if (filePath !== TMP_DATA_FILE && isReadOnlyFsError(err)) {
        this.activeFilePath = TMP_DATA_FILE;
        await fs.writeFile(TMP_DATA_FILE, payload, "utf8");
        return;
      }
      throw err;
    }
  }

  async listMeetings(query?: string): Promise<Meeting[]> {
    const meetings = await this.readAll();
    const sorted = [...meetings].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
    const trimmed = query?.trim().toLowerCase();
    if (!trimmed) return sorted;

    return sorted.filter((m) => {
      const haystack = [
        m.title,
        m.status,
        m.summary,
        ...m.attendees.flatMap((a) => [a.name, a.email ?? "", a.role ?? ""]),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(trimmed);
    });
  }

  async getMeetingById(id: string): Promise<Meeting | null> {
    const meetings = await this.readAll();
    return meetings.find((m) => m.id === id) ?? null;
  }

  async getMeetingByGoogleEventId(googleEventId: string): Promise<Meeting | null> {
    const meetings = await this.readAll();
    return meetings.find((m) => m.googleEventId === googleEventId) ?? null;
  }

  async createMeeting(input: CreateMeetingInput): Promise<Meeting> {
    return enqueueWrite(async () => {
      const meetings = await this.readAll();
      const now = new Date().toISOString();
      const id = `mtg-${crypto.randomUUID().slice(0, 8)}`;

      const meeting = buildMeetingRecord(id, input, now);

      meetings.unshift(meeting);
      await this.writeAll(meetings);
      return meeting;
    });
  }

  async updateMeeting(
    id: string,
    patch: UpdateMeetingInput
  ): Promise<Meeting | null> {
    return enqueueWrite(async () => {
      const meetings = await this.readAll();
      const index = meetings.findIndex((m) => m.id === id);
      if (index === -1) return null;

      const updated = mergeMeetingPatch(meetings[index], patch);

      meetings[index] = updated;
      await this.writeAll(meetings);
      return updated;
    });
  }

  async deleteMeeting(id: string): Promise<boolean> {
    return enqueueWrite(async () => {
      const meetings = await this.readAll();
      const filtered = meetings.filter((m) => m.id !== id);
      if (filtered.length === meetings.length) return false;
      await this.writeAll(filtered);
      return true;
    });
  }

  async listContacts(query?: string): Promise<ContactSummary[]> {
    const meetings = await this.listMeetings();
    const map = new Map<string, ContactSummary>();

    for (const meeting of meetings) {
      for (const attendee of meeting.attendees) {
        const cleanName = attendee.name.trim();
        const cleanEmail = attendee.email?.trim().toLowerCase();
        const key = cleanEmail || cleanName.toLowerCase();
        if (!key) continue;

        const existing = map.get(key);
        const meetingRef = {
          id: meeting.id,
          title: meeting.title,
          date: meeting.date,
          status: meeting.status,
        };

        if (!existing) {
          map.set(key, {
            key,
            name: cleanName || cleanEmail || "Unknown",
            email: attendee.email?.trim(),
            role: attendee.role?.trim(),
            meetingCount: 1,
            lastMetAt: meeting.date,
            meetings: [meetingRef],
          });
        } else {
          if (!existing.email && attendee.email) {
            existing.email = attendee.email.trim();
          }
          if (!existing.role && attendee.role) {
            existing.role = attendee.role.trim();
          }
          if (new Date(meeting.date).getTime() > new Date(existing.lastMetAt).getTime()) {
            existing.lastMetAt = meeting.date;
          }
          if (!existing.meetings.some((m) => m.id === meeting.id)) {
            existing.meetings.push(meetingRef);
            existing.meetingCount = existing.meetings.length;
          }
        }
      }
    }

    const contacts = Array.from(map.values()).sort(
      (a, b) =>
        new Date(b.lastMetAt).getTime() - new Date(a.lastMetAt).getTime()
    );

    const trimmed = query?.trim().toLowerCase();
    if (!trimmed) return contacts;

    return contacts.filter((c) => {
      const haystack = [
        c.name,
        c.email ?? "",
        c.role ?? "",
        ...c.meetings.map((m) => m.title),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(trimmed);
    });
  }
}



// --- Postgres store (used on Vercel when DATABASE_URL is set, e.g. Neon) ---
// The JSON file store falls back to /tmp on Vercel, which is wiped on cold
// starts, so published meetings would silently vanish and the summary
// worker could miss pending jobs. Postgres is the persistent store.

function filterMeetings(meetings: Meeting[], query?: string): Meeting[] {
  const sorted = [...meetings].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );
  const trimmed = query?.trim().toLowerCase();
  if (!trimmed) return sorted;
  return sorted.filter((m) => {
    const haystack = [
      m.title,
      m.status,
      m.summary,
      ...m.attendees.flatMap((a) => [a.name, a.email ?? "", a.role ?? ""]),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(trimmed);
  });
}

function buildContacts(meetings: Meeting[], query?: string): ContactSummary[] {
  const map = new Map<string, ContactSummary>();
  for (const meeting of meetings) {
    for (const attendee of meeting.attendees) {
      // People who have left are hidden from contacts/audiences.
      // Meeting history itself is never touched.
      if (isRemovedPerson(attendee.name) || isRemovedPerson(attendee.email)) continue;
      const cleanName = attendee.name.trim();
      const cleanEmail = attendee.email?.trim().toLowerCase();
      const key = cleanEmail || cleanName.toLowerCase();
      if (!key) continue;
      const meetingRef = {
        id: meeting.id,
        title: meeting.title,
        date: meeting.date,
        status: meeting.status,
      };
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          name: cleanName || cleanEmail || "Unknown",
          email: attendee.email?.trim(),
          role: attendee.role?.trim(),
          meetingCount: 1,
          lastMetAt: meeting.date,
          meetings: [meetingRef],
        });
      } else {
        if (!existing.email && attendee.email) existing.email = attendee.email.trim();
        if (!existing.role && attendee.role) existing.role = attendee.role.trim();
        if (new Date(meeting.date).getTime() > new Date(existing.lastMetAt).getTime()) {
          existing.lastMetAt = meeting.date;
        }
        if (!existing.meetings.some((m) => m.id === meeting.id)) {
          existing.meetings.push(meetingRef);
          existing.meetingCount = existing.meetings.length;
        }
      }
    }
  }
  const contacts = Array.from(map.values()).sort(
    (a, b) => new Date(b.lastMetAt).getTime() - new Date(a.lastMetAt).getTime()
  );
  const trimmed = query?.trim().toLowerCase();
  if (!trimmed) return contacts;
  return contacts.filter((c) =>
    [c.name, c.email ?? "", c.role ?? "", ...c.meetings.map((m) => m.title)]
      .join(" ")
      .toLowerCase()
      .includes(trimmed)
  );
}

function hydratePgRow(row: {
  data: Meeting;
  starts_at?: Date | string | null;
  ends_at?: Date | string | null;
}): Meeting {
  const base = row.data;
  const startsAt =
    base.startsAt ??
    (row.starts_at ? new Date(row.starts_at).toISOString() : undefined);
  const endsAt =
    base.endsAt ??
    (row.ends_at ? new Date(row.ends_at).toISOString() : undefined);
  return normalizeMeetingRecord({
    ...base,
    startsAt,
    endsAt,
  });
}

class PostgresMeetingStore implements MeetingStore {
  async listMeetings(query?: string): Promise<Meeting[]> {
    const pool = await getPool();
    const { rows } = await pool.query(
      "SELECT starts_at, ends_at, data FROM meeting_crm_meetings"
    );
    return filterMeetings(rows.map(hydratePgRow), query);
  }

  async getMeetingById(id: string): Promise<Meeting | null> {
    const pool = await getPool();
    const { rows } = await pool.query(
      "SELECT starts_at, ends_at, data FROM meeting_crm_meetings WHERE id = $1",
      [id]
    );
    return rows.length ? hydratePgRow(rows[0]) : null;
  }

  async getMeetingByGoogleEventId(googleEventId: string): Promise<Meeting | null> {
    const pool = await getPool();
    const { rows } = await pool.query(
      "SELECT starts_at, ends_at, data FROM meeting_crm_meetings WHERE data->>'googleEventId' = $1 LIMIT 1",
      [googleEventId]
    );
    return rows.length ? hydratePgRow(rows[0]) : null;
  }

  async createMeeting(input: CreateMeetingInput): Promise<Meeting> {
    const pool = await getPool();
    const now = new Date().toISOString();
    const id = `mtg-${crypto.randomUUID().slice(0, 8)}`;
    const meeting = buildMeetingRecord(id, input, now);
    await pool.query(
      "INSERT INTO meeting_crm_meetings (id, status, starts_at, ends_at, data) VALUES ($1, $2, $3, $4, $5)",
      [id, meeting.status, meeting.startsAt, meeting.endsAt, JSON.stringify(meeting)]
    );
    return meeting;
  }

  async updateMeeting(id: string, patch: UpdateMeetingInput): Promise<Meeting | null> {
    // Transaction + row lock: concurrent writers (sync, worker, UI)
    // previously did unlocked read-modify-write of the whole JSONB
    // blob and silently overwrote each other.
    const pool = await getPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        "SELECT starts_at, ends_at, data FROM meeting_crm_meetings WHERE id = $1 FOR UPDATE",
        [id]
      );
      if (!rows.length) { await client.query("ROLLBACK"); return null; }
      const updated = mergeMeetingPatch(hydratePgRow(rows[0]), patch);
      const res = await client.query(
        "UPDATE meeting_crm_meetings SET status = $2, starts_at = $3, ends_at = $4, data = $5, updated_at = now() WHERE id = $1",
        [id, updated.status, updated.startsAt, updated.endsAt, JSON.stringify(updated)]
      );
      if (!res.rowCount) { await client.query("ROLLBACK"); return null; }
      await client.query("COMMIT");
      return updated;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteMeeting(id: string): Promise<boolean> {
    const pool = await getPool();
    const res = await pool.query(
      "DELETE FROM meeting_crm_meetings WHERE id = $1",
      [id]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async listContacts(query?: string): Promise<ContactSummary[]> {
    return buildContacts(await this.listMeetings(), query);
  }
}

const baseStore: MeetingStore = process.env.DATABASE_URL
  ? new PostgresMeetingStore()
  : new JsonFileMeetingStore();

export const meetingStore: MeetingStore = {
  listMeetings: (query) => baseStore.listMeetings(query),
  getMeetingById: (id) => baseStore.getMeetingById(id),
  getMeetingByGoogleEventId: (googleEventId) =>
    baseStore.getMeetingByGoogleEventId(googleEventId),
  async createMeeting(input) {
    const meeting = await baseStore.createMeeting(input);
    if (meeting.status === "pending_summary") {
      notifySummaryTrigger();
    }
    return meeting;
  },
  async updateMeeting(id, patch) {
    const updated = await baseStore.updateMeeting(id, patch);
    if (updated?.status === "pending_summary") {
      notifySummaryTrigger();
    }
    return updated;
  },
  deleteMeeting: (id) => baseStore.deleteMeeting(id),
  listContacts: (query) => baseStore.listContacts(query),
};
