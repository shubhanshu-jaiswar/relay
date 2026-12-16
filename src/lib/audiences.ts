import { resolveMeetingWindow } from "./format";
import { isHiddenSeriesMeeting } from "./hidden-series";
import { computeMeetingRating } from "./trails";
import type { Meeting, MeetingStatus } from "./types";

/**
 * Audiences — curated people and teams you actually meet. Edit PRIMARY_PEOPLE / AUDIENCE_GROUPS below with your own people.
 *
 * Presentation/grouping layer over synced meetings. Nothing here deletes
 * data: removed people are only hidden from contacts/audiences, and
 * meeting history is untouched.
 */

/** People who have left — never shown in contacts/audiences. */
export const REMOVED_PEOPLE: string[] = []; // e.g. people who have left

export function isRemovedPerson(nameOrEmail: string | undefined): boolean {
  if (!nameOrEmail) return false;
  const haystack = nameOrEmail.toLowerCase();
  return REMOVED_PEOPLE.some((removed) => haystack.includes(removed));
}

export interface AudienceMeetingRef {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: MeetingStatus;
  meetLink?: string;
  rating: number | null;
  attendeeNames: string[];
}

export interface AudienceSummary {
  slug: string;
  kind: "person" | "group";
  name: string;
  role: string;
  email?: string;
  members: string[];
  meetingsThisWeek: number;
  openActions: number;
  lastMetAt: string | null;
  previousWeek: AudienceMeetingRef[];
  currentWeek: AudienceMeetingRef[];
  nextWeek: AudienceMeetingRef[];
}

interface PersonDef {
  slug: string;
  name: string;
  role: string;
  /** Extra name/email fragments that identify this person. */
  aliases: string[];
}

/** Primary audiences — replace with your own key people, in your preferred order. */
export const PRIMARY_PEOPLE: PersonDef[] = [
  { slug: "your-manager", name: "Your Manager", role: "Manager", aliases: ["manager"] },
  { slug: "your-teammate", name: "Your Teammate", role: "Team", aliases: ["teammate"] },
];

interface GroupDef {
  slug: string;
  name: string;
  role: string;
  /** Member first/full names; a meeting matches if any member attends. */
  members: string[];
  /** Title/agenda keywords that also pull a meeting into the group. */
  keywords: string[];
  /** Always show, even with no meetings in the three-week window. */
  alwaysShow?: boolean;
}

export const AUDIENCE_GROUPS: GroupDef[] = [
  {
    slug: "your-team",
    name: "Your Team",
    role: "Weekly team meeting",
    members: [],
    keywords: ["team sync", "weekly"],
    alwaysShow: true,
  },
];

/* ── Name matching (tolerant: full name, first-name token, email) ───── */

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9@. ]+/g, " ").replace(/\s+/g, " ").trim();
}

function tokens(value: string): string[] {
  return normalize(value).split(/[\s@.]+/).filter(Boolean);
}

/**
 * Does a free-text identity (attendee name, email, organizer, action
 * owner) refer to the given alias? Single-word aliases match a whole
 * token (so a first name never matches a longer name containing it); multi-word aliases
 * match as a phrase.
 */
export function identityMatches(identity: string | undefined, alias: string): boolean {
  if (!identity) return false;
  const normalized = normalize(identity);
  const normalizedAlias = normalize(alias);
  if (!normalized || !normalizedAlias) return false;
  if (normalizedAlias.includes(" ")) return normalized.includes(normalizedAlias);
  return tokens(identity).includes(normalizedAlias);
}

function personInMeeting(meeting: Meeting, aliases: string[]): boolean {
  const identities = [
    meeting.organizer,
    meeting.momOwner,
    ...meeting.attendees.flatMap((a) => [a.name, a.email]),
  ];
  return aliases.some((alias) => identities.some((id) => identityMatches(id, alias)));
}

function groupMatchesMeeting(meeting: Meeting, group: GroupDef): boolean {
  const text = normalize(`${meeting.title} ${meeting.agenda ?? ""}`);
  if (group.keywords.some((k) => text.includes(normalize(k)))) return true;
  // Member attendance alone is too broad for big groups (every one-to-one
  // meeting would land in Marketing), so members only count when at
  // least two distinct members are in the room.
  const present = group.members.filter((member) =>
    personInMeeting(meeting, [member])
  );
  return present.length >= 2;
}

/* ── IST Mon–Sun week buckets ───────────────────────────────────────── */

const IST = "Asia/Kolkata";

/** IST calendar date (y/m/d) for an instant, as a UTC-midnight Date. */
function istDate(instant: Date): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return new Date(Date.UTC(get("year"), get("month") - 1, get("day")));
}

function mondayOf(date: Date): Date {
  const day = date.getUTCDay(); // 0 Sun … 6 Sat, on the IST calendar date
  const offset = day === 0 ? -6 : 1 - day;
  return new Date(date.getTime() + offset * 86_400_000);
}

