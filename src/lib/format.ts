import type { Meeting, MeetingStatus } from "./types";

export const DEFAULT_MEETING_DURATION_MINUTES = 30;

export function resolveMeetingWindow(meeting: {
  date: string;
  startsAt?: string;
  endsAt?: string;
  durationMinutes?: number;
}): {
  start: Date;
  end: Date;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
} {
  const rawStart = meeting.startsAt || meeting.date;
  let start = new Date(rawStart);
  if (Number.isNaN(start.getTime())) {
    start = new Date(meeting.date);
  }
  if (Number.isNaN(start.getTime())) {
    start = new Date();
  }

  let end = meeting.endsAt ? new Date(meeting.endsAt) : null;
  let durationMinutes =
    typeof meeting.durationMinutes === "number" && meeting.durationMinutes > 0
      ? Math.round(meeting.durationMinutes)
      : 0;

  if (end && !Number.isNaN(end.getTime()) && end.getTime() > start.getTime()) {
    if (durationMinutes <= 0) {
      durationMinutes = Math.max(
        1,
        Math.round((end.getTime() - start.getTime()) / 60_000)
      );
    }
  } else {
    if (durationMinutes <= 0) {
      durationMinutes = DEFAULT_MEETING_DURATION_MINUTES;
    }
    end = new Date(start.getTime() + durationMinutes * 60_000);
  }

  return {
    start,
    end,
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    durationMinutes,
  };
}

export function normalizeMeetingRecord(meeting: Meeting): Meeting {
  const window = resolveMeetingWindow(meeting);
  return {
    ...meeting,
    date: meeting.date || window.startsAt,
    startsAt: meeting.startsAt || window.startsAt,
    endsAt: meeting.endsAt || window.endsAt,
    durationMinutes: meeting.durationMinutes ?? window.durationMinutes,
    threadLinks: meeting.threadLinks ?? [],
    emailTimeline: meeting.emailTimeline ?? [],
    openQuestions: meeting.openQuestions ?? [],
  };
}

export function formatMeetingDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatTimeOnly(dateInput: Date | string): string {
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatTimeRange(
  startInput: Date | string,
  endInput: Date | string
): string {
  return `${formatTimeOnly(startInput)} – ${formatTimeOnly(endInput)}`;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function toLocalDateKey(dateInput: Date | string): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function toLocalTimeInput(dateInput: Date | string): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return "09:00";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getStatusLabel(status: MeetingStatus): string {
  switch (status) {
    case "completed":
      return "Completed";
    case "pending_summary":
      return "Pending Summary";
    case "processing":
      return "Processing";
    case "scheduled":
      return "Scheduled";
    case "draft":
      return "Draft";
  }
}

/** IST calendar date (YYYY-MM-DD) for an instant. Server runs UTC,
 *  user is IST: using local getters made "today" differ between SSR
 *  and client around midnight -> hydration errors + wrong day bucket. */
export function istDateKey(dateInput: Date | string): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
export const istTodayKey = () => istDateKey(new Date());
