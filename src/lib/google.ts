import { resolveMeetingWindow } from "./format";
import {
  clearGoogleConnectionStored,
  getGoogleConnectionStored,
  isGoogleConfigured,
  saveGoogleConnectionStored,
  setSetting,
  type GoogleConnectionStored,
} from "./settings";
import { autoLinkThreads, collectThreads, GMAIL_THREAD_CACHE_KEY } from "./trails";
import { meetingStore } from "./storage";
import type { Attendee, CachedGmailMessage, GmailThreadCache, LinkedEmailEvent, Meeting } from "./types";

export const GOOGLE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/userinfo.email",
];

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
/** Primary calendar only — secondary/shared/audience calendars are never synced. */
const GOOGLE_PRIMARY_CALENDAR_ID = "primary";
const GOOGLE_CALENDAR_EVENTS_URL = `https://www.googleapis.com/calendar/v3/calendars/${GOOGLE_PRIMARY_CALENDAR_ID}/events`;
/** Sync window for one-off events. */
const SYNC_PAST_DAYS = 30;
const SYNC_FUTURE_DAYS = 60;
/**
 * Recurring series get a shorter future horizon: a daily stand-up would
 * otherwise import ~60 empty future instances per series and flood the
 * meetings list. Instances roll in as the horizon advances on each sync.
 */
const RECURRING_FUTURE_DAYS = 21;
const GOOGLE_GMAIL_MESSAGES_URL =
  "https://gmail.googleapis.com/gmail/v1/users/me/messages";

export function getGoogleRedirectUri(request: Request): string {
  const explicit = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (explicit) return explicit;

  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    new URL(request.url).protocol.replace(":", "");
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.trim() ||
    new URL(request.url).host;

  return `${proto}://${host}/api/google/callback`;
}

export function buildGoogleAuthUrl(params: {
  redirectUri: string;
  state: string;
}): string {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error("GOOGLE_CLIENT_ID is not configured.");
  }

  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_OAUTH_SCOPES.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", params.state);
  return url.toString();
}

export async function exchangeGoogleCode(params: {
  code: string;
  redirectUri: string;
}): Promise<GoogleConnectionStored> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth credentials are not configured.");
  }

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const tokenText = await tokenRes.text();
  if (!tokenRes.ok) {
    throw new Error(
      `Google token exchange failed (${tokenRes.status}): ${tokenText.slice(0, 300)}`
    );
  }

  const tokenData = JSON.parse(tokenText) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };

  if (!tokenData.access_token) {
    throw new Error("Google token response did not include access_token.");
  }

  const userRes = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userRes.ok) {
    throw new Error(`Failed to fetch Google user email (${userRes.status}).`);
  }
  const userInfo = (await userRes.json()) as { email?: string };
  const email = userInfo.email?.trim();
  if (!email) {
    throw new Error("Google userinfo did not return an email address.");
  }

  const existing = await getGoogleConnectionStored();
  const refreshToken =
    tokenData.refresh_token?.trim() ||
    (existing?.email === email ? existing.refreshToken : undefined);

  if (!refreshToken) {
    throw new Error(
      "Google did not return a refresh token. Please revoke access in Google Account permissions and reconnect."
    );
  }

  const expiresInSec =
    typeof tokenData.expires_in === "number" ? tokenData.expires_in : 3600;

  const stored: GoogleConnectionStored = {
    email,
    refreshToken,
    accessToken: tokenData.access_token,
    accessTokenExpiresAt: Date.now() + expiresInSec * 1000,
    scope: tokenData.scope,
    connectedAt: new Date().toISOString(),
    lastSyncAt: existing?.email === email ? existing.lastSyncAt : undefined,
    lastSyncSummary:
      existing?.email === email ? existing.lastSyncSummary : undefined,
  };

  await saveGoogleConnectionStored(stored);
  return stored;
}

