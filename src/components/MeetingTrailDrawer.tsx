"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  X,
  Calendar,
  Clock,
  Users,
  CheckCircle2,
  Circle,
  FileText,
  Sparkles,
  Mail,
  ArrowUpRight,
  ArrowDownLeft,
  ListChecks,
  ExternalLink,
  Copy,
  Check,
  Mic,
  ClipboardList,
  Edit3,
  Loader2,
  MapPin,
  Video,
} from "lucide-react";
import type { ActionItem, Meeting, MeetingStatus } from "@/lib/types";
import {
  formatMeetingDate,
  formatShortDate,
  formatTimeRange,
  getInitials,
  resolveMeetingWindow,
  toLocalDateKey,
  toLocalTimeInput,
} from "@/lib/format";
import { StatusBadge } from "./StatusBadge";

interface TrailEntry {
  id: string;
  sortTime: number;
  timeLabel: string;
  kind:
    | "agenda"
    | "email_pre"
    | "transcript"
    | "summary"
    | "decisions"
    | "actions"
    | "followup"
    | "email_post";
  title: string;
}

export function MeetingTrailDrawer({
  meeting,
  onClose,
  onMeetingUpdated,
}: {
  meeting: Meeting | null;
  onClose: () => void;
  onMeetingUpdated: (updated: Meeting) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [summarisingFallback, setSummarisingFallback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [showFullTranscript, setShowFullTranscript] = useState(false);
  const [editingTime, setEditingTime] = useState(false);

  const windowInfo = useMemo(
    () => (meeting ? resolveMeetingWindow(meeting) : null),
    [meeting]
  );

  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editDuration, setEditDuration] = useState(30);
  const [editAgenda, setEditAgenda] = useState("");

  function toggleEditTime() {
    if (!meeting || !windowInfo) return;
    if (!editingTime) {
      setEditDate(toLocalDateKey(windowInfo.start));
      setEditTime(toLocalTimeInput(windowInfo.start));
      setEditDuration(windowInfo.durationMinutes);
      setEditAgenda(meeting.agenda ?? "");
      setError(null);
    }
    setEditingTime((prev) => !prev);
  }

  useEffect(() => {
    if (!meeting) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [meeting, onClose]);

  const trailEntries = useMemo<TrailEntry[]>(() => {
    if (!meeting || !windowInfo) return [];
    const startMs = windowInfo.start.getTime();
    const endMs = windowInfo.end.getTime();
    const entries: TrailEntry[] = [];

    // 1. Agenda / Scheduled slot (pre-meeting or start)
    entries.push({
      id: "trail-agenda",
      sortTime: startMs - 60_000,
      timeLabel: formatMeetingDate(windowInfo.startsAt),
      kind: "agenda",
      title: "Agenda & Meeting Brief",
    });

    // 2. Pre-meeting linked emails
    const sortedEmails = [...meeting.emailTimeline].sort(
      (a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime()
    );

    for (const evt of sortedEmails) {
      const t = new Date(evt.sentAt).getTime();
      if (t < startMs) {
        entries.push({
          id: `trail-email-${evt.id}`,
          sortTime: t,
          timeLabel: formatMeetingDate(evt.sentAt),
          kind: "email_pre",
          title: evt.subject,
        });
      }
    }

    // 3. Recording & Transcript
    entries.push({
      id: "trail-transcript",
      sortTime: startMs,
      timeLabel: `${formatTimeRange(windowInfo.start, windowInfo.end)} (${windowInfo.durationMinutes} min)`,
      kind: "transcript",
      title: "Recording & Transcript",
    });

    // 4. Executive Summary
    entries.push({
      id: "trail-summary",
      sortTime: endMs + 1_000,
      timeLabel: formatMeetingDate(windowInfo.endsAt),
      kind: "summary",
      title: "Executive Summary",
    });

    // 5. Key Decisions
    entries.push({
      id: "trail-decisions",
      sortTime: endMs + 2_000,
      timeLabel: `${meeting.decisions.length} decision${
        meeting.decisions.length === 1 ? "" : "s"
      }`,
      kind: "decisions",
      title: "Decisions",
    });

    // 6. Action Items
    const done = meeting.actionItems.filter((a) => a.completed).length;
    entries.push({
      id: "trail-actions",
      sortTime: endMs + 3_000,
      timeLabel: `${done}/${meeting.actionItems.length} complete`,
      kind: "actions",
      title: "Action Items",
    });

    // 7. Follow-up Email Draft
    entries.push({
      id: "trail-followup",
      sortTime: endMs + 4_000,
      timeLabel: meeting.followUpEmail.body ? "Draft ready" : "Not drafted",
      kind: "followup",
      title: "Follow-up Email",
    });

    // 8. Post-meeting linked emails in chronological order
    for (const evt of sortedEmails) {
      const t = new Date(evt.sentAt).getTime();
      if (t >= startMs) {
        entries.push({
          id: `trail-email-${evt.id}`,
          sortTime: Math.max(t, endMs + 5_000),
          timeLabel: formatMeetingDate(evt.sentAt),
          kind: "email_post",
          title: evt.subject,
        });
      }
    }

    return entries.sort((a, b) => a.sortTime - b.sortTime);
  }, [meeting, windowInfo]);

  if (!meeting || !windowInfo) return null;

  async function patchMeeting(patch: Partial<Meeting>) {
    if (!meeting) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/meetings/${meeting.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { meeting?: Meeting; error?: string };
      if (!res.ok || !data.meeting) {
        throw new Error(data.error || "Update failed.");
      }
      onMeetingUpdated(data.meeting);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save changes.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleAction(itemId: string) {
    if (!meeting) return;
    const nextItems: ActionItem[] = meeting.actionItems.map((item) =>
      item.id === itemId ? { ...item, completed: !item.completed } : item
    );
    await patchMeeting({ actionItems: nextItems });
  }

  async function handleSummariseFallback() {
    if (!meeting || !meeting.transcript.trim()) return;
    setSummarisingFallback(true);
    setError(null);
    try {
      const res = await fetch(`/api/meetings/${meeting.id}/summarise`, {
        method: "POST",
      });
      const data = (await res.json()) as { meeting?: Meeting; error?: string };
      if (!res.ok || !data.meeting) {
        throw new Error(data.error || "AI fallback summarisation failed.");
      }
      onMeetingUpdated(data.meeting);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "AI fallback summarisation failed."
      );
    } finally {
      setSummarisingFallback(false);
    }
  }

  async function handleSaveSchedule() {
    if (!meeting) return;
    const localStart = new Date(`${editDate}T${editTime || "09:00"}:00`);
    const safeStart = Number.isNaN(localStart.getTime())
      ? windowInfo!.start
      : localStart;
    const mins = Math.max(5, Number(editDuration) || 30);
    const startsAt = safeStart.toISOString();
    const endsAt = new Date(safeStart.getTime() + mins * 60_000).toISOString();
    await patchMeeting({
      date: startsAt,
      startsAt,
      endsAt,
      durationMinutes: mins,
      agenda: editAgenda.trim() || undefined,
    });
    setEditingTime(false);
  }

  const todayKey = toLocalDateKey(new Date());
  const emailById = new Map(meeting.emailTimeline.map((e) => [`trail-email-${e.id}`, e]));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={meeting.title}
    >
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
        onClick={onClose}
      />

      <aside className="animate-drawer-in relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Drawer Header */}
        <div className="pt-safe border-b border-[var(--border)] bg-[var(--foreground)] px-4 py-4 text-white sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={meeting.status} />
                <span className="text-xs text-[var(--text-3)]">
                  {formatShortDate(windowInfo.startsAt)} ·{" "}
                  {formatTimeRange(windowInfo.start, windowInfo.end)}
                </span>
              </div>
              <h2 className="mt-2 break-words text-base font-semibold leading-snug text-white sm:text-lg">
                {meeting.title}
              </h2>
              {(meeting.location || meeting.meetLink) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[#d0d5dd]">
                  {meeting.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[var(--text-3)]" />
                      {meeting.location}
                    </span>
                  )}
                  {meeting.meetLink && (
                    <a
                      href={meeting.meetLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-teal-300 hover:text-teal-200 hover:underline"
                    >
                      <Video className="h-3.5 w-3.5" />
                      Join Meet
                    </a>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close detail panel"
              className="tap-haptic flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[#1d2939] hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--foreground)] px-2.5 py-1 text-[11px] font-medium text-slate-200">
                <Users className="h-3 w-3 text-teal-400" />
                {meeting.attendees.length} attendee
                {meeting.attendees.length === 1 ? "" : "s"}
              </span>
              {meeting.attendees.slice(0, 3).map((att, idx) => (
                <span
                  key={`${att.name}-${idx}`}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--foreground)]/80 px-2 py-1 text-[11px] text-[#d0d5dd]"
                >
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent)] text-[9px] font-semibold text-white">
                    {getInitials(att.name)}
                  </span>
                  <span className="max-w-[100px] truncate">{att.name}</span>
                </span>
              ))}
              {meeting.attendees.length > 3 && (
                <span className="text-[11px] text-[var(--text-3)]">
                  +{meeting.attendees.length - 3} more
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleEditTime}
                className="tap-haptic inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-[var(--foreground)] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit Time
              </button>
              <Link
                href={`/meetings/${meeting.id}`}
                className="tap-haptic inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-white hover:bg-[var(--accent-strong)]"
              >
                <span>Full Page</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>

        {/* Inline Schedule Editor */}
        {editingTime && (
          <div className="border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-3.5 sm:px-6">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-2)]">
                  Date
                </label>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="min-h-[40px] w-full rounded-xl border border-[var(--border)] bg-white px-2.5 text-xs text-[var(--foreground)]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-2)]">
                  Start Time
                </label>
                <input
                  type="time"
                  value={editTime}
                  onChange={(e) => setEditTime(e.target.value)}
                  className="min-h-[40px] w-full rounded-xl border border-[var(--border)] bg-white px-2.5 text-xs text-[var(--foreground)]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-2)]">
                  Duration
                </label>
                <select
                  value={editDuration}
                  onChange={(e) => setEditDuration(Number(e.target.value))}
                  className="min-h-[40px] w-full rounded-xl border border-[var(--border)] bg-white px-2.5 text-xs text-[var(--foreground)]"
                >
                  <option value={15}>15 min</option>
                  <option value={30}>30 min</option>
                  <option value={45}>45 min</option>
                  <option value={60}>60 min</option>
                  <option value={90}>90 min</option>
                  <option value={120}>120 min</option>
                </select>
              </div>
              <div className="sm:col-span-6">
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-2)]">
                  Agenda
                </label>
                <textarea
                  rows={2}
                  value={editAgenda}
                  onChange={(e) => setEditAgenda(e.target.value)}
                  placeholder="Optional meeting agenda..."
                  className="w-full rounded-xl border border-[var(--border)] bg-white p-2 text-xs text-[var(--foreground)]"
                />
              </div>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <select
                value={meeting.status}
                onChange={(e) =>
                  patchMeeting({ status: e.target.value as MeetingStatus })
                }
                disabled={saving}
                aria-label="Change meeting status"
                className="min-h-[36px] rounded-xl border border-[var(--border)] bg-white px-2.5 text-xs font-medium text-[var(--text-2)]"
              >
                <option value="completed">Completed</option>
                <option value="pending_summary">Pending Summary</option>
                <option value="processing">Processing</option>
                <option value="scheduled">Scheduled</option>
                <option value="draft">Draft</option>
              </select>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTime(false)}
                  className="min-h-[36px] rounded-lg px-3 text-xs font-medium text-[var(--text-2)] hover:bg-[#eaecf0]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveSchedule}
                  disabled={saving}
                  className="min-h-[36px] rounded-full bg-[var(--foreground)] px-3.5 text-xs font-semibold text-white hover:bg-[#1d2939] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Scrollable Full Trail Timeline */}
        <div className="pb-safe flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          {error && (
            <div className="mb-4 rounded-lg border border-[#fecdca] bg-[var(--red-soft)] px-3 py-2 text-xs text-[var(--red)]">
              {error}
            </div>
          )}

          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-3)]">
              Chronological Meeting Trail
            </h3>
            {saving && (
              <span className="inline-flex items-center gap-1 text-xs text-[var(--accent-strong)]">
                <Loader2 className="h-3 w-3 animate-spin" />
                Saving...
              </span>
            )}
          </div>

          <ol className="relative ml-3 space-y-5 border-l-2 border-[var(--border)] pl-6">
            {trailEntries.map((entry) => {
              const emailEvent = emailById.get(entry.id);

              return (
                <li key={entry.id} className="relative min-w-0">
                  {/* Timeline Node Icon */}
                  <span
                    className={`absolute -left-[35px] top-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white shadow-[var(--shadow-xs)] ${
                      entry.kind === "agenda"
                        ? "bg-[var(--amber-soft)] text-[var(--amber)]"
                        : entry.kind === "transcript"
                        ? "bg-[var(--red-soft)] text-[var(--red)]"
                        : entry.kind === "summary"
                        ? "bg-teal-100 text-[var(--accent-strong)]"
                        : entry.kind === "decisions"
                        ? "bg-[var(--green-soft)] text-[var(--green)]"
                        : entry.kind === "actions"
                        ? "bg-sky-100 text-[var(--blue)]"
                        : entry.kind === "followup"
                        ? "bg-violet-100 text-[var(--violet)]"
                        : "bg-[#f2f4f7] text-[var(--text-2)]"
                    }`}
                  >
                    {entry.kind === "agenda" && <Calendar className="h-3 w-3" />}
                    {entry.kind === "transcript" && <Mic className="h-3 w-3" />}
                    {entry.kind === "summary" && <Sparkles className="h-3 w-3" />}
                    {entry.kind === "decisions" && (
                      <CheckCircle2 className="h-3 w-3" />
                    )}
                    {entry.kind === "actions" && (
                      <ListChecks className="h-3 w-3" />
                    )}
                    {entry.kind === "followup" && <Mail className="h-3 w-3" />}
                    {(entry.kind === "email_pre" ||
                      entry.kind === "email_post") &&
                      (emailEvent?.direction === "outbound" ? (
                        <ArrowUpRight className="h-3 w-3" />
                      ) : (
                        <ArrowDownLeft className="h-3 w-3" />
                      ))}
                  </span>

                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-[var(--foreground)]">
                        {entry.title}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-3)]">
                        <Clock className="h-3 w-3" />
                        {entry.timeLabel}
                      </span>
                    </div>

                    {/* Stage Body */}
                    {entry.kind === "agenda" && (
                      <div className="mt-2 text-xs leading-relaxed text-[var(--text-2)]">
                        {meeting.agenda ? (
                          <p className="whitespace-pre-wrap">{meeting.agenda}</p>
                        ) : (
                          <p className="text-[var(--text-3)]">
                            No agenda notes added. Use &ldquo;Edit Time&rdquo; above to
                            add pre-meeting agenda topics.
                          </p>
                        )}
                      </div>
                    )}

                    {(entry.kind === "email_pre" ||
                      entry.kind === "email_post") &&
                      emailEvent && (
                        <div className="mt-2 space-y-1 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                emailEvent.direction === "outbound"
                                  ? "bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                                  : "bg-[var(--blue-soft)] text-[var(--blue)]"
                              }`}
                            >
                              {emailEvent.direction} · {emailEvent.status}
                            </span>
                            <span className="rounded bg-[#eaecf0] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                              {(emailEvent.trailDirection ??
                                (entry.kind === "email_pre" ? "pre" : "post")) ===
                              "pre"
                                ? "Pre-meeting"
                                : "Post-meeting"}
                            </span>
                            {emailEvent.source === "gmail" && (
                              <span className="rounded bg-[var(--red-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--red)]">
                                Gmail
                              </span>
                            )}
                          </div>
                          {emailEvent.from && (
                            <p className="truncate text-[11px] font-medium text-[var(--text-2)]">
                              From: {emailEvent.from}
                            </p>
                          )}
                          <p className="leading-relaxed text-[var(--text-2)]">
                            {emailEvent.snippet}
                          </p>
                          {emailEvent.participants.length > 0 && (
                            <p className="truncate text-[11px] text-[var(--text-3)]">
                              {emailEvent.participants.join(", ")}
                            </p>
                          )}
                        </div>
                      )}

                    {entry.kind === "transcript" && (
                      <div className="mt-2">
                        {meeting.transcript.trim() ? (
                          <>
                            <p
                              className={`whitespace-pre-wrap break-words rounded-xl border border-[var(--border)] bg-white p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-2)] ${
                                showFullTranscript ? "" : "line-clamp-4"
                              }`}
                            >
                              {meeting.transcript}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                setShowFullTranscript((prev) => !prev)
                              }
                              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-strong)] hover:underline"
                            >
                              <FileText className="h-3 w-3" />
                              {showFullTranscript
                                ? "Collapse transcript"
                                : "Read full transcript"}
                            </button>
                          </>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-3)]">
                            <span>No recording or transcript captured yet.</span>
                            <Link
                              href="/meetings/new?mode=record&autostart=1"
                              className="inline-flex items-center gap-1 rounded-lg bg-[var(--red)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#b42318]"
                            >
                              <Mic className="h-3 w-3" />
                              Record Now
                            </Link>
                          </div>
                        )}
                      </div>
                    )}

                    {entry.kind === "summary" && (
                      <div className="mt-2 space-y-2">
                        {meeting.summaryProvider && (
                          <span className="inline-block rounded-full bg-[#eaecf0] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-2)]">
                            via {meeting.summaryProvider}
                          </span>
                        )}
                        <p className="text-xs leading-relaxed text-[var(--text-2)]">
                          {meeting.summary ? (
                            meeting.summary
                          ) : meeting.status === "pending_summary" ? (
                            <span className="font-medium text-[var(--violet)]">
                              Summary is being prepared automatically by the
                              worker...
                            </span>
                          ) : (
                            <span className="text-[var(--text-3)]">
                              No summary generated yet.
                            </span>
                          )}
                        </p>
                        {meeting.status === "pending_summary" &&
                          meeting.transcript.trim() && (
                            <button
                              type="button"
                              onClick={handleSummariseFallback}
                              disabled={summarisingFallback}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[var(--violet)] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#53389e] disabled:opacity-50"
                            >
                              {summarisingFallback ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  <span>Summarising...</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="h-3.5 w-3.5" />
                                  <span>Summarise now with AI fallback</span>
                                </>
                              )}
                            </button>
                          )}
                      </div>
                    )}

                    {entry.kind === "decisions" && (
                      <div className="mt-2">
                        {meeting.decisions.length === 0 ? (
                          <p className="text-xs text-[var(--text-3)]">
                            No decisions captured.
                          </p>
                        ) : (
                          <ul className="space-y-1.5">
                            {meeting.decisions.map((d, idx) => (
                              <li
                                key={idx}
                                className="flex items-start gap-2 rounded-lg bg-white px-2.5 py-2 text-xs text-[var(--foreground)]"
                              >
                                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" />
                                <span>{d}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    {entry.kind === "actions" && (
                      <div className="mt-2">
                        {meeting.actionItems.length === 0 ? (
                          <p className="text-xs text-[var(--text-3)]">
                            No action items captured.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {meeting.actionItems.map((item) => {
                              const isOverdue =
                                !item.completed &&
                                /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate) &&
                                item.dueDate < todayKey;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => handleToggleAction(item.id)}
                                  disabled={saving}
                                  className="tap-haptic flex w-full items-start gap-2.5 rounded-xl border border-[var(--border)]/80 bg-white px-2.5 py-2 text-left hover:border-[var(--border-strong)]"
                                >
                                  {item.completed ? (
                                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--green)]" />
                                  ) : (
                                    <Circle className="mt-0.5 h-4 w-4 shrink-0 text-[#d0d5dd]" />
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <p
                                      className={`text-xs font-medium ${
                                        item.completed
                                          ? "text-[var(--text-3)] line-through"
                                          : "text-[var(--foreground)]"
                                      }`}
                                    >
                                      {item.task}
                                    </p>
                                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                                      <span className="rounded bg-[#f2f4f7] px-1.5 py-0.5 font-medium text-[var(--text-2)]">
                                        {item.owner}
                                      </span>
                                      <span
                                        className={
                                          isOverdue
                                            ? "font-semibold text-[var(--red)]"
                                            : "text-[var(--text-3)]"
                                        }
                                      >
                                        Due {item.dueDate}
                                        {isOverdue ? " · Overdue" : ""}
                                      </span>
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {entry.kind === "followup" && (
                      <div className="mt-2">
                        {meeting.followUpEmail.body ? (
                          <div className="rounded-xl border border-[var(--border)] bg-white p-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold text-[var(--foreground)]">
                                {meeting.followUpEmail.subject}
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(
                                    `Subject: ${meeting.followUpEmail.subject}\n\n${meeting.followUpEmail.body}`
                                  );
                                  setCopiedEmail(true);
                                  setTimeout(() => setCopiedEmail(false), 1600);
                                }}
                                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[var(--text-2)] hover:bg-[#f2f4f7]"
                              >
                                {copiedEmail ? (
                                  <>
                                    <Check className="h-3 w-3 text-[var(--green)]" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    Copy
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="mt-1.5 line-clamp-5 whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--text-2)]">
                              {meeting.followUpEmail.body}
                            </p>
                          </div>
                        ) : (
                          <p className="flex items-center gap-1.5 text-xs text-[var(--text-3)]">
                            <ClipboardList className="h-3.5 w-3.5" />
                            Follow-up email has not been generated yet.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </aside>
    </div>
  );
}
