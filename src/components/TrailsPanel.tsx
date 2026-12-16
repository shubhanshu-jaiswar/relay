"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlarmClockCheck,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  FileText,
  Link2,
  Mail,
  MailCheck,
  MailWarning,
  MessageSquareReply,
  Mic,
  Star,
  Unlink,
  Users,
} from "lucide-react";
import type {
  EmailThreadSummary,
  MeetingRating,
  RelayAlert,
  TrailNode,
} from "@/lib/trails";
import { formatMeetingDate } from "@/lib/format";

export interface TrailsData {
  threads: EmailThreadSummary[];
  alerts: RelayAlert[];
  ratings: Record<string, MeetingRating | null>;
  googleConnected: boolean;
  googleEmail?: string;
  cacheFetchedAt?: string;
}

export function useTrails(): { data: TrailsData | null; reload: () => void } {
  const [data, setData] = useState<TrailsData | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/trails", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json) setData(json as TrailsData);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tick]);
  return { data, reload: () => setTick((t) => t + 1) };
}

function ratingTone(score: number): string {
  if (score >= 85) return "bg-[var(--green-soft)] text-[var(--green)]";
  if (score >= 65) return "bg-[var(--accent-soft)] text-[var(--accent-strong)]";
  if (score >= 45) return "bg-[var(--amber-soft)] text-[var(--amber)]";
  return "bg-[var(--red-soft)] text-[var(--red)]";
}

export function RatingBadge({
  rating,
  showGrade = false,
}: {
  rating: MeetingRating | null | undefined;
  showGrade?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!rating) return null;
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        aria-label={`Meeting rating ${rating.score} of 100, ${rating.grade}. Show breakdown`}
        className={`pill cursor-pointer ${ratingTone(rating.score)}`}
      >
        <Star className="h-3.5 w-3.5" />
        {rating.score}/100{showGrade ? ` · ${rating.grade}` : ""}
      </button>
      {open && (
        <span
          className="absolute right-0 top-full z-30 mt-2 block w-72 rounded-2xl border border-[var(--border)] bg-white p-4 text-left shadow-[var(--shadow-md)]"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="block text-sm font-bold">
            Meeting rating · {rating.score}/100 {rating.grade}
          </span>
          <span className="mt-2 block space-y-2">
            {rating.criteria.map((c) => (
              <span key={c.key} className="block">
                <span className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-medium">{c.label}</span>
                  <span className="tabular-nums text-[var(--text-2)]">
                    {c.points}/{c.max}
                  </span>
                </span>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <span
                    className="block h-full rounded-full bg-[var(--accent)]"
                    style={{ width: `${c.max ? (c.points / c.max) * 100 : 0}%` }}
                  />
                </span>
                <span className="mt-0.5 block text-xs text-[var(--text-3)]">
                  {c.detail}
                </span>
              </span>
            ))}
          </span>
        </span>
      )}
    </span>
  );
}

const ALERT_ICON = {
  "mom-not-sent": MailWarning,
  "action-overdue": AlarmClockCheck,
  "thread-quiet": MessageSquareReply,
  "thread-missed": CalendarClock,
} as const;

