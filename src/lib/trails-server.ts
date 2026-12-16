import { getGoogleConnectionStatus, getSetting } from "./settings";
import { meetingStore } from "./storage";
import {
  buildTrail,
  GMAIL_THREAD_CACHE_KEY,
  collectThreads,
  computeAlerts,
  computeMeetingRating,
  type EmailThreadSummary,
  type MeetingRating,
  type RelayAlert,
  type TrailNode,
} from "./trails";
import type { GmailThreadCache, Meeting } from "./types";
import { isHiddenSeriesMeeting } from "./hidden-series";


export interface TrailsSnapshot {
  meetings: Meeting[];
  threads: EmailThreadSummary[];
  alerts: RelayAlert[];
  ratings: Record<string, MeetingRating | null>;
  googleConnected: boolean;
  googleEmail?: string;
  cacheFetchedAt?: string;
}

export async function loadTrailsSnapshot(
  now = new Date()
): Promise<TrailsSnapshot> {
  const [meetings, cache, google] = await Promise.all([
    meetingStore.listMeetings(),
    getSetting<GmailThreadCache>(GMAIL_THREAD_CACHE_KEY).catch(() => null),
    getGoogleConnectionStatus().catch(() => null),
  ]);
  const threads = collectThreads(meetings, cache?.messages ?? [], now);
  // Daily Wrap Up / POD standups are hidden by default: no alerts or
  // ratings for them (data and sync untouched).
  const shownMeetings = meetings.filter((m) => !isHiddenSeriesMeeting(m));
  const shownIds = new Set(shownMeetings.map((m) => m.id));
  const shownThreads = threads.map((t) => ({
    ...t,
    linkedMeetingIds: t.linkedMeetingIds.filter((id) => shownIds.has(id)),
  }));
  const ratings: Record<string, MeetingRating | null> = {};
  for (const meeting of meetings) {
    ratings[meeting.id] = isHiddenSeriesMeeting(meeting)
      ? null
      : computeMeetingRating(meeting, threads, now);
  }
  return {
    meetings,
    threads,
    alerts: computeAlerts(shownMeetings, shownThreads, now),
    ratings,
    googleConnected: google?.connected ?? false,
    googleEmail: google?.email,
    cacheFetchedAt: cache?.fetchedAt,
  };
}

export async function loadMeetingTrail(meetingId: string): Promise<{
  meeting: Meeting;
  trail: TrailNode[];
  rating: MeetingRating | null;
  threads: EmailThreadSummary[];
} | null> {
  const snapshot = await loadTrailsSnapshot();
  const meeting = snapshot.meetings.find((m) => m.id === meetingId);
  if (!meeting) return null;
  return {
    meeting,
    trail: buildTrail(meeting, snapshot.threads),
    rating: snapshot.ratings[meeting.id] ?? null,
    threads: snapshot.threads.filter((t) =>
      t.linkedMeetingIds.includes(meeting.id)
    ),
  };
}