export async function disconnectGoogle(): Promise<void> {
  const stored = await getGoogleConnectionStored();
  if (stored?.refreshToken || stored?.accessToken) {
    const tokenToRevoke = stored.refreshToken || stored.accessToken!;
    try {
      await fetch(GOOGLE_REVOKE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: tokenToRevoke }),
      });
    } catch {
      // Best-effort revoke
    }
  }
  await clearGoogleConnectionStored();
}

export async function getValidGoogleAccessToken(): Promise<{
  accessToken: string;
  email: string;
  stored: GoogleConnectionStored;
}> {
  if (!isGoogleConfigured()) {
    throw new Error("Google OAuth is not configured in environment.");
  }

  const stored = await getGoogleConnectionStored();
  if (!stored || !stored.refreshToken) {
    throw new Error("Google account is not connected.");
  }

  if (
    stored.accessToken &&
    stored.accessTokenExpiresAt &&
    stored.accessTokenExpiresAt > Date.now() + 60_000
  ) {
    return { accessToken: stored.accessToken, email: stored.email, stored };
  }

  const clientId = process.env.GOOGLE_CLIENT_ID!.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET!.trim();

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: stored.refreshToken,
      grant_type: "refresh_token",
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `Failed to refresh Google access token (${res.status}): ${text.slice(0, 300)}`
    );
  }

  const data = JSON.parse(text) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) {
    throw new Error("Google refresh response did not return access_token.");
  }

  const updated: GoogleConnectionStored = {
    ...stored,
    accessToken: data.access_token,
    accessTokenExpiresAt:
      Date.now() + (typeof data.expires_in === "number" ? data.expires_in : 3600) * 1000,
    refreshToken: data.refresh_token?.trim() || stored.refreshToken,
  };
  await saveGoogleConnectionStored(updated);

  return { accessToken: data.access_token, email: updated.email, stored: updated };
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

