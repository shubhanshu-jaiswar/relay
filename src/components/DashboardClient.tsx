"use client";

/**
 * Dashboard — SaaS home: greeting, stat cards, today's schedule,
 * overdue actions, recent meetings. Polling/search/filter preserved.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Plus,
  CalendarDays,
  CheckSquare,
  FileText,
  ArrowUpRight,
  Clock,
  Mic,
  AlertTriangle,
  Video,
  Sparkles,
  ChevronRight,
  CircleCheck,
} from "lucide-react";
import type { Meeting, MeetingStatus } from "@/lib/types";
import {
  formatMeetingDate,
  formatTimeRange,
  getInitials,
  resolveMeetingWindow,
  toLocalDateKey,
  istDateKey,
  istTodayKey,
} from "@/lib/format";
import { StatusBadge } from "./StatusBadge";
import { MeetButtons } from "./MeetButtons";
import { DailyFinalCheck, RatingBadge, useTrails } from "./TrailsPanel";
import { StandupToggle, useShowDailyStandups } from "./StandupToggle";
import { SyncButton } from "./SyncControl";
import {
  countHiddenSeries,
  isHiddenSeriesTitle,
  visibleMeetings,
} from "@/lib/hidden-series";

const STATUS_FILTERS: Array<{ value: "all" | MeetingStatus; label: string }> = [
  { value: "all", label: "All" },
  { value: "completed", label: "Completed" },
  { value: "pending_summary", label: "Pending Summary" },
  { value: "processing", label: "Processing" },
  { value: "scheduled", label: "Scheduled" },
  { value: "draft", label: "Draft" },
];

const AVATAR_TONES = [
  "bg-teal-600",
  "bg-blue-600",
  "bg-violet-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-emerald-600",
];
const toneFor = (name: string) =>
  AVATAR_TONES[
    [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length
  ];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
/** Server (UTC) and client (IST) disagree on greeting/date -> React
 *  hydration error #418. Render neutral text first, fill after mount. */
function useClientNow() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); }, []);
  return now;
}

