/**
 * Daily standup series hidden from the main views by default
 * (user request, 16 Dec 2026: "Keep Daily Wrap and POD stand ups
 * hidden for now"). Data and Google sync are untouched — this only
 * filters presentation, alerts and ratings. The "Show daily
 * standups" toggle brings them back in one click.
 */
import type { Meeting } from "./types";

/** Normalised title fragments that mark a hidden daily series. */
const HIDDEN_TITLE_FRAGMENTS = [
  "daily wrap up",
  "daily wrapup",
  "pod daily stand up",
  "pod daily standup",
  "pod stand up",
  "pod standup",
] as const;

function normaliseTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True for "Daily Wrap Up", "Daily Stand Up" and variants. */
export function isHiddenSeriesTitle(title: string | undefined | null): boolean {
  if (!title) return false;
  const normalised = ` ${normaliseTitle(title)} `;
  return HIDDEN_TITLE_FRAGMENTS.some((fragment) =>
    normalised.includes(` ${fragment} `)
  );
}

export function isHiddenSeriesMeeting(
  meeting: Pick<Meeting, "title">
): boolean {
  return isHiddenSeriesTitle(meeting.title);
}

/** Meetings visible in lists/calendar/alerts given the toggle state. */
export function visibleMeetings<T extends Pick<Meeting, "title">>(
  meetings: T[],
  showDailyStandups: boolean
): T[] {
  return showDailyStandups
    ? meetings
    : meetings.filter((m) => !isHiddenSeriesMeeting(m));
}

export function countHiddenSeries<T extends Pick<Meeting, "title">>(
  meetings: T[]
): number {
  return meetings.filter(isHiddenSeriesMeeting).length;
}
