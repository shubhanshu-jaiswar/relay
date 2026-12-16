"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Search,
  Users,
  X,
} from "lucide-react";
import type { AudienceMeetingRef, AudienceSummary } from "@/lib/audiences";
import { formatShortDate, getInitials } from "@/lib/format";
import { MeetButtons } from "./MeetButtons";
import { StatusBadge } from "./StatusBadge";

const IST = "Asia/Kolkata";

function formatMeetingWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  return `${day} · ${time}`;
}

function ratingTone(score: number): string {
  if (score >= 80) return "bg-[var(--green-soft)] text-[var(--green)]";
  if (score >= 55) return "bg-[var(--amber-soft)] text-[var(--amber)]";
  return "bg-[var(--red-soft)] text-[var(--red)]";
}

function AudienceCard({
  audience,
  onOpen,
}: {
  audience: AudienceSummary;
  onOpen: (audience: AudienceSummary) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(audience)}
      className="group flex min-h-[44px] w-full min-w-0 flex-col rounded-2xl border border-[var(--border)] bg-white p-4 text-left shadow-[var(--shadow-xs)] transition-all hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-[var(--shadow-sm)] focus:outline-none focus:ring-2 focus:ring-[rgba(14,147,132,0.35)] sm:p-5"
    >
      <div className="flex w-full items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${
              audience.kind === "group"
                ? "bg-[var(--accent)]"
                : "bg-[var(--foreground)]"
            }`}
          >
            {audience.kind === "group" ? (
              <Users className="h-5 w-5" />
            ) : (
              getInitials(audience.name)
            )}
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-[var(--foreground)] group-hover:text-[var(--accent-strong)]">
              {audience.name}
            </h3>
            <p className="truncate text-xs text-[var(--text-3)]">{audience.role}</p>
          </div>
        </div>
        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-[var(--text-3)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent-strong)]" />
      </div>

      <div className="mt-4 flex w-full flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-3)]">
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5" />
          {audience.meetingsThisWeek}{" "}
          {audience.meetingsThisWeek === 1 ? "meeting" : "meetings"} this week
        </span>
        <span
          className={`inline-flex items-center gap-1.5 ${
            audience.openActions > 0 ? "font-medium text-[var(--amber)]" : ""
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          {audience.openActions} open{" "}
          {audience.openActions === 1 ? "action" : "actions"}
        </span>
        <span>
          {audience.lastMetAt
            ? `Last met ${formatShortDate(audience.lastMetAt)}`
            : "No past meetings"}
        </span>
      </div>
    </button>
  );
}

function MeetingRow({ meeting }: { meeting: AudienceMeetingRef }) {
  return (
    <li className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/meetings/${meeting.id}`}
          className="group min-w-0 flex-1"
        >
          <p className="truncate text-sm font-medium text-[var(--foreground)] group-hover:text-[var(--accent-strong)]">
            {meeting.title}
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            {formatMeetingWhen(meeting.startsAt)}
            {meeting.attendeeNames.length > 0 &&
              ` · ${meeting.attendeeNames.slice(0, 3).join(", ")}${
                meeting.attendeeNames.length > 3
                  ? ` +${meeting.attendeeNames.length - 3}`
                  : ""
              }`}
          </p>
        </Link>
        <div className="flex shrink-0 items-center gap-1.5">
          {meeting.rating !== null && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ratingTone(meeting.rating)}`}
              title="Meeting rating out of 100"
            >
              {meeting.rating}
            </span>
          )}
          <StatusBadge status={meeting.status} />
          <Link
            href={`/meetings/${meeting.id}`}
            aria-label={`Open ${meeting.title}`}
            className="text-[var(--text-3)] hover:text-[var(--accent-strong)]"
          >
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
      {meeting.meetLink && (
        <div className="mt-2">
          <MeetButtons
            meeting={{ id: meeting.id, meetLink: meeting.meetLink }}
            compact
          />
        </div>
      )}
    </li>
  );
}