export function DashboardClient({
  initialMeetings,
  contactCount: initialContactCount,
}: {
  initialMeetings: Meeting[];
  contactCount: number;
}) {
  const [polledState, setPolledState] = useState<{
    baseMeetings: Meeting[];
    meetings: Meeting[];
    contactCount: number;
  } | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | MeetingStatus>(
    "all"
  );
  const lastFetchedAtRef = useRef<number>(0);
  const { data: trails } = useTrails();
  const clientNow = useClientNow();
  const [showStandups, setShowStandups] = useShowDailyStandups();

  // Top-bar search lands here as /?q=…
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setQuery(q);
  }, []);

  const meetings =
    polledState && polledState.baseMeetings === initialMeetings
      ? polledState.meetings
      : initialMeetings;
  const contactCount =
    polledState && polledState.baseMeetings === initialMeetings
      ? polledState.contactCount
      : initialContactCount;
  // Daily Wrap Up / POD standups hidden by default (toggle brings them back)
  const hiddenCount = useMemo(() => countHiddenSeries(meetings), [meetings]);
  const shownMeetings = useMemo(
    () => visibleMeetings(meetings, showStandups),
    [meetings, showStandups]
  );
  const shownAlerts = useMemo(() => {
    if (!trails) return [];
    if (showStandups) return trails.alerts;
    const hiddenIds = new Set(
      meetings.filter((m) => !shownMeetings.includes(m)).map((m) => m.id)
    );
    return trails.alerts.filter(
      (a) =>
        !(a.meetingId && hiddenIds.has(a.meetingId)) &&
        !isHiddenSeriesTitle(a.meetingTitle) &&
        !isHiddenSeriesTitle(a.title)
    );
  }, [trails, meetings, shownMeetings, showStandups]);

  const refreshData = useCallback(async () => {
    try {
      const [meetingsRes, contactsRes] = await Promise.all([
        fetch("/api/meetings", { cache: "no-store" }),
        fetch("/api/contacts", { cache: "no-store" }),
      ]);
      let nextMeetings = initialMeetings;
      let nextContacts = initialContactCount;
      let updated = false;
      if (meetingsRes.ok) {
        const mData = (await meetingsRes.json()) as { meetings?: Meeting[] };
        if (Array.isArray(mData.meetings)) {
          nextMeetings = mData.meetings;
          updated = true;
        }
      }
      if (contactsRes.ok) {
        const cData = (await contactsRes.json()) as { contacts?: unknown[] };
        if (Array.isArray(cData.contacts)) {
          nextContacts = cData.contacts.length;
          updated = true;
        }
      }
      if (updated)
        setPolledState({
          baseMeetings: initialMeetings,
          meetings: nextMeetings,
          contactCount: nextContacts,
        });
      lastFetchedAtRef.current = Date.now();
    } catch {
      // ignore transient network errors
    }
  }, [initialMeetings, initialContactCount]);

  useEffect(() => {
    lastFetchedAtRef.current = Date.now();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void refreshData();
    }, 30_000);
    const onVis = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastFetchedAtRef.current >= 30_000
      )
        void refreshData();
    };
    const onRefresh = () => void refreshData();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("crm:refresh", onRefresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("crm:refresh", onRefresh);
    };
  }, [refreshData]);

  const todayKey = istTodayKey();

  const derived = useMemo(() => {
    // Upcoming soonest-first, then recent past. (Date-descending put the
    // farthest recurring instances, e.g. Feb 2027, at the top.)
    const nowMs = Date.now();
    const sorted = [...shownMeetings].sort((a, b) => {
      const ta = resolveMeetingWindow(a).start.getTime();
      const tb = resolveMeetingWindow(b).start.getTime();
      const aFuture = ta >= nowMs - 12 * 3_600_000;
      const bFuture = tb >= nowMs - 12 * 3_600_000;
      if (aFuture && bFuture) return ta - tb;
      if (aFuture) return -1;
      if (bFuture) return 1;
      return tb - ta;
    });
    const todays = shownMeetings
      .filter((m) => istDateKey(resolveMeetingWindow(m).start) === todayKey)
      .sort(
        (a, b) =>
          resolveMeetingWindow(a).start.getTime() -
          resolveMeetingWindow(b).start.getTime()
      );
    const overdue = shownMeetings
      .flatMap((m) =>
        m.actionItems
          .filter(
            (i) =>
              !i.completed &&
              /^\d{4}-\d{2}-\d{2}$/.test(i.dueDate) &&
              i.dueDate < todayKey
          )
          .map((i) => ({ m, i }))
      )
      .sort((a, b) => a.i.dueDate.localeCompare(b.i.dueDate));
    const openActions = shownMeetings.reduce(
      (acc, m) => acc + m.actionItems.filter((a) => !a.completed).length,
      0
    );
    const momsReady = shownMeetings.filter(
      (m) => m.status === "completed" && m.summary.trim().length > 0
    ).length;
    return { sorted, todays, overdue, openActions, momsReady };
  }, [shownMeetings, todayKey]);

  const filteredMeetings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return derived.sorted.filter((m) => {
      if (statusFilter !== "all" && m.status !== statusFilter) return false;
      if (!q) return true;
      return [
        m.title,
        m.status,
        m.summary,
        ...m.attendees.flatMap((a) => [a.name, a.email ?? "", a.role ?? ""]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [derived.sorted, query, statusFilter]);

  const stats = [
    {
      label: "Meetings today",
      value: derived.todays.length,
      hint:
        derived.todays.length === 0
          ? "Clear day ahead"
          : `Next: ${derived.todays[0].title}`,
      icon: CalendarDays,
      tone: "bg-[var(--blue-soft)] text-[var(--blue)]",
      href: "/calendar",
    },
    {
      label: "Open actions",
      value: derived.openActions,
      hint: "Across all meetings",
      icon: CheckSquare,
      tone: "bg-[var(--amber-soft)] text-[var(--amber)]",
      href: "/calendar",
    },
    {
      label: "Overdue",
      value: derived.overdue.length,
      hint: derived.overdue.length ? "Needs your eye" : "All caught up",
      icon: AlertTriangle,
      tone:
        derived.overdue.length > 0
          ? "bg-[var(--red-soft)] text-[var(--red)]"
          : "bg-[var(--green-soft)] text-[var(--green)]",
      href: "/calendar",
    },
    {
      label: "MOMs ready",
      value: derived.momsReady,
      hint: `${shownMeetings.length} meetings · ${contactCount} contacts`,
      icon: Sparkles,
      tone: "bg-[var(--accent-soft)] text-[var(--accent-strong)]",
      href: "/",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Greeting + primary CTA */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow">
            {clientNow ? new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" }).format(clientNow) : " "}
          </p>
          <h2 className="mt-1 text-[28px] font-bold leading-tight tracking-tight sm:text-[32px]">
            {clientNow ? greeting() : "Hello"}
          </h2>
          <p className="mt-1 text-[15px] text-[var(--text-2)]">
            {derived.todays.length > 0
              ? `You have ${derived.todays.length} meeting${derived.todays.length === 1 ? "" : "s"} today${derived.overdue.length ? ` and ${derived.overdue.length} overdue action${derived.overdue.length === 1 ? "" : "s"}` : ""}.`
              : "No meetings today. Record one and the MOM writes itself."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StandupToggle
            show={showStandups}
            onChange={setShowStandups}
            hiddenCount={hiddenCount}
          />
          <SyncButton variant="prominent" />
          <Link
            href="/meetings/new?mode=record&autostart=1"
            className="btn btn-record !min-h-[52px] !px-6 !text-[15px]"
          >
            <Mic className="h-5 w-5" /> Record meeting
          </Link>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {stats.map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className="card group p-5 transition-shadow hover:shadow-[var(--shadow-md)]"
          >
            <div className="flex items-start justify-between gap-2">
              <span
                className={`flex h-11 w-11 items-center justify-center rounded-2xl ${s.tone}`}
              >
                <s.icon className="h-5 w-5" />
              </span>
              <ArrowUpRight className="h-4 w-4 text-[var(--text-3)] transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--text-2)]" />
            </div>
            <p className="mt-4 text-[32px] font-bold leading-none tracking-tight">
              {s.value}
            </p>
            <p className="mt-1.5 text-sm font-semibold">{s.label}</p>
            <p className="mt-0.5 truncate text-[13px] text-[var(--text-3)]" title={s.hint}>
              {s.hint}
            </p>
          </Link>
        ))}
      </div>

      {trails && (
        <DailyFinalCheck
          alerts={shownAlerts}
          googleConnected={trails.googleConnected}
        />
      )}

      {/* Today + overdue */}
      <div className="grid gap-4 lg:grid-cols-5">
        <section className="card p-5 sm:p-6 lg:col-span-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[17px] font-bold tracking-tight">
              Today&apos;s schedule
            </h3>
            <Link
              href="/calendar"
              className="inline-flex items-center gap-0.5 text-sm font-semibold text-[var(--accent-strong)] hover:underline"
            >
              Calendar <ChevronRight className="h-4 w-4" />
            </Link>
          </div>
          {derived.todays.length === 0 ? (
            <div className="mt-5 flex flex-col items-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-2)] px-6 py-10 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--blue-soft)] text-[var(--blue)]">
                <CalendarDays className="h-7 w-7" />
              </span>
              <p className="mt-4 font-semibold">Nothing scheduled today</p>
              <p className="mt-1 max-w-xs text-sm text-[var(--text-2)]">
                Sync Google Calendar in Settings, or record an ad-hoc meeting.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Link href="/settings" className="btn btn-ghost">
                  Google sync
                </Link>
                <Link
                  href="/meetings/new?mode=record&autostart=1"
                  className="btn btn-record"
                >
                  <Mic className="h-4 w-4" /> Record
                </Link>
              </div>
            </div>
          ) : (
            <ol className="relative mt-5 space-y-1 before:absolute before:bottom-3 before:left-[52px] before:top-3 before:w-px before:bg-[var(--border)]">
              {derived.todays.map((m) => {
                const w = resolveMeetingWindow(m);
                return (
                  <li key={m.id} className="relative flex gap-4 py-2">
                    <span className="w-10 shrink-0 pt-2 text-right text-[13px] font-semibold tabular-nums text-[var(--text-2)]">
                      {new Intl.DateTimeFormat("en-US", {
                        hour: "numeric",
                        minute: "2-digit",
                        hour12: false,
                      }).format(w.start)}
                    </span>
                    <span className="relative z-10 mt-[14px] h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent)] ring-4 ring-white" />
                    <div className="min-w-0 flex-1 rounded-2xl bg-[var(--surface-2)] p-4 ring-1 ring-inset ring-[var(--border)]">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <Link
                          href={`/meetings/${m.id}`}
                          className="min-w-0 break-words font-semibold leading-snug hover:text-[var(--accent-strong)]"
                        >
                          {m.title}
                        </Link>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <RatingBadge rating={trails?.ratings[m.id]} />
                          <StatusBadge status={m.status} />
                        </span>
                      </div>
                      <p className="mt-1 text-[13px] text-[var(--text-3)]">
                        {formatTimeRange(w.start, w.end)}
                        {m.attendees.length > 0 &&
                          ` · ${m.attendees.map((a) => a.name).join(", ")}`}
                      </p>
                      {m.meetLink && (
                        <div className="mt-3">
                          <MeetButtons meeting={m} />
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section className="card p-5 sm:p-6 lg:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[17px] font-bold tracking-tight">
              Overdue actions
            </h3>
            {derived.overdue.length > 0 && (
              <span className="pill bg-[var(--red-soft)] text-[var(--red)]">
                {derived.overdue.length}
              </span>
            )}
          </div>
          {derived.overdue.length === 0 ? (
            <div className="mt-5 flex flex-col items-center px-4 py-8 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--green-soft)] text-[var(--green)]">
                <CircleCheck className="h-7 w-7" />
              </span>
              <p className="mt-4 font-semibold">All caught up</p>
              <p className="mt-1 text-sm text-[var(--text-2)]">
                No overdue follow-ups. Nice.
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-2">
              {derived.overdue.slice(0, 6).map(({ m, i }) => (
                <li key={`${m.id}-${i.id}`}>
                  <Link
                    href={`/meetings/${m.id}`}
                    className="block rounded-2xl bg-[var(--red-soft)]/60 p-4 ring-1 ring-inset ring-red-100 transition hover:bg-[var(--red-soft)]"
                  >
                    <p className="break-words text-sm font-medium leading-snug">
                      {i.task}
                    </p>
                    <p className="mt-1 break-words text-[13px] text-[var(--red)]">
                      {i.owner} · due {i.dueDate}
                    </p>
                    <p className="mt-0.5 truncate text-[13px] text-[var(--text-3)]">
                      {m.title}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Recent meetings */}
      <section className="card overflow-hidden">
        <div className="flex flex-col gap-4 p-5 pb-4 sm:p-6 sm:pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-[17px] font-bold tracking-tight">
              Recent meetings
            </h3>
            <p className="mt-0.5 text-[13px] text-[var(--text-3)]">
              Transcripts, MOMs and follow-ups in one place
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search meetings…"
                aria-label="Search meetings"
                className="h-11 w-full rounded-full border border-transparent bg-[#f2f4f7] pl-11 pr-4 text-sm outline-none transition placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:bg-white focus:ring-4 focus:ring-[rgba(14,147,132,0.12)] sm:w-64"
              />
            </div>
            <div
              className="flex max-w-full flex-nowrap gap-1 overflow-x-auto rounded-full bg-slate-100 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              role="tablist"
              aria-label="Status filter"
            >
              {STATUS_FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === f.value}
                  onClick={() => setStatusFilter(f.value)}
                  className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition ${
                    statusFilter === f.value
                      ? "bg-white font-semibold shadow-[var(--shadow-xs)]"
                      : "text-[var(--text-2)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredMeetings.length === 0 ? (
          <div className="flex flex-col items-center px-6 pb-14 pt-6 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--violet-soft)] text-[var(--violet)]">
              <FileText className="h-8 w-8" />
            </span>
            <h4 className="mt-4 text-[17px] font-bold">
              {shownMeetings.length === 0
                ? "Your first MOM is one tap away"
                : "No meetings match"}
            </h4>
            <p className="mt-1 max-w-sm text-sm leading-relaxed text-[var(--text-2)]">
              {shownMeetings.length === 0
                ? "Record in the browser or upload audio — transcript, decisions, actions and follow-up draft appear automatically."
                : "Try a different search or clear the status filter."}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {(query || statusFilter !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                  }}
                  className="btn btn-ghost"
                >
                  Clear filters
                </button>
              )}
              <Link
                href="/meetings/new?mode=record&autostart=1"
                className="btn btn-record"
              >
                <Mic className="h-4 w-4" /> Record meeting
              </Link>
              <Link href="/meetings/new" className="btn btn-ghost">
                <Plus className="h-4 w-4" /> Upload audio
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="divide-y divide-[var(--border)] md:hidden">
              {filteredMeetings.map((m) => (
                <Link
                  key={m.id}
                  href={`/meetings/${m.id}`}
                  className="block p-5 transition-colors active:bg-[var(--surface-2)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h4 className="min-w-0 flex-1 break-words font-semibold leading-snug">
                      {m.title}
                    </h4>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <RatingBadge rating={trails?.ratings[m.id]} />
                      <StatusBadge status={m.status} />
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13px] text-[var(--text-3)]">
                    {formatMeetingDate(m.date)}
                    {typeof m.durationMinutes === "number" &&
                      ` · ${m.durationMinutes} min`}
                  </p>
                  {m.summary && (
                    <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[var(--text-2)]">
                      {m.summary}
                    </p>
                  )}
                </Link>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-full">
                <thead>
                  <tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left">
                    {["Meeting", "People", "Actions", "Rating", "Status", ""].map(
                      (h, idx) => (
                        <th
                          key={idx}
                          scope="col"
                          className="eyebrow px-6 py-3 font-bold"
                        >
                          {h}
                        </th>
                      )
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredMeetings.map((m) => {
                    const done = m.actionItems.filter(
                      (a) => a.completed
                    ).length;
                    const total = m.actionItems.length;
                    return (
                      <tr
                        key={m.id}
                        className="group transition-colors hover:bg-[var(--surface-2)]"
                      >
                        <td className="max-w-[420px] px-6 py-4 align-top">
                          <Link href={`/meetings/${m.id}`} className="block">
                            <span className="flex items-center gap-2 font-semibold leading-snug group-hover:text-[var(--accent-strong)]">
                              <span className="break-words">{m.title}</span>
                              {m.meetLink && (
                                <Video className="h-4 w-4 shrink-0 text-[var(--blue)]" />
                              )}
                            </span>
                            <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-[var(--text-3)]">
                              {formatMeetingDate(m.date)}
                              {typeof m.durationMinutes === "number" && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="h-3.5 w-3.5" />
                                  {m.durationMinutes} min
                                </span>
                              )}
                            </span>
                            {m.summary ? (
                              <span className="mt-1.5 line-clamp-2 block text-sm leading-relaxed text-[var(--text-2)]">
                                {m.summary}
                              </span>
                            ) : m.status === "pending_summary" ||
                              m.status === "processing" ? (
                              <span className="mt-1.5 block text-sm font-medium text-[var(--violet)]">
                                MOM is being prepared…
                              </span>
                            ) : null}
                          </Link>
                        </td>
                        <td className="px-6 py-4 align-top">
                          {m.attendees.length === 0 ? (
                            <span className="text-sm text-[var(--text-3)]">
                              —
                            </span>
                          ) : (
                            <span className="flex items-center">
                              {m.attendees.slice(0, 4).map((a, idx) => (
                                <span
                                  key={`${a.name}-${idx}`}
                                  title={a.name}
                                  className={`flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold text-white ring-2 ring-white ${toneFor(a.name)} ${idx > 0 ? "-ml-2" : ""}`}
                                >
                                  {getInitials(a.name)}
                                </span>
                              ))}
                              {m.attendees.length > 4 && (
                                <span className="-ml-2 flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-[11px] font-bold text-[var(--text-2)] ring-2 ring-white">
                                  +{m.attendees.length - 4}
                                </span>
                              )}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 align-top">
                          {total > 0 ? (
                            <span className="inline-flex items-center gap-2 text-sm font-medium">
                              <span className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-200">
                                <span
                                  className="block h-full rounded-full bg-[var(--accent)]"
                                  style={{
                                    width: `${Math.round((done / total) * 100)}%`,
                                  }}
                                />
                              </span>
                              {done}/{total}
                            </span>
                          ) : (
                            <span className="text-sm text-[var(--text-3)]">
                              None
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 align-top">
                          <RatingBadge rating={trails?.ratings[m.id]} />
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 align-top">
                          <StatusBadge status={m.status} />
                        </td>
                        <td className="px-4 py-4 align-top">
                          <Link
                            href={`/meetings/${m.id}`}
                            aria-label={`Open ${m.title}`}
                            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-3)] transition hover:bg-[#f2f4f7] hover:text-[var(--foreground)]"
                          >
                            <ChevronRight className="h-5 w-5" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