export interface WeekRanges {
  previous: { start: Date; end: Date };
  current: { start: Date; end: Date };
  next: { start: Date; end: Date };
}

export function weekRanges(now = new Date()): WeekRanges {
  const monday = mondayOf(istDate(now));
  const week = (shift: number) => ({
    start: new Date(monday.getTime() + shift * 7 * 86_400_000),
    end: new Date(monday.getTime() + (shift * 7 + 7) * 86_400_000),
  });
  return { previous: week(-1), current: week(0), next: week(1) };
}

function bucketFor(
  meeting: Meeting,
  ranges: WeekRanges
): "previousWeek" | "currentWeek" | "nextWeek" | null {
  const day = istDate(resolveMeetingWindow(meeting).start).getTime();
  if (day >= ranges.previous.start.getTime() && day < ranges.previous.end.getTime())
    return "previousWeek";
  if (day >= ranges.current.start.getTime() && day < ranges.current.end.getTime())
    return "currentWeek";
  if (day >= ranges.next.start.getTime() && day < ranges.next.end.getTime())
    return "nextWeek";
  return null;
}

/* ── Build ──────────────────────────────────────────────────────────── */

function toRef(meeting: Meeting, now: Date): AudienceMeetingRef {
  const win = resolveMeetingWindow(meeting);
  return {
    id: meeting.id,
    title: meeting.title,
    startsAt: win.startsAt,
    endsAt: win.endsAt,
    status: meeting.status,
    meetLink: meeting.meetLink,
    rating: computeMeetingRating(meeting, [], now)?.score ?? null,
    attendeeNames: meeting.attendees
      .map((a) => a.name)
      .filter((name) => name && !isRemovedPerson(name)),
  };
}

function summarize(
  base: Pick<AudienceSummary, "slug" | "kind" | "name" | "role" | "members"> & {
    email?: string;
  },
  matched: Meeting[],
  actionAliases: string[],
  ranges: WeekRanges,
  now: Date
): AudienceSummary {
  const buckets: Record<"previousWeek" | "currentWeek" | "nextWeek", AudienceMeetingRef[]> = {
    previousWeek: [],
    currentWeek: [],
    nextWeek: [],
  };
  let lastMetAt: string | null = null;
  for (const meeting of matched) {
    const bucket = bucketFor(meeting, ranges);
    if (bucket) buckets[bucket].push(toRef(meeting, now));
    const start = resolveMeetingWindow(meeting).start;
    if (start.getTime() <= now.getTime()) {
      if (!lastMetAt || start.getTime() > new Date(lastMetAt).getTime()) {
        lastMetAt = start.toISOString();
      }
    }
  }
  for (const key of Object.keys(buckets) as Array<keyof typeof buckets>) {
    buckets[key].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }
  const openActions = matched.reduce(
    (count, meeting) =>
      count +
      meeting.actionItems.filter(
        (item) =>
          !item.completed &&
          actionAliases.some((alias) => identityMatches(item.owner, alias))
      ).length,
    0
  );
  return {
    ...base,
    meetingsThisWeek: buckets.currentWeek.length,
    openActions,
    lastMetAt,
    ...buckets,
  };
}

export function buildAudiences(
  meetings: Meeting[],
  now = new Date()
): { people: AudienceSummary[]; groups: AudienceSummary[] } {
  const ranges = weekRanges(now);
  // Daily standup series stay hidden here too, by default.
  const visible = meetings.filter((m) => !isHiddenSeriesMeeting(m));

  const people = PRIMARY_PEOPLE.map((person) => {
    const matched = visible.filter((m) => personInMeeting(m, person.aliases));
    const email = matched
      .flatMap((m) => m.attendees)
      .find(
        (a) => a.email && person.aliases.some((alias) => identityMatches(a.name, alias))
      )?.email;
    return summarize(
      {
        slug: person.slug,
        kind: "person",
        name: person.name,
        role: person.role,
        members: [],
        email,
      },
      matched,
      person.aliases,
      ranges,
      now
    );
  });

  const groups = AUDIENCE_GROUPS.map((group) => {
    const matched = visible.filter((m) => groupMatchesMeeting(m, group));
    return {
      summary: summarize(
        {
          slug: group.slug,
          kind: "group" as const,
          name: group.name,
          role: group.role,
          members: group.members.map(
            (member) =>
              PRIMARY_PEOPLE.find((p) => p.aliases.includes(member))?.name ??
              member.replace(/\b\w/g, (c) => c.toUpperCase())
          ),
        },
        matched,
        group.members,
        ranges,
        now
      ),
      alwaysShow: Boolean(group.alwaysShow),
      matchedCount: matched.length,
    };
  })
    .filter((g) => g.alwaysShow || g.matchedCount > 0)
    .map((g) => g.summary);

  return { people, groups };
}