function WeekSection({
  title,
  meetings,
  emptyText,
}: {
  title: string;
  meetings: AudienceMeetingRef[];
  emptyText: string;
}) {
  return (
    <section>
      <h3 className="flex items-baseline gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">
        {title}
        <span className="rounded-full bg-[#f2f4f7] px-2 py-0.5 text-[11px] font-medium normal-case tracking-normal text-[var(--text-2)]">
          {meetings.length}
        </span>
      </h3>
      {meetings.length === 0 ? (
        <p className="mt-2 rounded-xl border border-dashed border-[var(--border)] px-3 py-3 text-xs text-[var(--text-3)]">
          {emptyText}
        </p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {meetings.map((meeting) => (
            <MeetingRow key={meeting.id} meeting={meeting} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AudienceDrawer({
  audience,
  onClose,
}: {
  audience: AudienceSummary;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={audience.name}>
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/30 backdrop-blur-[2px]"
      />
      <div className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-[var(--shadow-lg)]">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] p-5">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white ${
                audience.kind === "group"
                  ? "bg-[var(--accent)]"
                  : "bg-[var(--foreground)]"
              }`}
            >
              {audience.kind === "group" ? (
                <Users className="h-5 w-5" />
              ) : (
                getInitials(audience.name)
              )}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-[var(--foreground)]">
                {audience.name}
              </h2>
              <p className="truncate text-xs text-[var(--text-3)]">
                {audience.role}
                {audience.email ? ` · ${audience.email}` : ""}
              </p>
              {audience.members.length > 0 && (
                <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                  {audience.members.join(" · ")}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[#f2f4f7] hover:text-[var(--foreground)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 border-b border-[var(--border)] px-5 py-3 text-xs text-[var(--text-3)]">
          <span>
            <strong className="font-semibold text-[var(--foreground)]">
              {audience.meetingsThisWeek}
            </strong>{" "}
            this week
          </span>
          <span>
            <strong className="font-semibold text-[var(--foreground)]">
              {audience.openActions}
            </strong>{" "}
            open {audience.openActions === 1 ? "action" : "actions"}
          </span>
          <span>
            {audience.lastMetAt
              ? `Last met ${formatShortDate(audience.lastMetAt)}`
              : "No past meetings"}
          </span>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          <WeekSection
            title="Previous week"
            meetings={audience.previousWeek}
            emptyText="No meetings last week."
          />
          <WeekSection
            title="Current week"
            meetings={audience.currentWeek}
            emptyText="No meetings this week."
          />
          <WeekSection
            title="Next week"
            meetings={audience.nextWeek}
            emptyText="Nothing lined up next week yet."
          />
        </div>
      </div>
    </div>
  );
}

export function ContactsClient({
  people,
  groups,
  initialSlug,
}: {
  people: AudienceSummary[];
  groups: AudienceSummary[];
  initialSlug?: string;
}) {
  const [query, setQuery] = useState("");
  const all = useMemo(() => [...people, ...groups], [people, groups]);
  const [selected, setSelected] = useState<AudienceSummary | null>(
    () => all.find((a) => a.slug === initialSlug) ?? null
  );

  const filter = (list: AudienceSummary[]) => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((a) =>
      [a.name, a.role, a.email ?? "", ...a.members].join(" ").toLowerCase().includes(q)
    );
  };
  const visiblePeople = filter(people);
  const visibleGroups = filter(groups);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people or teams..."
            className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] py-2 pl-9 pr-3 text-base text-[var(--foreground)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[rgba(14,147,132,0.18)] sm:text-sm"
          />
        </div>
        <div className="text-xs font-medium text-[var(--text-3)]">
          Tap anyone to see previous, current and next week meetings
        </div>
      </div>

      <section>
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">
          Primary people
        </h2>
        {visiblePeople.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--text-3)]">No one matches that search.</p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visiblePeople.map((audience) => (
              <AudienceCard key={audience.slug} audience={audience} onOpen={setSelected} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">
          Teams &amp; audiences
        </h2>
        {visibleGroups.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--text-3)]">No team matches that search.</p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleGroups.map((audience) => (
              <AudienceCard key={audience.slug} audience={audience} onOpen={setSelected} />
            ))}
          </div>
        )}
      </section>

      {selected && (
        <AudienceDrawer audience={selected} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