export function DailyFinalCheck({
  alerts,
  googleConnected,
}: {
  alerts: RelayAlert[];
  googleConnected: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? alerts : alerts.slice(0, 5);
  return (
    <section className="card p-5 sm:p-6" aria-label="Daily final check">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-[17px] font-bold tracking-tight">
            <CircleAlert className="h-5 w-5 text-[var(--amber)]" />
            Daily Final Check
          </h3>
          <p className="mt-0.5 text-[13px] text-[var(--text-3)]">
            MOMs not sent, overdue actions, quiet and missed email threads
          </p>
        </div>
        {alerts.length > 0 ? (
          <span className="pill bg-[var(--red-soft)] text-[var(--red)]">
            {alerts.length} need{alerts.length === 1 ? "s" : ""} attention
          </span>
        ) : (
          <span className="pill bg-[var(--green-soft)] text-[var(--green)]">
            <CheckCircle2 className="h-3.5 w-3.5" /> All clear
          </span>
        )}
      </div>

      {!googleConnected && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--blue-soft)] p-4">
          <p className="text-sm text-[var(--text-2)]">
            Connect Google in Settings to link email threads, spot missed
            report days and track replies.
          </p>
          <Link href="/settings" className="btn btn-ghost shrink-0">
            Connect Google
          </Link>
        </div>
      )}

      {alerts.length === 0 ? (
        <p className="mt-4 text-sm text-[var(--text-2)]">
          Nothing pending. Every MOM sent, no overdue actions, no missed
          threads.
        </p>
      ) : (
        <>
          <ul className="mt-4 space-y-2">
            {visible.map((alert) => {
              const Icon = ALERT_ICON[alert.kind];
              return (
                <li
                  key={alert.id}
                  className="flex items-start gap-3 rounded-2xl bg-[var(--surface-2)] p-4 ring-1 ring-inset ring-[var(--border)]"
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      alert.severity === "high"
                        ? "bg-[var(--red-soft)] text-[var(--red)]"
                        : "bg-[var(--amber-soft)] text-[var(--amber)]"
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold leading-snug">
                      {alert.title}
                    </p>
                    <p className="mt-0.5 break-words text-[13px] text-[var(--text-2)]">
                      {alert.detail}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-3)]">
                      Owner: {alert.owner} · since{" "}
                      {formatMeetingDate(alert.since)}
                    </p>
                  </div>
                  <Link
                    href={alert.href}
                    className="btn btn-ghost shrink-0 !min-h-[36px] !px-3.5 text-[13px]"
                  >
                    {alert.actionLabel}
                  </Link>
                </li>
              );
            })}
          </ul>
          {alerts.length > 5 && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent-strong)] hover:underline"
            >
              {expanded ? "Show less" : `Show all ${alerts.length} alerts`}
              <ChevronDown
                className={`h-4 w-4 transition ${expanded ? "rotate-180" : ""}`}
              />
            </button>
          )}
        </>
      )}
    </section>
  );
}

function healthPill(thread: EmailThreadSummary) {
  if (thread.health === "missed")
    return (
      <span className="pill bg-[var(--red-soft)] text-[var(--red)]">
        Missed {thread.cadence?.missedDay}
      </span>
    );
  if (thread.health === "quiet")
    return (
      <span className="pill bg-[var(--amber-soft)] text-[var(--amber)]">
        Quiet {thread.quietDays}d
      </span>
    );
  return (
    <span className="pill bg-[var(--green-soft)] text-[var(--green)]">
      Active
    </span>
  );
}

