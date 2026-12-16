import { resolveMeetingWindow, istDateKey } from "./format";
import type {
  CachedGmailMessage,
  LinkedEmailEvent,
  Meeting,
  ThreadLink,
} from "./types";

/**
 * Relay trails engine — pure functions, safe on server and client.
 *
 * Links Gmail threads to meetings, builds the unified meeting trail,
 * rates completed meetings, detects recurring-thread cadence (e.g. a
 * daily KPI report) and derives Daily Final Check alerts. Everything is
 * computed from data Relay already holds; nothing is invented. Missing
 * data loses rating points with the reason listed.
 */

const DAY_MS = 86_400_000;

export const GMAIL_THREAD_CACHE_KEY = "gmail_thread_cache";

/* ── Subject / text helpers ─────────────────────────────────────────── */

export function normalizeSubject(subject: string): string {
  return subject
    .replace(/^\s*(re|fwd?|aw|sv)\s*:\s*/gi, "")
    .replace(/\[.*?\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Cadence pattern: subject with dates/numbers stripped, so
 * "Auction KPI Report — 15 Dec" and "… — 16 Dec" share one pattern.
 */
export function subjectPattern(subject: string): string {
  return normalizeSubject(subject)
    .replace(
      /\b\d{1,2}[-/ ]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g,
      " "
    )
    .replace(
      /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(st|nd|rd|th)?\b/g,
      " "
    )
    .replace(/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g, " ")
    .replace(/\b\d{1,2}[-/]\d{1,2}([-/]\d{2,4})?\b/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "this", "that", "meeting", "sync",
  "call", "discussion", "review", "update", "follow", "agenda", "re",
  "fwd", "please", "team", "weekly", "daily", "regarding", "about",
]);

export function keywords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function emailsOf(list: string[]): Set<string> {
  const out = new Set<string>();
  for (const item of list) {
    const matches = item.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi);
    if (matches) for (const m of matches) out.add(m.toLowerCase());
  }
  return out;
}

export function threadKeyFor(input: {
  threadId?: string;
  subject: string;
}): string {
  if (input.threadId?.trim()) return `gmail:${input.threadId.trim()}`;
  return `subj:${normalizeSubject(input.subject) || "(no subject)"}`;
}

/* ── Thread collection ──────────────────────────────────────────────── */

export interface ThreadMessage {
  id: string;
  subject: string;
  from?: string;
  participants: string[];
  snippet: string;
  sentAt: string;
  direction: "outbound" | "inbound";
  status: "sent" | "received" | "drafted";
}

export type ThreadHealth = "active" | "quiet" | "missed";

export interface CadenceInfo {
  /** Median gap between active days, in days. */
  intervalDays: number;
  label: string;
  activeDays: string[];
  /** Expected day (local date key) that has no message, if missed. */
  missedDay?: string;
  nextExpectedDay?: string;
}

export interface EmailThreadSummary {
  threadKey: string;
  gmailThreadId?: string;
  subject: string;
  pattern: string;
  participants: string[];
  owner?: string;
  messages: ThreadMessage[];
  messageCount: number;
  firstAt: string;
  lastAt: string;
  lastDirection: "outbound" | "inbound";
  linkedMeetingIds: string[];
  cadence?: CadenceInfo;
  health: ThreadHealth;
  quietDays: number;
}

function senderName(from?: string): string | undefined {
  if (!from) return undefined;
  const name = from.replace(/<[^>]*>/g, "").replace(/"/g, "").trim();
  if (name) return name;
  const email = Array.from(emailsOf([from]))[0];
  return email;
}

export function detectCadence(
  messages: ThreadMessage[],
  now = new Date()
): CadenceInfo | undefined {
  const days = Array.from(
    new Set(messages.map((m) => istDateKey(m.sentAt)).filter(Boolean))
  ).sort();
  if (days.length < 3) return undefined;

  const gaps: number[] = [];
  for (let i = 1; i < days.length; i += 1) {
    const gap =
      (new Date(`${days[i]}T00:00:00Z`).getTime() -
        new Date(`${days[i - 1]}T00:00:00Z`).getTime()) /
      DAY_MS;
    if (gap > 0 && gap <= 10) gaps.push(gap);
  }
  if (gaps.length < 2) return undefined;
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  if (median > 3) return undefined; // only near-daily / alternate-day cadence

  const label =
    median <= 1 ? "Daily" : median === 2 ? "Every 2 days" : "Every 3 days";
  const lastDay = days[days.length - 1];
  const expectedMs =
    new Date(`${lastDay}T00:00:00Z`).getTime() + median * DAY_MS;
  const nextExpectedDay = istDateKey(
    new Date(expectedMs + 12 * 3_600_000)
  );
  const todayKey = istDateKey(now);
  // Missed = an expected day has fully passed with no message. Sundays
  // are forgiven for daily threads (most report threads skip Sunday).
  let missedDay: string | undefined;
  if (nextExpectedDay < todayKey) {
    const expectedDate = new Date(`${nextExpectedDay}T06:30:00.000Z`);
    if (!(median <= 1 && expectedDate.getDay() === 0)) {
      missedDay = nextExpectedDay;
    }
  }
  return { intervalDays: median, label, activeDays: days, missedDay, nextExpectedDay };
}

/**
 * Group every email Relay knows about — per-meeting timelines plus the
 * Gmail thread cache from sync — into threads, and merge recurring
 * pattern groups (daily KPI-style reports land in a new Gmail thread
 * each day, so cadence is computed across the pattern group).
 */
export function collectThreads(
  meetings: Meeting[],
  cached: CachedGmailMessage[] = [],
  now = new Date()
): EmailThreadSummary[] {
  interface Bucket {
    threadKey: string;
    gmailThreadId?: string;
    subject: string;
    participants: Set<string>;
    messages: Map<string, ThreadMessage>;
    linkedMeetingIds: Set<string>;
  }
  const buckets = new Map<string, Bucket>();

  const add = (
    msg: ThreadMessage & { threadId?: string },
    meetingId?: string
  ) => {
    const key = threadKeyFor({ threadId: msg.threadId, subject: msg.subject });
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        threadKey: key,
        gmailThreadId: msg.threadId,
        subject: msg.subject.replace(/^\s*(re|fwd?)\s*:\s*/i, "").trim(),
        participants: new Set(),
        messages: new Map(),
        linkedMeetingIds: new Set(),
      };
      buckets.set(key, bucket);
    }
    if (!bucket.messages.has(msg.id)) bucket.messages.set(msg.id, msg);
    for (const p of msg.participants) bucket.participants.add(p.toLowerCase());
    if (msg.from) for (const e of emailsOf([msg.from])) bucket.participants.add(e);
    if (meetingId) bucket.linkedMeetingIds.add(meetingId);
  };

  for (const meeting of meetings) {
    for (const ev of meeting.emailTimeline ?? []) {
      add(
        {
          id: ev.gmailMessageId || ev.id,
          threadId: ev.threadId,
          subject: ev.subject,
          from: ev.from,
          participants: ev.participants,
          snippet: ev.snippet,
          sentAt: ev.sentAt,
          direction: ev.direction,
          status: ev.status,
        },
        meeting.id
      );
    }
    for (const link of meeting.threadLinks ?? []) {
      if (link.dismissed) continue;
      const bucket = buckets.get(link.threadKey);
      if (bucket) bucket.linkedMeetingIds.add(meeting.id);
    }
  }
  for (const msg of cached) {
    add({
      id: msg.gmailMessageId,
      threadId: msg.threadId,
      subject: msg.subject,
      from: msg.from,
      participants: msg.participants,
      snippet: msg.snippet,
      sentAt: msg.sentAt,
      direction: msg.direction,
      status: msg.direction === "outbound" ? "sent" : "received",
    });
  }

  // Pattern groups for cadence (same sender family + subject pattern).
  const patternMessages = new Map<string, ThreadMessage[]>();
  for (const bucket of buckets.values()) {
    const pattern = subjectPattern(bucket.subject);
    if (!pattern) continue;
    const list = patternMessages.get(pattern) ?? [];
    list.push(...bucket.messages.values());
    patternMessages.set(pattern, list);
  }

  const threads: EmailThreadSummary[] = [];
  for (const bucket of buckets.values()) {
    const messages = Array.from(bucket.messages.values()).sort(
      (a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime()
    );
    if (messages.length === 0) continue;
    const pattern = subjectPattern(bucket.subject);
    const cadence = detectCadence(patternMessages.get(pattern) ?? messages, now);
    const last = messages[messages.length - 1];
    const quietDays = Math.max(
      0,
      Math.floor((now.getTime() - new Date(last.sentAt).getTime()) / DAY_MS)
    );
    const health: ThreadHealth = cadence?.missedDay
      ? "missed"
      : quietDays >= 4
        ? "quiet"
        : "active";
    // Owner = most frequent sender.
    const senderCounts = new Map<string, number>();
    for (const m of messages) {
      const s = senderName(m.from);
      if (s) senderCounts.set(s, (senderCounts.get(s) ?? 0) + 1);
    }
    const owner = Array.from(senderCounts.entries()).sort(
      (a, b) => b[1] - a[1]
    )[0]?.[0];

    threads.push({
      threadKey: bucket.threadKey,
      gmailThreadId: bucket.gmailThreadId,
      subject: bucket.subject || "(No subject)",
      pattern,
      participants: Array.from(bucket.participants),
      owner,
      messages,
      messageCount: messages.length,
      firstAt: messages[0].sentAt,
      lastAt: last.sentAt,
      lastDirection: last.direction,
      linkedMeetingIds: Array.from(bucket.linkedMeetingIds),
      cadence,
      health,
      quietDays,
    });
  }

  return threads.sort(
    (a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime()
  );
}

/* ── Linking engine ─────────────────────────────────────────────────── */

export interface LinkScore {
  confidence: number;
  reasons: string[];
}

/**
 * Score a thread against a meeting.
 * Participants 0.40 · subject/title 0.30 · agenda keywords 0.15 ·
 * time proximity 0.15. Auto-link threshold: 0.45.
 */
export function scoreThreadForMeeting(
  meeting: Meeting,
  thread: EmailThreadSummary,
  selfEmail?: string
): LinkScore {
  const reasons: string[] = [];
  let score = 0;

  const attendeeEmails = new Set(
    meeting.attendees
      .map((a) => a.email?.trim().toLowerCase())
      .filter((e): e is string => Boolean(e && e !== selfEmail?.toLowerCase()))
  );
  const threadEmails = new Set(thread.participants);
  if (attendeeEmails.size > 0 && threadEmails.size > 0) {
    let overlap = 0;
    for (const e of attendeeEmails) if (threadEmails.has(e)) overlap += 1;
    if (overlap > 0) {
      const ratio = overlap / attendeeEmails.size;
      score += 0.4 * Math.min(1, ratio + 0.25);
      reasons.push(
        `${overlap} of ${attendeeEmails.size} attendees on the thread`
      );
    }
  }

  const titleSim = jaccard(
    keywords(meeting.title),
    keywords(thread.subject)
  );
  if (titleSim > 0) {
    score += 0.3 * Math.min(1, titleSim * 1.6);
    if (titleSim >= 0.2) reasons.push("Subject matches meeting title");
  }

  if (meeting.agenda?.trim()) {
    const agendaSim = jaccard(
      keywords(meeting.agenda),
      keywords(`${thread.subject} ${thread.messages.map((m) => m.snippet).join(" ")}`)
    );
    if (agendaSim > 0) {
      score += 0.15 * Math.min(1, agendaSim * 2);
      if (agendaSim >= 0.08) reasons.push("Agenda keywords in thread");
    }
  }

  const win = resolveMeetingWindow(meeting);
  const startMs = win.start.getTime();
  const nearestGapDays = Math.min(
    ...thread.messages.map(
      (m) => Math.abs(new Date(m.sentAt).getTime() - startMs) / DAY_MS
    )
  );
  if (nearestGapDays <= 1) {
    score += 0.15;
    reasons.push("Thread active within a day of the meeting");
  } else if (nearestGapDays <= 3) {
    score += 0.1;
    reasons.push("Thread active within 3 days of the meeting");
  } else if (nearestGapDays <= 7) {
    score += 0.05;
  }

  return { confidence: Math.min(1, Math.round(score * 100) / 100), reasons };
}

export const AUTO_LINK_THRESHOLD = 0.45;

export function suggestThreadLinks(
  meeting: Meeting,
  threads: EmailThreadSummary[],
  selfEmail?: string
): Array<{ thread: EmailThreadSummary; score: LinkScore }> {
  const existing = new Set(
    (meeting.threadLinks ?? []).map((l) => l.threadKey)
  );
  return threads
    .filter((t) => !existing.has(t.threadKey))
    .map((thread) => ({ thread, score: scoreThreadForMeeting(meeting, thread, selfEmail) }))
    .filter((s) => s.score.confidence >= 0.25)
    .sort((a, b) => b.score.confidence - a.score.confidence);
}

/** Merge auto-scored links into a meeting, respecting manual dismissals. */
export function autoLinkThreads(
  meeting: Meeting,
  threads: EmailThreadSummary[],
  selfEmail?: string
): ThreadLink[] {
  const existing = new Map(
    (meeting.threadLinks ?? []).map((l) => [l.threadKey, l])
  );
  const result: ThreadLink[] = [...(meeting.threadLinks ?? [])];
  for (const thread of threads) {
    if (existing.has(thread.threadKey)) continue;
    const { confidence, reasons } = scoreThreadForMeeting(
      meeting,
      thread,
      selfEmail
    );
    if (confidence >= AUTO_LINK_THRESHOLD) {
      result.push({
        threadKey: thread.threadKey,
        gmailThreadId: thread.gmailThreadId,
        subject: thread.subject,
        confidence,
        reasons,
        source: "auto",
        linkedAt: new Date().toISOString(),
      });
    }
  }
  return result;
}

/* ── Owners ─────────────────────────────────────────────────────────── */

export function meetingOrganizer(meeting: Meeting): string {
  if (meeting.organizer?.trim()) return meeting.organizer.trim();
  const withRole = meeting.attendees.find((a) =>
    /organ|host|chair/i.test(a.role ?? "")
  );
  if (withRole) return withRole.name;
  return meeting.attendees[0]?.name ?? "Unassigned";
}

export function momOwner(meeting: Meeting): string {
  return meeting.momOwner?.trim() || meetingOrganizer(meeting);
}

/** When the MOM/follow-up actually went out, if Relay has evidence. */
export function momSentAt(meeting: Meeting): string | undefined {
  if (meeting.momSentAt) return meeting.momSentAt;
  const win = resolveMeetingWindow(meeting);
  const outbound = (meeting.emailTimeline ?? [])
    .filter(
      (e) =>
        e.direction === "outbound" &&
        e.status === "sent" &&
        new Date(e.sentAt).getTime() >= win.start.getTime()
    )
    .sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime());
  return outbound[0]?.sentAt;
}

/* ── Meeting rating ─────────────────────────────────────────────────── */

export interface RatingCriterion {
  key: string;
  label: string;
  points: number;
  max: number;
  detail: string;
}

export interface MeetingRating {
  score: number;
  grade: "Excellent" | "Good" | "Fair" | "Poor";
  criteria: RatingCriterion[];
}

/**
 * Rating /100, computed only from recorded data:
 * agenda 15 · MOM generated 20 · MOM sent ≤24h 20 (sent late 10) ·
 * decisions captured 15 · actions owned+dated 15 (pro-rata) ·
 * actions completed on time 10 (pro-rata of due actions) ·
 * thread follow-up 5.
 */
export function computeMeetingRating(
  meeting: Meeting,
  threads: EmailThreadSummary[] = [],
  now = new Date()
): MeetingRating | null {
  const win = resolveMeetingWindow(meeting);
  const ended = win.end.getTime() <= now.getTime();
  if (meeting.status === "scheduled" && !ended) return null;
  if (meeting.status === "draft") return null;

  const criteria: RatingCriterion[] = [];

  const hasAgenda = Boolean(meeting.agenda?.trim());
  criteria.push({
    key: "agenda",
    label: "Agenda present",
    points: hasAgenda ? 15 : 0,
    max: 15,
    detail: hasAgenda ? "Agenda recorded before the meeting" : "No agenda recorded",
  });

  const hasMom = meeting.summary.trim().length > 0;
  criteria.push({
    key: "mom",
    label: "MOM generated",
    points: hasMom ? 20 : 0,
    max: 20,
    detail: hasMom ? "Summary/MOM on record" : "No MOM generated yet",
  });

  const sentAt = momSentAt(meeting);
  let sentPoints = 0;
  let sentDetail = "MOM not sent yet";
  if (sentAt) {
    const hours = (new Date(sentAt).getTime() - win.end.getTime()) / 3_600_000;
    if (hours <= 24) {
      sentPoints = 20;
      sentDetail = `MOM sent within 24h (${Math.max(0, Math.round(hours))}h after)`;
    } else {
      sentPoints = 10;
      sentDetail = `MOM sent late (${Math.round(hours / 24)}d after)`;
    }
  }
  criteria.push({
    key: "mom-sent",
    label: "MOM sent within 24h",
    points: sentPoints,
    max: 20,
    detail: sentDetail,
  });

  const decisions = meeting.decisions.filter((d) => d.trim()).length;
  criteria.push({
    key: "decisions",
    label: "Decisions captured",
    points: decisions > 0 ? 15 : 0,
    max: 15,
    detail:
      decisions > 0
        ? `${decisions} decision${decisions === 1 ? "" : "s"} recorded`
        : "No decisions recorded",
  });

  const actions = meeting.actionItems;
  const ownedDated = actions.filter(
    (a) =>
      a.owner.trim() &&
      !/unassigned|not stated/i.test(a.owner) &&
      /^\d{4}-\d{2}-\d{2}$/.test(a.dueDate.trim())
  ).length;
  criteria.push({
    key: "actions-owned",
    label: "Actions have owner + date",
    points:
      actions.length === 0
        ? 0
        : Math.round((ownedDated / actions.length) * 15),
    max: 15,
    detail:
      actions.length === 0
        ? "No action items captured"
        : `${ownedDated} of ${actions.length} actions have owner and due date`,
  });

  const todayKey = istDateKey(now);
  const dueActions = actions.filter(
    (a) => /^\d{4}-\d{2}-\d{2}$/.test(a.dueDate.trim()) && a.dueDate <= todayKey
  );
  const doneDue = dueActions.filter((a) => a.completed).length;
  criteria.push({
    key: "actions-done",
    label: "Actions completed on time",
    points:
      dueActions.length === 0
        ? actions.length > 0
          ? 10
          : 0
        : Math.round((doneDue / dueActions.length) * 10),
    max: 10,
    detail:
      dueActions.length === 0
        ? actions.length > 0
          ? "No actions due yet"
          : "No actions to complete"
        : `${doneDue} of ${dueActions.length} due actions completed`,
  });

  const linkedThreads = threads.filter((t) =>
    t.linkedMeetingIds.includes(meeting.id)
  );
  const replyAfter = (meeting.emailTimeline ?? []).some(
    (e) =>
      e.direction === "inbound" &&
      new Date(e.sentAt).getTime() > win.end.getTime()
  );
  const followUp = linkedThreads.length > 0 || replyAfter || Boolean(sentAt);
  criteria.push({
    key: "follow-up",
    label: "Email thread follow-up",
    points: followUp ? 5 : 0,
    max: 5,
    detail: followUp
      ? linkedThreads.length > 0
        ? `${linkedThreads.length} linked email thread${linkedThreads.length === 1 ? "" : "s"}`
        : "Follow-up email activity recorded"
      : "No linked email thread or follow-up",
  });

  const score = criteria.reduce((sum, c) => sum + c.points, 0);
  const grade =
    score >= 85 ? "Excellent" : score >= 65 ? "Good" : score >= 45 ? "Fair" : "Poor";
  return { score, grade, criteria };
}

/* ── Trail ──────────────────────────────────────────────────────────── */

export type TrailNodeKind =
  | "agenda"
  | "email-pre"
  | "meeting"
  | "transcript"
  | "mom"
  | "email-sent"
  | "email-reply"
  | "action";

export interface TrailNode {
  id: string;
  kind: TrailNodeKind;
  at: string;
  title: string;
  detail?: string;
  actor: string;
  status: "done" | "pending" | "overdue" | "info";
}

export function buildTrail(
  meeting: Meeting,
  threads: EmailThreadSummary[] = [],
  now = new Date()
): TrailNode[] {
  const win = resolveMeetingWindow(meeting);
  const nodes: TrailNode[] = [];
  const organiser = meetingOrganizer(meeting);

  if (meeting.agenda?.trim()) {
    nodes.push({
      id: "agenda",
      kind: "agenda",
      at: new Date(win.start.getTime() - DAY_MS).toISOString(),
      title: "Agenda shared",
      detail: meeting.agenda.trim().slice(0, 240),
      actor: organiser,
      status: "done",
    });
  }

  const seenMsg = new Set<string>();
  const emailNodes: TrailNode[] = [];
  const pushEmail = (ev: {
    id: string;
    subject: string;
    snippet: string;
    sentAt: string;
    direction: "outbound" | "inbound";
    from?: string;
    participants: string[];
  }) => {
    if (seenMsg.has(ev.id)) return;
    seenMsg.add(ev.id);
    const before = new Date(ev.sentAt).getTime() < win.start.getTime();
    emailNodes.push({
      id: `email-${ev.id}`,
      kind: before
        ? "email-pre"
        : ev.direction === "outbound"
          ? "email-sent"
          : "email-reply",
      at: ev.sentAt,
      title: ev.subject,
      detail: ev.snippet?.slice(0, 220) || undefined,
      actor:
        ev.direction === "outbound"
          ? momOwner(meeting)
          : senderName(ev.from) ?? ev.participants[0] ?? "Participant",
      status: "done",
    });
  };
  for (const ev of meeting.emailTimeline ?? []) {
    pushEmail({
      id: ev.gmailMessageId || ev.id,
      subject: ev.subject,
      snippet: ev.snippet,
      sentAt: ev.sentAt,
      direction: ev.direction,
      from: ev.from,
      participants: ev.participants,
    });
  }
  for (const thread of threads.filter((t) =>
    t.linkedMeetingIds.includes(meeting.id)
  )) {
    for (const m of thread.messages) pushEmail(m);
  }
  nodes.push(...emailNodes);

  nodes.push({
    id: "meeting",
    kind: "meeting",
    at: win.startsAt,
    title: meeting.title,
    detail: `${meeting.durationMinutes ?? win.durationMinutes} min · ${meeting.attendees.map((a) => a.name).join(", ") || "No attendees listed"}`,
    actor: organiser,
    status: win.end.getTime() <= now.getTime() ? "done" : "pending",
  });

  if (meeting.transcript.trim()) {
    nodes.push({
      id: "transcript",
      kind: "transcript",
      at: win.endsAt,
      title: "Recording transcribed",
      detail: `${meeting.transcript.trim().split(/\s+/).length} words captured`,
      actor: "Relay",
      status: "done",
    });
  }

  if (meeting.summary.trim()) {
    const sentAt = momSentAt(meeting);
    nodes.push({
      id: "mom",
      kind: "mom",
      at: sentAt ?? win.endsAt,
      title: sentAt ? "MOM sent" : "MOM ready, not sent",
      detail:
        meeting.decisions.length > 0
          ? `${meeting.decisions.length} decisions · ${meeting.actionItems.length} actions`
          : meeting.summary.slice(0, 200),
      actor: momOwner(meeting),
      status: sentAt
        ? "done"
        : now.getTime() - win.end.getTime() > DAY_MS
          ? "overdue"
          : "pending",
    });
  }

  const todayKey = istDateKey(now);
  for (const action of meeting.actionItems) {
    const dated = /^\d{4}-\d{2}-\d{2}$/.test(action.dueDate.trim());
    nodes.push({
      id: `action-${action.id}`,
      kind: "action",
      at: dated
        ? `${action.dueDate}T06:30:00.000Z` /* 12:00 IST, tz-stable */
        : win.endsAt,
      title: action.task,
      detail: dated ? `Due ${action.dueDate}` : "No due date",
      actor: action.owner || "Unassigned",
      status: action.completed
        ? "done"
        : dated && action.dueDate < todayKey
          ? "overdue"
          : "pending",
    });
  }

  return nodes.sort(
    (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime()
  );
}

/* ── Alerts / Daily Final Check ─────────────────────────────────────── */

export type AlertKind =
  | "mom-not-sent"
  | "action-overdue"
  | "thread-quiet"
  | "thread-missed";

export interface RelayAlert {
  id: string;
  kind: AlertKind;
  title: string;
  detail: string;
  since: string;
  owner: string;
  meetingId?: string;
  meetingTitle?: string;
  threadKey?: string;
  actionLabel: string;
  href: string;
  severity: "high" | "medium";
}

export function computeAlerts(
  meetings: Meeting[],
  threads: EmailThreadSummary[],
  now = new Date()
): RelayAlert[] {
  const alerts: RelayAlert[] = [];
  const todayKey = istDateKey(now);

  for (const meeting of meetings) {
    const win = resolveMeetingWindow(meeting);
    const endedMs = win.end.getTime();
    if (
      meeting.status === "completed" &&
      meeting.summary.trim() &&
      !momSentAt(meeting) &&
      now.getTime() - endedMs > DAY_MS
    ) {
      const days = Math.floor((now.getTime() - endedMs) / DAY_MS);
      alerts.push({
        id: `mom-${meeting.id}`,
        kind: "mom-not-sent",
        title: `MOM not sent: ${meeting.title}`,
        detail: `Meeting ended ${days} day${days === 1 ? "" : "s"} ago, MOM is ready but not sent.`,
        since: new Date(endedMs + DAY_MS).toISOString(),
        owner: momOwner(meeting),
        meetingId: meeting.id,
        meetingTitle: meeting.title,
        actionLabel: "Send MOM",
        href: `/meetings/${meeting.id}`,
        severity: days >= 3 ? "high" : "medium",
      });
    }

    for (const action of meeting.actionItems) {
      if (
        !action.completed &&
        /^\d{4}-\d{2}-\d{2}$/.test(action.dueDate.trim()) &&
        action.dueDate < todayKey
      ) {
        const days = Math.round(
          (new Date(`${todayKey}T00:00:00Z`).getTime() -
            new Date(`${action.dueDate}T00:00:00Z`).getTime()) /
            DAY_MS
        );
        alerts.push({
          id: `action-${meeting.id}-${action.id}`,
          kind: "action-overdue",
          title: action.task,
          detail: `Overdue by ${days} day${days === 1 ? "" : "s"} · from ${meeting.title}`,
          since: `${action.dueDate}T06:30:00.000Z` /* 12:00 IST, tz-stable */,
          owner: action.owner || "Unassigned",
          meetingId: meeting.id,
          meetingTitle: meeting.title,
          actionLabel: "Open meeting",
          href: `/meetings/${meeting.id}`,
          severity: days >= 3 ? "high" : "medium",
        });
      }
    }
  }

  const missedPatterns = new Set<string>();
  for (const thread of threads) {
    if (thread.cadence?.missedDay) {
      // Daily reports arrive as a new Gmail thread each day; alert once
      // per cadence pattern, on the most recent thread.
      if (missedPatterns.has(thread.pattern)) continue;
      missedPatterns.add(thread.pattern);
      alerts.push({
        id: `missed-${thread.threadKey}-${thread.cadence.missedDay}`,
        kind: "thread-missed",
        title: `${thread.cadence.label} thread missed: ${thread.subject}`,
        detail: `Expected on ${thread.cadence.missedDay}, last activity ${istDateKey(thread.lastAt)}. Cadence from ${thread.cadence.activeDays.length} active days.`,
        since: `${thread.cadence.missedDay}T06:30:00.000Z`,
        owner: thread.owner ?? "Unknown sender",
        threadKey: thread.threadKey,
        meetingId: thread.linkedMeetingIds[0],
        actionLabel: "Open thread",
        href: "/threads",
        severity: "high",
      });
    } else if (
      thread.lastDirection === "outbound" &&
      thread.quietDays >= 3 &&
      thread.linkedMeetingIds.length > 0
    ) {
      alerts.push({
        id: `quiet-${thread.threadKey}`,
        kind: "thread-quiet",
        title: `No reply: ${thread.subject}`,
        detail: `Follow-up sent ${thread.quietDays} days ago, thread has gone quiet.`,
        since: thread.lastAt,
        owner: thread.owner ?? "Thread owner",
        threadKey: thread.threadKey,
        meetingId: thread.linkedMeetingIds[0],
        actionLabel: "Nudge",
        href: thread.linkedMeetingIds[0]
          ? `/meetings/${thread.linkedMeetingIds[0]}`
          : "/threads",
        severity: thread.quietDays >= 7 ? "high" : "medium",
      });
    }
  }

  const rank = { high: 0, medium: 1 } as const;
  return alerts.sort(
    (a, b) =>
      rank[a.severity] - rank[b.severity] ||
      new Date(a.since).getTime() - new Date(b.since).getTime()
  );
}