function cleanCalendarDescription(raw?: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const text = decodeHtmlEntities(
    raw
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text || undefined;
}

interface GoogleCalendarEvent {
  id?: string;
  recurringEventId?: string;
  originalStartTime?: { dateTime?: string; date?: string };
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  hangoutLink?: string;
  conferenceData?: {
    entryPoints?: Array<{ entryPointType?: string; uri?: string }>;
  };
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  organizer?: { email?: string; displayName?: string; self?: boolean };
  attendees?: Array<{
    email?: string;
    displayName?: string;
    resource?: boolean;
    self?: boolean;
  }>;
}

function parseCalendarEventWindow(ev: GoogleCalendarEvent): {
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
} | null {
  if (ev.start?.dateTime) {
    const start = new Date(ev.start.dateTime);
    if (Number.isNaN(start.getTime())) return null;
    const end = ev.end?.dateTime ? new Date(ev.end.dateTime) : null;
    const validEnd =
      end && !Number.isNaN(end.getTime()) && end.getTime() > start.getTime()
        ? end
        : new Date(start.getTime() + 30 * 60_000);
    const durationMinutes = Math.max(
      5,
      Math.round((validEnd.getTime() - start.getTime()) / 60_000)
    );
    return {
      startsAt: start.toISOString(),
      endsAt: validEnd.toISOString(),
      durationMinutes,
    };
  }

  if (ev.start?.date) {
    const start = new Date(`${ev.start.date}T09:00:00.000Z`);
    if (Number.isNaN(start.getTime())) return null;
    const end = new Date(start.getTime() + 60 * 60_000);
    return {
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      durationMinutes: 60,
    };
  }

  return null;
}

function extractMeetLink(ev: GoogleCalendarEvent): string | undefined {
  if (ev.hangoutLink?.trim()) return ev.hangoutLink.trim();
  const videoEntry = ev.conferenceData?.entryPoints?.find(
    (entry) => entry.entryPointType === "video" && entry.uri?.trim()
  );
  return videoEntry?.uri?.trim() || undefined;
}

function mapCalendarAttendees(ev: GoogleCalendarEvent): Attendee[] {
  if (!Array.isArray(ev.attendees)) return [];
  const result: Attendee[] = [];
  for (const att of ev.attendees) {
    if (att.resource) continue;
    const email = att.email?.trim();
    const displayName = att.displayName?.trim();
    const name = displayName || (email ? email.split("@")[0] : "");
    if (!name && !email) continue;
    result.push({
      name: name || email || "Guest",
      ...(email ? { email } : {}),
    });
  }
  return result;
}

/** Google instance ids look like "{seriesId}_{yyyymmddThhmmssZ}". */
function isRecurringInstanceId(googleEventId?: string): boolean {
  return Boolean(googleEventId && /_\d{8}T\d{6}Z?$/.test(googleEventId));
}

function meetingHasContent(m: Meeting): boolean {
  return Boolean(
    m.transcript.trim() ||
      m.summary.trim() ||
      m.decisions.length > 0 ||
      (m.openQuestions?.length ?? 0) > 0 ||
      m.actionItems.length > 0 ||
      m.emailTimeline.length > 0 ||
      (m.threadLinks?.length ?? 0) > 0 ||
      m.momSentAt ||
      m.status !== "scheduled"
  );
}

/**
 * Reconcile previously-imported calendar rows: prune empty scheduled
 * Google meetings beyond the sync window, far-future recurring instances
 * beyond the recurring horizon, non-primary-calendar copies, and exact
 * duplicates (same normalised title + start), keeping the primary /
 * content-bearing copy. Meetings with transcripts, MOMs or actions are
 * never touched.
 */
async function reconcileSyncedMeetings(now: number): Promise<number> {
  const meetings = await meetingStore.listMeetings();
  const windowEnd = now + SYNC_FUTURE_DAYS * 86_400_000;
  const recurringEnd = now + RECURRING_FUTURE_DAYS * 86_400_000;
  const windowStart = now - SYNC_PAST_DAYS * 86_400_000;

  const byTitleStart = new Map<string, Meeting[]>();
  for (const m of meetings) {
    if (!m.googleEventId) continue;
    const key = `${m.title.trim().toLowerCase()}|${m.startsAt || m.date}`;
    byTitleStart.set(key, [...(byTitleStart.get(key) ?? []), m]);
  }
  const duplicateIds = new Set<string>();
  for (const group of byTitleStart.values()) {
    if (group.length < 2) continue;
    const ranked = [...group].sort((a, b) => {
      const score = (m: Meeting) =>
        (meetingHasContent(m) ? 4 : 0) +
        (m.googleCalendarId === GOOGLE_PRIMARY_CALENDAR_ID ? 2 : 0) +
        (m.googleCalendarId ? 1 : 0);
      return score(b) - score(a);
    });
    for (const loser of ranked.slice(1)) {
      if (!meetingHasContent(loser)) duplicateIds.add(loser.id);
    }
  }

  let pruned = 0;
  for (const m of meetings) {
    if (!m.googleEventId || meetingHasContent(m)) continue;
    const start = new Date(m.startsAt || m.date).getTime();
    if (!Number.isFinite(start)) continue;
    const recurring = Boolean(
      m.googleRecurringEventId || isRecurringInstanceId(m.googleEventId)
    );
    const nonPrimary = Boolean(
      m.googleCalendarId && m.googleCalendarId !== GOOGLE_PRIMARY_CALENDAR_ID
    );
    if (
      duplicateIds.has(m.id) ||
      nonPrimary ||
      start > windowEnd ||
      start < windowStart ||
      (recurring && start > recurringEnd)
    ) {
      if (await meetingStore.deleteMeeting(m.id)) pruned += 1;
    }
  }
  return pruned;
}

async function fetchGoogleCalendarEvents(accessToken: string): Promise<GoogleCalendarEvent[]> {
  const now = Date.now();
  const timeMin = new Date(now - SYNC_PAST_DAYS * 86_400_000).toISOString();
  const timeMax = new Date(now + SYNC_FUTURE_DAYS * 86_400_000).toISOString();

  const events: GoogleCalendarEvent[] = [];
  let pageToken: string | undefined;

  do {
    const url = new URL(GOOGLE_CALENDAR_EVENTS_URL);
    url.searchParams.set("timeMin", timeMin);
    url.searchParams.set("timeMax", timeMax);
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("orderBy", "startTime");
    url.searchParams.set("maxResults", "250");
    if (pageToken) {
      url.searchParams.set("pageToken", pageToken);
    }

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(
        `Google Calendar API error (${res.status}): ${text.slice(0, 300)}`
      );
    }
    const data = JSON.parse(text) as {
      items?: GoogleCalendarEvent[];
      nextPageToken?: string;
    };
    if (Array.isArray(data.items)) {
      events.push(...data.items);
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return events;
}

function formatGmailSearchDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}/${m}/${d}`;
}

function extractEmailAddresses(headerValue: string): string[] {
  const matches = headerValue.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi);
  if (!matches) return [];
  return Array.from(new Set(matches.map((e) => e.toLowerCase())));
}

interface GmailMessageDetail {
  id?: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: {
    headers?: Array<{ name?: string; value?: string }>;
  };
}

function getHeader(msg: GmailMessageDetail, name: string): string {
  const target = name.toLowerCase();
  const found = msg.payload?.headers?.find(
    (h) => h.name?.toLowerCase() === target
  );
  return found?.value?.trim() || "";
}

async function fetchGmailTrailForMeeting(
  meeting: Meeting,
  accessToken: string,
  connectedEmail: string
): Promise<LinkedEmailEvent[]> {
  const selfLower = connectedEmail.toLowerCase();
  const attendeeEmails = Array.from(
    new Set(
      meeting.attendees
        .map((a) => a.email?.trim().toLowerCase())
        .filter((email): email is string => Boolean(email && email !== selfLower))
    )
  ).slice(0, 6);

  if (attendeeEmails.length === 0) {
    return [];
  }

  const win = resolveMeetingWindow(meeting);
  const startMs = win.start.getTime();
  const afterDate = new Date(startMs - 14 * 86_400_000);
  const beforeDate = new Date(startMs + 15 * 86_400_000);

  const participantQuery = attendeeEmails
    .map((email) => `from:${email} OR to:${email}`)
    .join(" OR ");
  const query = `(${participantQuery}) after:${formatGmailSearchDate(afterDate)} before:${formatGmailSearchDate(beforeDate)}`;

  const listUrl = new URL(GOOGLE_GMAIL_MESSAGES_URL);
  listUrl.searchParams.set("q", query);
  listUrl.searchParams.set("maxResults", "15");

  const listRes = await fetch(listUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!listRes.ok) {
    const errText = await listRes.text().catch(() => "");
    console.warn(
      `[google] Gmail search failed for meeting ${meeting.id} (${listRes.status}): ${errText.slice(0, 200)}`
    );
    return [];
  }

  const listData = (await listRes.json()) as {
    messages?: Array<{ id?: string; threadId?: string }>;
  };
  const messageRefs = (listData.messages ?? []).filter(
    (m): m is { id: string; threadId?: string } => Boolean(m.id)
  );
  if (messageRefs.length === 0) {
    return [];
  }

  const existingIds = new Set<string>();
  for (const existing of meeting.emailTimeline) {
    existingIds.add(existing.id);
    if (existing.gmailMessageId) existingIds.add(existing.gmailMessageId);
  }

  const newRefs = messageRefs.filter(
    (ref) => !existingIds.has(ref.id) && !existingIds.has(`gmail-${ref.id}`)
  );
  if (newRefs.length === 0) {
    return [];
  }

  const results: LinkedEmailEvent[] = [];
  for (const ref of newRefs) {
    const msgUrl = new URL(`${GOOGLE_GMAIL_MESSAGES_URL}/${encodeURIComponent(ref.id)}`);
    msgUrl.searchParams.set("format", "metadata");
    for (const h of ["Subject", "From", "To", "Cc", "Date"]) {
      msgUrl.searchParams.append("metadataHeaders", h);
    }

    const msgRes = await fetch(msgUrl.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!msgRes.ok) continue;

    const detail = (await msgRes.json()) as GmailMessageDetail;
    const msgId = detail.id || ref.id;
    const subject = getHeader(detail, "Subject") || "(No subject)";
    const from = getHeader(detail, "From");
    const to = getHeader(detail, "To");
    const cc = getHeader(detail, "Cc");
    const dateHeader = getHeader(detail, "Date");

    let sentDate = dateHeader ? new Date(dateHeader) : null;
    if (!sentDate || Number.isNaN(sentDate.getTime())) {
      const internalMs = detail.internalDate ? Number(detail.internalDate) : NaN;
      sentDate = Number.isFinite(internalMs) ? new Date(internalMs) : new Date();
    }

    const sentAtIso = sentDate.toISOString();
    const trailDirection: "pre" | "post" =
      sentDate.getTime() < startMs ? "pre" : "post";

    const fromEmails = extractEmailAddresses(from);
    const isOutbound =
      fromEmails.includes(selfLower) ||
      Boolean(detail.labelIds?.includes("SENT"));
    const direction: "outbound" | "inbound" = isOutbound ? "outbound" : "inbound";

    const participants = Array.from(
      new Set([
        ...fromEmails,
        ...extractEmailAddresses(to),
        ...extractEmailAddresses(cc),
      ])
    );

    results.push({
      id: `gmail-${msgId}`,
      gmailMessageId: msgId,
      threadId: detail.threadId || ref.threadId,
      direction,
      trailDirection,
      from: from || undefined,
      date: sentAtIso,
      subject,
      participants,
      snippet: decodeHtmlEntities(detail.snippet || "").trim(),
      sentAt: sentAtIso,
      status: direction === "outbound" ? "sent" : "received",
      source: "gmail",
    });
  }

  return results;
}

export interface GoogleSyncSummary {
  calendarEventsFetched: number;
  meetingsCreated: number;
  meetingsUpdated: number;
  meetingsPruned?: number;
  gmailMeetingsScanned: number;
  gmailMessagesAdded: number;
  cachedThreadMessages?: number;
  autoLinkedThreads?: number;
  syncedAt: string;
}

export async function syncGoogleCalendarAndGmail(): Promise<GoogleSyncSummary> {
  const { accessToken, email, stored } = await getValidGoogleAccessToken();

  // 1. Pull Calendar events (past 30 days to next 60 days) & upsert by googleEventId
  const calendarEvents = await fetchGoogleCalendarEvents(accessToken);
  let meetingsCreated = 0;
  let meetingsUpdated = 0;
  const syncNow = Date.now();
  const windowStart = syncNow - SYNC_PAST_DAYS * 86_400_000;
  const windowEnd = syncNow + SYNC_FUTURE_DAYS * 86_400_000;
  const recurringEnd = syncNow + RECURRING_FUTURE_DAYS * 86_400_000;
  const seenInstanceKeys = new Set<string>();

  for (const ev of calendarEvents) {
    if (!ev.id || ev.status === "cancelled") continue;
    const window = parseCalendarEventWindow(ev);
    if (!window) continue;
    const startMs = new Date(window.startsAt).getTime();
    // Defence in depth: never import outside the sync window, even if
    // the API returns more (e.g. all-day/recurring edge cases).
    if (startMs < windowStart || startMs > windowEnd) continue;
    const recurring = Boolean(ev.recurringEventId || isRecurringInstanceId(ev.id));
    if (recurring && startMs > recurringEnd) continue;
    const instanceKey = `${ev.recurringEventId || ev.id}|${window.startsAt}`;
    if (seenInstanceKeys.has(instanceKey)) continue;
    seenInstanceKeys.add(instanceKey);

    const title = ev.summary?.trim() || "Untitled Calendar Event";
    const attendees = mapCalendarAttendees(ev);
    const agenda = cleanCalendarDescription(ev.description);
    const location = ev.location?.trim() || undefined;
    const meetLink = extractMeetLink(ev);

    const existing = await meetingStore.getMeetingByGoogleEventId(ev.id);
    if (!existing) {
      await meetingStore.createMeeting({
        title,
        date: window.startsAt,
        startsAt: window.startsAt,
        endsAt: window.endsAt,
        durationMinutes: window.durationMinutes,
        agenda,
        location,
        meetLink,
        organizer:
          ev.organizer?.displayName?.trim() ||
          ev.organizer?.email?.trim() ||
          undefined,
        googleEventId: ev.id,
        googleCalendarId: GOOGLE_PRIMARY_CALENDAR_ID,
        googleRecurringEventId: ev.recurringEventId,
        status: "scheduled",
        attendees,
        transcript: "",
        summary: "",
        decisions: [],
        actionItems: [],
        followUpEmail: {
          subject: `Follow-up: ${title}`,
          body: "",
        },
        emailTimeline: [],
      });
      meetingsCreated += 1;
    } else {
      // Preserve completed/existing summaries, transcripts, decisions, actionItems, followUpEmail, and status
      await meetingStore.updateMeeting(existing.id, {
        title,
        date: window.startsAt,
        startsAt: window.startsAt,
        endsAt: window.endsAt,
        durationMinutes: window.durationMinutes,
        attendees: attendees.length > 0 ? attendees : existing.attendees,
        agenda: agenda !== undefined ? agenda : existing.agenda,
        location,
        meetLink,
        googleEventId: ev.id,
        googleCalendarId: GOOGLE_PRIMARY_CALENDAR_ID,
        googleRecurringEventId: ev.recurringEventId,
      });
      meetingsUpdated += 1;
    }
  }

  const meetingsPruned = await reconcileSyncedMeetings(syncNow);

  // 2. Sync Gmail trail for meetings in window (or with external attendees)
  const allMeetings = await meetingStore.listMeetings();
  const minWindow = Date.now() - 45 * 86_400_000;
  const maxWindow = Date.now() + 75 * 86_400_000;

  const trailTargets = allMeetings.filter((m) => {
    const t = new Date(m.startsAt || m.date).getTime();
    return Number.isFinite(t) && t >= minWindow && t <= maxWindow;
  });

  let gmailMeetingsScanned = 0;
  let gmailMessagesAdded = 0;

  const BATCH_SIZE = 4;
  for (let i = 0; i < trailTargets.length; i += BATCH_SIZE) {
    const batch = trailTargets.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (meeting) => {
        const hasExternalEmail = meeting.attendees.some(
          (a) => a.email && a.email.trim().toLowerCase() !== email.toLowerCase()
        );
        if (!hasExternalEmail) return;
        gmailMeetingsScanned += 1;

        const newEvents = await fetchGmailTrailForMeeting(
          meeting,
          accessToken,
          email
        );
        if (newEvents.length > 0) {
          const merged = [...meeting.emailTimeline, ...newEvents];
          await meetingStore.updateMeeting(meeting.id, {
            emailTimeline: merged,
          });
          gmailMessagesAdded += newEvents.length;
        }
      })
    );
  }

  // 3. Cache recent Gmail (21d) for thread linking + cadence detection,
  // then auto-link threads to meetings by participant/subject/agenda/time.
  let cachedThreadMessages = 0;
  let autoLinkedThreads = 0;
  try {
    const cached = await fetchRecentGmailMessages(accessToken, email);
    cachedThreadMessages = cached.length;
    const cache: GmailThreadCache = {
      fetchedAt: new Date().toISOString(),
      email,
      messages: cached,
    };
    await setSetting(GMAIL_THREAD_CACHE_KEY, cache);
    const freshMeetings = await meetingStore.listMeetings();
    const threads = collectThreads(freshMeetings, cached);
    for (const meeting of freshMeetings) {
      const links = autoLinkThreads(meeting, threads, email);
      if (links.length > (meeting.threadLinks?.length ?? 0)) {
        autoLinkedThreads +=
          links.length - (meeting.threadLinks?.length ?? 0);
        await meetingStore.updateMeeting(meeting.id, { threadLinks: links });
      }
    }
  } catch (err) {
    console.warn(
      `[google] Gmail thread cache failed: ${err instanceof Error ? err.message : err}`
    );
  }

  const syncedAt = new Date().toISOString();
  const summaryText = `Synced ${calendarEvents.length} calendar events (${meetingsCreated} new, ${meetingsUpdated} updated, ${meetingsPruned} pruned), ${gmailMessagesAdded} Gmail message${gmailMessagesAdded === 1 ? "" : "s"}, ${cachedThreadMessages} cached thread messages, ${autoLinkedThreads} auto-linked threads.`;

  await saveGoogleConnectionStored({
    ...stored,
    accessToken,
    lastSyncAt: syncedAt,
    lastSyncSummary: summaryText,
  });

  return {
    calendarEventsFetched: calendarEvents.length,
    meetingsCreated,
    meetingsUpdated,
    meetingsPruned,
    gmailMeetingsScanned,
    gmailMessagesAdded,
    cachedThreadMessages,
    autoLinkedThreads,
    syncedAt,
  };
}

export async function syncGmailTrailForSingleMeeting(
  meetingId: string
): Promise<{ meeting: Meeting; addedCount: number }> {
  const meeting = await meetingStore.getMeetingById(meetingId);
  if (!meeting) {
    throw new Error("Meeting not found.");
  }

  const { accessToken, email } = await getValidGoogleAccessToken();
  const newEvents = await fetchGmailTrailForMeeting(meeting, accessToken, email);
  if (newEvents.length === 0) {
    return { meeting, addedCount: 0 };
  }

  const updated = await meetingStore.updateMeeting(meeting.id, {
    emailTimeline: [...meeting.emailTimeline, ...newEvents],
  });
  return {
    meeting: updated ?? meeting,
    addedCount: newEvents.length,
  };
}

function encodeMimeHeader(value: string): string {
  // Use RFC 2047 UTF-8 Base64 encoding when non-ASCII characters are present
  if (/^[\x20-\x7E]*$/.test(value)) {
    return value.replace(/[\r\n]+/g, " ");
  }
  const clean = value.replace(/[\r\n]+/g, " ");
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

export async function sendFollowUpViaGmail(params: {
  meeting: Meeting;
  to: string[];
  cc?: string[];
  subject: string;
  body: string;
}): Promise<{ meeting: Meeting; messageId: string }> {
  const { accessToken, email: fromEmail } = await getValidGoogleAccessToken();

  const validEmail = (e: string) => /^[^\s@,;<>\r\n]+@[^\s@,;<>\r\n]+\.[^\s@,;<>\r\n]+$/.test(e);
  const cleanTo = params.to.map((e) => e.trim()).filter(Boolean);
  const cleanCc = (params.cc ?? []).map((e) => e.trim()).filter(Boolean);
  const invalid = [...cleanTo, ...cleanCc].filter((e) => !validEmail(e));
  if (invalid.length) throw new Error(`Invalid recipient email: ${invalid[0]}`);
  if (cleanTo.length === 0) {
    throw new Error("At least one recipient email address is required.");
  }

  const subject = params.subject.trim();
  const body = params.body.trim();
  if (!subject || !body) {
    throw new Error("Email subject and body are required.");
  }

  const headerLines = [
    `From: ${fromEmail}`,
    `To: ${cleanTo.join(", ")}`,
    ...(cleanCc.length > 0 ? [`Cc: ${cleanCc.join(", ")}`] : []),
    `Subject: ${encodeMimeHeader(subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
  ];

  const rawMessage = `${headerLines.join("\r\n")}\r\n\r\n${body}`;
  const encodedRaw = Buffer.from(rawMessage, "utf8").toString("base64url");

  const sendRes = await fetch(`${GOOGLE_GMAIL_MESSAGES_URL}/send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw: encodedRaw }),
  });

  const sendText = await sendRes.text();
  if (!sendRes.ok) {
    throw new Error(
      `Gmail send failed (${sendRes.status}): ${sendText.slice(0, 300)}`
    );
  }

  const sentData = JSON.parse(sendText) as { id?: string; threadId?: string };
  const messageId = sentData.id || `sent-${Date.now()}`;
  const nowIso = new Date().toISOString();

  const newEvent: LinkedEmailEvent = {
    id: `gmail-${messageId}`,
    gmailMessageId: sentData.id,
    threadId: sentData.threadId,
    direction: "outbound",
    trailDirection: "post",
    from: fromEmail,
    date: nowIso,
    subject,
    participants: [...cleanTo, ...cleanCc],
    snippet: body.slice(0, 220) + (body.length > 220 ? "..." : ""),
    sentAt: nowIso,
    status: "sent",
    source: "gmail",
  };

  const updated = await meetingStore.updateMeeting(params.meeting.id, {
    momSentAt: nowIso,
    followUpEmail: { subject, body },
    emailTimeline: [...params.meeting.emailTimeline, newEvent],
  });

  if (!updated) {
    throw new Error("Meeting not found while saving sent email trail.");
  }

  return { meeting: updated, messageId };
}

/**
 * Recent Gmail metadata (21 days, newest 80) for thread linking and
 * recurring-thread cadence detection. Metadata only, never bodies.
 */
export async function fetchRecentGmailMessages(
  accessToken: string,
  connectedEmail: string
): Promise<CachedGmailMessage[]> {
  const selfLower = connectedEmail.toLowerCase();
  const after = new Date(Date.now() - 21 * 86_400_000);
  const listUrl = new URL(GOOGLE_GMAIL_MESSAGES_URL);
  listUrl.searchParams.set(
    "q",
    `after:${formatGmailSearchDate(after)} -category:promotions -category:social`
  );
  listUrl.searchParams.set("maxResults", "80");

  const listRes = await fetch(listUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!listRes.ok) {
    throw new Error(`Gmail recent search failed (${listRes.status}).`);
  }
  const listData = (await listRes.json()) as {
    messages?: Array<{ id?: string; threadId?: string }>;
  };
  const refs = (listData.messages ?? []).filter(
    (m): m is { id: string; threadId?: string } => Boolean(m.id)
  );

  const results: CachedGmailMessage[] = [];
  const BATCH = 8;
  for (let i = 0; i < refs.length; i += BATCH) {
    const batch = refs.slice(i, i + BATCH);
    const fetched = await Promise.all(
      batch.map(async (ref) => {
        const msgUrl = new URL(
          `${GOOGLE_GMAIL_MESSAGES_URL}/${encodeURIComponent(ref.id)}`
        );
        msgUrl.searchParams.set("format", "metadata");
        for (const h of ["Subject", "From", "To", "Cc", "Date"]) {
          msgUrl.searchParams.append("metadataHeaders", h);
        }
        const res = await fetch(msgUrl.toString(), {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) return null;
        const detail = (await res.json()) as GmailMessageDetail;
        const from = getHeader(detail, "From");
        const dateHeader = getHeader(detail, "Date");
        let sentDate = dateHeader ? new Date(dateHeader) : null;
        if (!sentDate || Number.isNaN(sentDate.getTime())) {
          const internalMs = detail.internalDate
            ? Number(detail.internalDate)
            : NaN;
          sentDate = Number.isFinite(internalMs)
            ? new Date(internalMs)
            : new Date();
        }
        const fromEmails = extractEmailAddresses(from);
        const isOutbound =
          fromEmails.includes(selfLower) ||
          Boolean(detail.labelIds?.includes("SENT"));
        return {
          gmailMessageId: detail.id || ref.id,
          threadId: detail.threadId || ref.threadId,
          subject: getHeader(detail, "Subject") || "(No subject)",
          from: from || undefined,
          participants: Array.from(
            new Set([
              ...fromEmails,
              ...extractEmailAddresses(getHeader(detail, "To")),
              ...extractEmailAddresses(getHeader(detail, "Cc")),
            ])
          ),
          snippet: decodeHtmlEntities(detail.snippet || "").trim(),
          sentAt: sentDate.toISOString(),
          direction: isOutbound ? "outbound" : "inbound",
        } satisfies CachedGmailMessage;
      })
    );
    for (const item of fetched) if (item) results.push(item);
  }
  return results;
}