export function ThreadsList({
  threads,
  meetingTitles,
  googleConnected,
}: {
  threads: EmailThreadSummary[];
  meetingTitles: Record<string, string>;
  googleConnected: boolean;
}) {
  if (threads.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-2)] px-6 py-12 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--blue-soft)] text-[var(--blue)]">
          <Mail className="h-7 w-7" />
        </span>
        <p className="mt-4 font-semibold">No email threads yet</p>
        <p className="mt-1 max-w-sm text-sm text-[var(--text-2)]">
          {googleConnected
            ? "Run a Google sync in Settings and Relay will link threads to meetings automatically."
            : "Connect Google in Settings to link email threads to your meetings."}
        </p>
        <Link href="/settings" className="btn btn-ghost mt-5">
          {googleConnected ? "Google sync" : "Connect Google"}
        </Link>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-[var(--border)]">
      {threads.map((thread) => (
        <li key={thread.threadKey} className="flex items-start gap-4 py-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-strong)]">
            <Mail className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 break-words font-semibold leading-snug">
                {thread.subject}
              </p>
              {healthPill(thread)}
              {thread.cadence && (
                <span className="pill bg-[var(--violet-soft)] text-[var(--violet)]">
                  {thread.cadence.label} thread
                </span>
              )}
            </div>
            <p className="mt-1 text-[13px] text-[var(--text-3)]">
              {thread.messageCount} message
              {thread.messageCount === 1 ? "" : "s"} · last{" "}
              {formatMeetingDate(thread.lastAt)} · owner{" "}
              {thread.owner ?? "unknown"}
              {thread.cadence?.nextExpectedDay &&
                !thread.cadence.missedDay &&
                ` · next expected ${thread.cadence.nextExpectedDay}`}
            </p>
            {thread.linkedMeetingIds.length > 0 && (
              <p className="mt-1.5 flex flex-wrap gap-1.5">
                {thread.linkedMeetingIds.map((id) => (
                  <Link
                    key={id}
                    href={`/meetings/${id}`}
                    className="pill bg-[var(--blue-soft)] text-[var(--blue)] hover:underline"
                  >
                    <Link2 className="h-3 w-3" />
                    {meetingTitles[id] ?? id}
                  </Link>
                ))}
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

const TRAIL_ICON = {
  agenda: FileText,
  "email-pre": Mail,
  meeting: Users,
  transcript: Mic,
  mom: MailCheck,
  "email-sent": MailCheck,
  "email-reply": MessageSquareReply,
  action: AlarmClockCheck,
} as const;

export function TrailTimeline({ nodes }: { nodes: TrailNode[] }) {
  if (nodes.length === 0) {
    return (
      <p className="text-sm text-[var(--text-2)]">
        No trail yet. Agenda, emails, recording, MOM and actions will appear
        here in order.
      </p>
    );
  }
  return (
    <ol className="relative space-y-1 before:absolute before:bottom-3 before:left-[19px] before:top-3 before:w-px before:bg-[var(--border)]">
      {nodes.map((node) => {
        const Icon = TRAIL_ICON[node.kind];
        const tone =
          node.status === "overdue"
            ? "bg-[var(--red-soft)] text-[var(--red)]"
            : node.status === "pending"
              ? "bg-[var(--amber-soft)] text-[var(--amber)]"
              : "bg-[var(--accent-soft)] text-[var(--accent-strong)]";
        return (
          <li key={node.id} className="relative flex gap-3.5 py-2">
            <span
              className={`relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full ring-4 ring-white ${tone}`}
            >
              <Icon className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="min-w-0 break-words text-sm font-semibold leading-snug">
                  {node.title}
                </p>
                <span className="shrink-0 text-xs tabular-nums text-[var(--text-3)]">
                  {formatMeetingDate(node.at)}
                </span>
              </div>
              {node.detail && (
                <p className="mt-0.5 break-words text-[13px] leading-relaxed text-[var(--text-2)]">
                  {node.detail}
                </p>
              )}
              <p className="mt-0.5 text-xs text-[var(--text-3)]">
                {node.actor}
                {node.status === "overdue" && (
                  <span className="font-semibold text-[var(--red)]">
                    {" "}
                    · overdue
                  </span>
                )}
                {node.status === "pending" && (
                  <span className="font-semibold text-[var(--amber)]">
                    {" "}
                    · pending
                  </span>
                )}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ThreadLinkManager({
  meetingId,
  linked,
  suggestions,
  onChanged,
}: {
  meetingId: string;
  linked: EmailThreadSummary[];
  suggestions: Array<{ thread: EmailThreadSummary; confidence: number; reasons: string[] }>;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  async function act(
    action: "link" | "unlink",
    thread: EmailThreadSummary
  ) {
    setBusy(thread.threadKey);
    try {
      await fetch(`/api/meetings/${meetingId}/thread-links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          threadKey: thread.threadKey,
          gmailThreadId: thread.gmailThreadId,
          subject: thread.subject,
        }),
      });
      onChanged();
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="space-y-3">
      {linked.length === 0 && suggestions.length === 0 && (
        <p className="text-sm text-[var(--text-2)]">
          No linked email threads. Sync Google and Relay links threads by
          participants, subject, agenda and timing.
        </p>
      )}
      {linked.map((thread) => (
        <div
          key={thread.threadKey}
          className="flex items-start gap-3 rounded-2xl bg-[var(--surface-2)] p-3.5 ring-1 ring-inset ring-[var(--border)]"
        >
          <Mail className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-strong)]" />
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-semibold leading-snug">
              {thread.subject}
            </p>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              {thread.messageCount} messages · last{" "}
              {formatMeetingDate(thread.lastAt)} · owner{" "}
              {thread.owner ?? "unknown"}
            </p>
          </div>
          <button
            type="button"
            disabled={busy === thread.threadKey}
            onClick={() => act("unlink", thread)}
            className="btn btn-ghost shrink-0 !min-h-[34px] !px-3 text-[13px]"
          >
            <Unlink className="h-3.5 w-3.5" /> Unlink
          </button>
        </div>
      ))}
      {suggestions.map(({ thread, confidence, reasons }) => (
        <div
          key={thread.threadKey}
          className="flex items-start gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] p-3.5"
        >
          <Mail className="mt-0.5 h-5 w-5 shrink-0 text-[var(--text-3)]" />
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-medium leading-snug">
              {thread.subject}
            </p>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              Suggested · {Math.round(confidence * 100)}% match
              {reasons.length > 0 && ` · ${reasons.join(" · ")}`}
            </p>
          </div>
          <button
            type="button"
            disabled={busy === thread.threadKey}
            onClick={() => act("link", thread)}
            className="btn btn-ghost shrink-0 !min-h-[34px] !px-3 text-[13px]"
          >
            <Link2 className="h-3.5 w-3.5" /> Link
          </button>
        </div>
      ))}
    </div>
  );
}
