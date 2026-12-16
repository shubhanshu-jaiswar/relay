"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Calendar,
  Clock,
  CheckCircle2,
  Circle,
  Copy,
  Check,
  Mail,
  Send,
  Plus,
  Sparkles,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
  Search,
  Edit3,
  Save,
  AlertCircle,
  Loader2,
  RefreshCw,
  MapPin,
  Video,
  X,
} from "lucide-react";
import type { GoogleConnectionStatus } from "@/lib/settings";
import type {
  ActionItem,
  LinkedEmailEvent,
  Meeting,
  MeetingStatus,
} from "@/lib/types";
import {
  formatMeetingDate,
  formatTimeRange,
  getInitials,
  resolveMeetingWindow,
  toLocalDateKey,
  toLocalTimeInput,
} from "@/lib/format";
import { StatusBadge } from "./StatusBadge";
import { MeetButtons } from "./MeetButtons";
import {
  RatingBadge,
  ThreadLinkManager,
  TrailTimeline,
  useTrails,
} from "./TrailsPanel";
import { buildTrail, suggestThreadLinks } from "@/lib/trails";

export function MeetingDetailClient({
  initialMeeting,
  initialGoogleStatus = { configured: false, connected: false },
}: {
  initialMeeting: Meeting;
  initialGoogleStatus?: GoogleConnectionStatus;
}) {
  const router = useRouter();
  const [meeting, setMeeting] = useState<Meeting>(initialMeeting);
  const [googleStatus] = useState<GoogleConnectionStatus>(initialGoogleStatus);
  const { data: trails, reload: reloadTrails } = useTrails();
  const [saving, setSaving] = useState(false);
  const [summarisingFallback, setSummarisingFallback] = useState(false);
  const [syncingGmail, setSyncingGmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Confirm delete state
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Schedule & Agenda inline editor
  const resolvedWindow = useMemo(
    () => resolveMeetingWindow(meeting),
    [meeting]
  );
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [editTitle, setEditTitle] = useState(initialMeeting.title);
  const [editDateStr, setEditDateStr] = useState(() =>
    toLocalDateKey(resolveMeetingWindow(initialMeeting).start)
  );
  const [editTimeStr, setEditTimeStr] = useState(() =>
    toLocalTimeInput(resolveMeetingWindow(initialMeeting).start)
  );
  const [editDuration, setEditDuration] = useState<number>(
    () => resolveMeetingWindow(initialMeeting).durationMinutes
  );
  const [editAgenda, setEditAgenda] = useState(initialMeeting.agenda ?? "");
  const [editMeetLink, setEditMeetLink] = useState(initialMeeting.meetLink ?? "");

  // Transcript search & edit
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [editingTranscript, setEditingTranscript] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState(
    initialMeeting.transcript
  );
  const [copiedTranscript, setCopiedTranscript] = useState(false);

  // New action item
  const [showAddAction, setShowAddAction] = useState(false);
  const [newTask, setNewTask] = useState("");
  const [newOwner, setNewOwner] = useState(
    initialMeeting.attendees[0]?.name || ""
  );
  const [newDueDate, setNewDueDate] = useState("");

  // Follow-up email draft & Gmail send modal
  const [emailSubject, setEmailSubject] = useState(
    initialMeeting.followUpEmail.subject
  );
  const [emailBody, setEmailBody] = useState(initialMeeting.followUpEmail.body);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [showGmailModal, setShowGmailModal] = useState(false);
  const [gmailToInput, setGmailToInput] = useState(() =>
    initialMeeting.attendees
      .map((a) => a.email)
      .filter(Boolean)
      .join(", ")
  );
  const [gmailCcInput, setGmailCcInput] = useState("");
  const [sendingGmail, setSendingGmail] = useState(false);

  // Log linked email form
  const [showLogEmail, setShowLogEmail] = useState(false);
  const [logDirection, setLogDirection] = useState<"outbound" | "inbound">(
    "inbound"
  );
  const [logSubject, setLogSubject] = useState("");
  const [logParticipants, setLogParticipants] = useState(
    initialMeeting.attendees
      .map((a) => a.email)
      .filter(Boolean)
      .join(", ")
  );
  const [logSnippet, setLogSnippet] = useState("");

  const isPendingSummary = meeting.status === "pending_summary";

  // Auto-refresh every 10 seconds while pending_summary until completed
  useEffect(() => {
    if (meeting.status !== "pending_summary" && meeting.status !== "processing") return;
    if (document.visibilityState !== "visible") return;

    const intervalId = setInterval(async () => {
      try {
        const res = await fetch(`/api/meetings/${meeting.id}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { meeting?: Meeting };
        if (data.meeting) {
          setMeeting(data.meeting);
          if (data.meeting.status === "completed") {
            setEmailSubject(data.meeting.followUpEmail.subject);
            setEmailBody(data.meeting.followUpEmail.body);
            setNotice("Summary completed automatically.");
            router.refresh();
          }
        }
      } catch {
        // Retry on next 10s interval
      }
    }, 10_000);

    return () => clearInterval(intervalId);
  }, [meeting.id, meeting.status, router]);

  async function patchMeeting(patch: Partial<Meeting>, successMsg?: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/meetings/${meeting.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { meeting?: Meeting; error?: string };
      if (!res.ok || !data.meeting) {
        throw new Error(data.error || "Failed to update meeting.");
      }
      setMeeting(data.meeting);
      if (successMsg) setNotice(successMsg);
      return data.meeting;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(nextStatus: MeetingStatus) {
    await patchMeeting(
      { status: nextStatus },
      `Status updated to ${nextStatus}.`
    );
  }

  function openScheduleEditor() {
    const win = resolveMeetingWindow(meeting);
    setEditTitle(meeting.title);
    setEditDateStr(toLocalDateKey(win.start));
    setEditTimeStr(toLocalTimeInput(win.start));
    setEditDuration(win.durationMinutes);
    setEditAgenda(meeting.agenda ?? "");
    setEditMeetLink(meeting.meetLink ?? "");
    setEditingSchedule(true);
  }

  async function handleSaveSchedule() {
    if (!editTitle.trim()) {
      setError("Meeting title cannot be empty.");
      return;
    }
    const localStart = new Date(`${editDateStr}T${editTimeStr || "09:00"}:00`);
    const safeStart = Number.isNaN(localStart.getTime())
      ? resolvedWindow.start
      : localStart;
    const mins = Math.max(5, Number(editDuration) || 30);
    const startsAt = safeStart.toISOString();
    const endsAt = new Date(safeStart.getTime() + mins * 60_000).toISOString();

    const updated = await patchMeeting(
      {
        title: editTitle.trim(),
        date: startsAt,
        startsAt,
        endsAt,
        durationMinutes: mins,
        agenda: editAgenda.trim() || undefined,
        meetLink: editMeetLink.trim(),
      },
      "Schedule & details updated."
    );
    if (updated) {
      setEditingSchedule(false);
    }
  }

  async function handleToggleActionItem(itemId: string) {
    const nextItems: ActionItem[] = meeting.actionItems.map((item) =>
      item.id === itemId ? { ...item, completed: !item.completed } : item
    );
    await patchMeeting({ actionItems: nextItems });
  }

  async function handleAddActionItem() {
    if (!newTask.trim()) return;
    const added: ActionItem = {
      id: `ai-${Date.now()}`,
      task: newTask.trim(),
      owner: newOwner.trim() || "Unassigned",
      dueDate: newDueDate.trim() || "TBD",
      completed: false,
    };
    const nextItems = [...meeting.actionItems, added];
    const updated = await patchMeeting(
      { actionItems: nextItems },
      "Action item added."
    );
    if (updated) {
      setNewTask("");
      setNewDueDate("");
      setShowAddAction(false);
    }
  }

  async function handleDeleteActionItem(itemId: string) {
    const nextItems = meeting.actionItems.filter((item) => item.id !== itemId);
    await patchMeeting({ actionItems: nextItems });
  }

  async function handleSaveTranscript() {
    const updated = await patchMeeting(
      { transcript: transcriptDraft },
      "Transcript updated."
    );
    if (updated) {
      setEditingTranscript(false);
    }
  }

  async function handleQueueResummary() {
    const sourceTranscript = editingTranscript
      ? transcriptDraft
      : meeting.transcript;
    if (!sourceTranscript.trim()) {
      setError("Transcript is empty.");
      return;
    }

    const updated = await patchMeeting(
      {
        transcript: sourceTranscript,
        status: "pending_summary",
      },
      "Queued for automatic re-summarization."
    );
    if (updated) {
      setEditingTranscript(false);
    }
  }

  async function handleSummariseFallback() {
    if (!meeting.transcript.trim()) {
      setError("Transcript is empty.");
      return;
    }
    setSummarisingFallback(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/meetings/${meeting.id}/summarise`, {
        method: "POST",
      });
      const data = (await res.json()) as {
        meeting?: Meeting;
        provider?: string;
        error?: string;
      };
      if (!res.ok || !data.meeting) {
        throw new Error(data.error || "AI fallback summarisation failed.");
      }
      setMeeting(data.meeting);
      setEmailSubject(data.meeting.followUpEmail.subject);
      setEmailBody(data.meeting.followUpEmail.body);
      setNotice(
        `Summary completed via ${data.provider || data.meeting.summaryProvider || "AI fallback"}.`
      );
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "AI fallback summarisation failed."
      );
    } finally {
      setSummarisingFallback(false);
    }
  }

  async function handleSyncGmailTrail() {
    setSyncingGmail(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/meetings/${meeting.id}/gmail-trail`, {
        method: "POST",
      });
      const data = (await res.json()) as {
        meeting?: Meeting;
        addedCount?: number;
        error?: string;
      };
      if (!res.ok || !data.meeting) {
        throw new Error(data.error || "Failed to refresh Gmail trail.");
      }
      setMeeting(data.meeting);
      setNotice(
        data.addedCount
          ? `Linked ${data.addedCount} new Gmail message${data.addedCount === 1 ? "" : "s"} to trail.`
          : "Gmail trail is already up to date."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gmail sync failed.");
    } finally {
      setSyncingGmail(false);
    }
  }

  function openGmailSendModal() {
    setError(null);
    setGmailToInput(
      meeting.attendees
        .map((a) => a.email)
        .filter(Boolean)
        .join(", ")
    );
    setShowGmailModal(true);
  }

  async function handleSendViaGmail() {
    const toList = gmailToInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const ccList = gmailCcInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (toList.length === 0) {
      setError("Please enter at least one recipient email address.");
      return;
    }

    setSendingGmail(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/meetings/${meeting.id}/send-followup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: toList,
          cc: ccList,
          subject: emailSubject,
          body: emailBody,
        }),
      });
      const data = (await res.json()) as {
        meeting?: Meeting;
        error?: string;
      };
      if (!res.ok || !data.meeting) {
        throw new Error(data.error || "Failed to send email via Gmail.");
      }
      setMeeting(data.meeting);
      setShowGmailModal(false);
      setGmailCcInput("");
      setNotice("Follow-up email sent via Gmail and recorded in trail.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to send email via Gmail."
      );
    } finally {
      setSendingGmail(false);
    }
  }

  async function handleSaveFollowUpDraft() {
    await patchMeeting(
      {
        followUpEmail: {
          subject: emailSubject,
          body: emailBody,
        },
      },
      "Follow-up email draft saved."
    );
  }

  async function handleLogFollowUpToTimeline() {
    const recipientEmails = meeting.attendees
      .map((a) => a.email || a.name)
      .filter(Boolean);

    const newEvent: LinkedEmailEvent = {
      id: `eml-${Date.now()}`,
      direction: "outbound",
      subject: emailSubject || `Follow-up: ${meeting.title}`,
      participants: recipientEmails,
      snippet: emailBody.slice(0, 180) + (emailBody.length > 180 ? "..." : ""),
      sentAt: new Date().toISOString(),
      status: "sent",
    };

    const nextTimeline = [...meeting.emailTimeline, newEvent];
    await patchMeeting(
      {
        followUpEmail: { subject: emailSubject, body: emailBody },
        emailTimeline: nextTimeline,
      },
      "Follow-up email logged to timeline."
    );
  }

  async function handleAddTimelineEvent() {
    if (!logSubject.trim() || !logSnippet.trim()) return;
    const participants = logParticipants
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);

    const newEvent: LinkedEmailEvent = {
      id: `eml-${Date.now()}`,
      direction: logDirection,
      subject: logSubject.trim(),
      participants,
      snippet: logSnippet.trim(),
      sentAt: new Date().toISOString(),
      status: logDirection === "outbound" ? "sent" : "received",
    };

    const updated = await patchMeeting(
      { emailTimeline: [...meeting.emailTimeline, newEvent] },
      "Email event added to timeline."
    );
    if (updated) {
      setLogSubject("");
      setLogSnippet("");
      setShowLogEmail(false);
    }
  }

  async function handleDeleteMeeting() {
    setSaving(true);
    try {
      const res = await fetch(`/api/meetings/${meeting.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error("Failed to delete meeting.");
      }
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
      setSaving(false);
    }
  }

  function copyText(text: string, which: "transcript" | "email") {
    navigator.clipboard.writeText(text);
    if (which === "transcript") {
      setCopiedTranscript(true);
      setTimeout(() => setCopiedTranscript(false), 1800);
    } else {
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 1800);
    }
  }

  const transcriptLines = useMemo(() => {
    const lines = meeting.transcript.split("\n");
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return lines;
    return lines.filter((line) => line.toLowerCase().includes(q));
  }, [meeting.transcript, transcriptQuery]);

  const sortedTimeline = useMemo(() => {
    return [...meeting.emailTimeline].sort(
      (a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime()
    );
  }, [meeting.emailTimeline]);

  const mailtoHref = useMemo(() => {
    const emails = meeting.attendees
      .map((a) => a.email)
      .filter(Boolean)
      .join(",");
    return `mailto:${encodeURIComponent(emails)}?subject=${encodeURIComponent(
      emailSubject
    )}&body=${encodeURIComponent(emailBody)}`;
  }, [meeting.attendees, emailSubject, emailBody]);

  const completedActions = meeting.actionItems.filter((a) => a.completed).length;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Top Bar / Breadcrumb + Meta */}
      <div className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--foreground)]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>All Meetings</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={meeting.status}
              onChange={(e) =>
                handleStatusChange(e.target.value as MeetingStatus)
              }
              disabled={saving}
              aria-label="Meeting status"
              className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs font-medium text-[var(--text-2)] focus:border-[var(--accent)] focus:outline-none"
            >
              <option value="completed">Completed</option>
              <option value="pending_summary">Pending Summary</option>
              <option value="processing">Processing</option>
              <option value="scheduled">Scheduled</option>
              <option value="draft">Draft</option>
            </select>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:border-[#fecdca] hover:bg-[var(--red-soft)] hover:text-[var(--red)]"
              >
                <Trash2 className="h-4 w-4" />
                <span>Delete</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#fecdca] bg-[var(--red-soft)] px-2.5 py-1">
                <span className="text-xs font-medium text-[var(--red)]">
                  Delete?
                </span>
                <button
                  type="button"
                  onClick={handleDeleteMeeting}
                  disabled={saving}
                  className="min-h-[36px] rounded bg-[var(--red)] px-3 py-1 text-xs font-medium text-white hover:bg-[#b42318]"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[36px] rounded px-2.5 py-1 text-xs text-[var(--text-2)] hover:bg-white"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="break-words text-lg font-semibold tracking-tight text-[var(--foreground)] sm:text-xl">
                {meeting.title}
              </h2>
              <span className="flex shrink-0 items-center gap-1.5">
                <RatingBadge rating={trails?.ratings[meeting.id]} showGrade />
                <StatusBadge status={meeting.status} />
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-3)]">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-[var(--text-3)]" />
                {formatMeetingDate(resolvedWindow.startsAt)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[var(--text-3)]" />
                {formatTimeRange(resolvedWindow.start, resolvedWindow.end)} (
                {resolvedWindow.durationMinutes} min)
              </span>
              <span>
                {completedActions}/{meeting.actionItems.length} action items
                complete
              </span>
              {meeting.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[var(--text-3)]" />
                  {meeting.location}
                </span>
              )}
              {meeting.meetLink && <MeetButtons meeting={meeting} />}
              <button
                type="button"
                onClick={openScheduleEditor}
                className="inline-flex items-center gap-1 font-medium text-[var(--accent-strong)] hover:text-[var(--accent-strong)]"
              >
                <Edit3 className="h-3 w-3" />
                Edit Time &amp; Agenda
              </button>
            </div>
          </div>
        </div>

        {editingSchedule && (
          <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
              <div className="sm:col-span-6">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  Title
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  Date
                </label>
                <input
                  type="date"
                  value={editDateStr}
                  onChange={(e) => setEditDateStr(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  Start Time
                </label>
                <input
                  type="time"
                  value={editTimeStr}
                  onChange={(e) => setEditTimeStr(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  Duration (min)
                </label>
                <select
                  value={editDuration}
                  onChange={(e) => setEditDuration(Number(e.target.value))}
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-sm"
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
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  Google Meet link
                </label>
                <input
                  type="url"
                  value={editMeetLink}
                  onChange={(e) => setEditMeetLink(e.target.value)}
                  placeholder="https://meet.google.com/abc-defg-hij"
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-sm"
                />
              </div>
              <div className="sm:col-span-6">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  Agenda
                </label>
                <textarea
                  rows={2}
                  value={editAgenda}
                  onChange={(e) => setEditAgenda(e.target.value)}
                  placeholder="Optional meeting agenda or topics..."
                  className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-sm"
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSchedule(false)}
                className="min-h-[44px] rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[#eaecf0]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSchedule}
                disabled={saving}
                className="min-h-[44px] rounded-full bg-[var(--foreground)] px-4 py-2 text-xs font-medium text-white hover:bg-[#1d2939] disabled:opacity-50"
              >
                Save Schedule
              </button>
            </div>
          </div>
        )}

        {meeting.agenda && !editingSchedule && (
          <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-2.5 text-xs text-[var(--text-2)]">
            <span className="font-semibold text-[var(--foreground)]">Agenda: </span>
            {meeting.agenda}
          </div>
        )}

        {/* Attendees */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">
          <span className="text-xs font-medium text-[var(--text-3)]">Attendees:</span>
          {meeting.attendees.length === 0 ? (
            <span className="text-xs text-[var(--text-3)]">No attendees recorded</span>
          ) : (
            meeting.attendees.map((att, idx) => (
              <Link
                key={`${att.name}-${idx}`}
                href="/contacts"
                className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-2)] py-1 pl-2 pr-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:bg-[#f2f4f7]"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-[10px] font-semibold text-white">
                  {getInitials(att.name)}
                </span>
                <span className="truncate">{att.name}</span>
                {att.role && (
                  <span className="hidden text-[var(--text-3)] sm:inline">
                    · {att.role}
                  </span>
                )}
              </Link>
            ))
          )}
        </div>
      </div>

      {/* Pending Summary Banner */}
      {isPendingSummary && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#d9d6fe] bg-[var(--violet-soft)] px-4 py-3.5 text-sm text-[var(--violet)] sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-[var(--violet)]" />
            <div className="min-w-0">
              <p className="font-semibold">
                Summary is being prepared automatically
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--violet)]">
                <RefreshCw className="h-3 w-3 shrink-0" />
                <span>
                  Antigravity worker is primary; AI fallback auto-runs after 3
                  minutes or on demand. Page refreshes every 10s.
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSummariseFallback}
            disabled={summarisingFallback || !meeting.transcript.trim()}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--violet)] px-3.5 py-2 text-xs font-semibold text-white shadow-[var(--shadow-xs)] hover:bg-[#53389e] disabled:opacity-50"
          >
            {summarisingFallback ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Summarising...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>Summarise now with AI fallback</span>
              </>
            )}
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-[#fecdca] bg-[var(--red-soft)] px-4 py-3 text-sm text-[var(--red)]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#a6f4c5] bg-[var(--green-soft)] px-4 py-3 text-sm text-[var(--green)]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{notice}</span>
        </div>
      )}

      {/* Meeting Trail + linked threads */}
      <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--foreground)]">
              Meeting Trail
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              Agenda, email threads, recording, MOM and actions in one
              timeline, with owners.
            </p>
          </div>
          <RatingBadge rating={trails?.ratings[meeting.id]} showGrade />
        </div>
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <TrailTimeline
            nodes={buildTrail(meeting, trails?.threads ?? [])}
          />
          <div>
            <h4 className="text-[13px] font-semibold text-[var(--foreground)]">
              Linked email threads
            </h4>
            <div className="mt-3">
              <ThreadLinkManager
                meetingId={meeting.id}
                linked={(trails?.threads ?? []).filter((t) =>
                  t.linkedMeetingIds.includes(meeting.id)
                )}
                suggestions={suggestThreadLinks(
                  meeting,
                  trails?.threads ?? [],
                  trails?.googleEmail
                )
                  .slice(0, 3).map(({ thread, score }) => ({
                  thread,
                  confidence: score.confidence,
                  reasons: score.reasons,
                }))}
                onChanged={() => {
                  reloadTrails();
                  router.refresh();
                }}
              />
            </div>
            {trails && !trails.googleConnected && (
              <p className="mt-3 rounded-xl bg-[var(--blue-soft)] px-3.5 py-2.5 text-xs text-[var(--text-2)]">
                Connect Google in Settings to link email threads
                automatically.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Main Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-6">
        {/* Left 7 columns */}
        <div className="min-w-0 space-y-5 sm:space-y-6 lg:col-span-7">
          {/* Summary */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-[var(--foreground)]">
                  Executive Summary
                </h3>
                {meeting.summaryProvider && (
                  <span className="rounded-full bg-[#f2f4f7] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-2)]">
                    via {meeting.summaryProvider}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleQueueResummary}
                disabled={saving || isPendingSummary || !meeting.transcript.trim()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[#f2f4f7] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent-strong)]" />
                {isPendingSummary ? "Queued for Summary" : "Re-summarize"}
              </button>
            </div>
            {isPendingSummary && !meeting.summary ? (
              <p className="mt-3 text-sm text-[var(--violet)]">
                Summary is being prepared automatically...
              </p>
            ) : (
              <p className="mt-3 break-words text-sm leading-relaxed text-[var(--text-2)]">
                {meeting.summary || "No summary generated yet."}
              </p>
            )}
          </section>

          {/* Decisions */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <h3 className="text-sm font-semibold text-[var(--foreground)]">
              Key Decisions ({meeting.decisions.length})
            </h3>
            {meeting.decisions.length === 0 ? (
              <p className="mt-2 text-xs text-[var(--text-3)]">
                {isPendingSummary
                  ? "Decisions will appear once automatic summarization completes."
                  : "No decisions captured for this meeting."}
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {meeting.decisions.map((decision, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 px-3.5 py-2.5 text-sm text-[var(--foreground)]"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-strong)]" />
                    <span className="min-w-0 break-words">{decision}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Open Questions */}
          {(meeting.openQuestions?.length ?? 0) > 0 && (
            <section className="rounded-xl border border-[#fedf89] bg-[var(--amber-soft)]/60 p-4 shadow-[var(--shadow-xs)] sm:p-5">
              <h3 className="text-sm font-semibold text-[var(--foreground)]">
                Open Questions ({meeting.openQuestions!.length})
              </h3>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-[var(--foreground)]">
                {meeting.openQuestions!.map((q, idx) => (
                  <li key={idx} className="break-words">{q}</li>
                ))}
              </ul>
            </section>
          )}

          {/* Action Items */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--foreground)]">
                Action Items ({completedActions}/{meeting.actionItems.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowAddAction((prev) => !prev)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[#f2f4f7]"
              >
                <Plus className="h-4 w-4" />
                Add Item
              </button>
            </div>

            {showAddAction && (
              <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <input
                    type="text"
                    value={newTask}
                    onChange={(e) => setNewTask(e.target.value)}
                    placeholder="Action item description..."
                    className="min-h-[44px] rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:col-span-6 sm:text-xs"
                  />
                  <input
                    type="text"
                    value={newOwner}
                    onChange={(e) => setNewOwner(e.target.value)}
                    placeholder="Owner"
                    className="min-h-[44px] rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:col-span-3 sm:text-xs"
                  />
                  <input
                    type="date"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className="min-h-[44px] w-full min-w-0 rounded-xl border border-[var(--border)] bg-white px-2.5 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:col-span-3 sm:text-xs"
                  />
                </div>
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddAction(false)}
                    className="min-h-[44px] rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[#eaecf0]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleAddActionItem}
                    disabled={saving || !newTask.trim()}
                    className="min-h-[44px] rounded-full bg-[var(--foreground)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1d2939] disabled:opacity-50"
                  >
                    Save Action Item
                  </button>
                </div>
              </div>
            )}

            {meeting.actionItems.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--text-3)]">
                {isPendingSummary
                  ? "Action items will appear once automatic summarization completes."
                  : "No action items yet."}
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[var(--border)]">
                {meeting.actionItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 py-2.5 first:pt-1 last:pb-0"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleActionItem(item.id)}
                      disabled={saving}
                      className="flex min-h-[44px] flex-1 items-start gap-2.5 py-1 text-left"
                    >
                      {item.completed ? (
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--green)]" />
                      ) : (
                        <Circle className="mt-0.5 h-5 w-5 shrink-0 text-[#d0d5dd] hover:text-[var(--text-3)]" />
                      )}
                      <div className="min-w-0">
                        <p
                          className={`break-words text-sm font-medium ${
                            item.completed
                              ? "text-[var(--text-3)] line-through"
                              : "text-[var(--foreground)]"
                          }`}
                        >
                          {item.task}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-3)]">
                          <span className="rounded bg-[#f2f4f7] px-2 py-0.5 font-medium text-[var(--text-2)]">
                            {item.owner}
                          </span>
                          <span>Due: {item.dueDate}</span>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteActionItem(item.id)}
                      disabled={saving}
                      aria-label="Remove action item"
                      className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#d0d5dd] hover:bg-[#f2f4f7] hover:text-[var(--red)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Transcript */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--foreground)]">
                Transcript
              </h3>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText(meeting.transcript, "transcript")}
                  disabled={!meeting.transcript}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:opacity-50"
                >
                  {copiedTranscript ? (
                    <>
                      <Check className="h-4 w-4 text-[var(--green)]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      Copy
                    </>
                  )}
                </button>

                {!editingTranscript ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTranscriptDraft(meeting.transcript);
                      setEditingTranscript(true);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)]"
                  >
                    <Edit3 className="h-4 w-4" />
                    Edit
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSaveTranscript}
                    disabled={saving}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[var(--foreground)] px-3 py-2 text-xs font-medium text-white hover:bg-[#1d2939]"
                  >
                    <Save className="h-4 w-4" />
                    Save
                  </button>
                )}
              </div>
            </div>

            {editingTranscript ? (
              <div className="mt-3 space-y-2">
                <textarea
                  rows={10}
                  value={transcriptDraft}
                  onChange={(e) => setTranscriptDraft(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 font-mono text-sm leading-relaxed text-[var(--foreground)] focus:border-[var(--accent)] focus:bg-white focus:outline-none sm:text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingTranscript(false)}
                    className="min-h-[44px] rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[#f2f4f7]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="relative mt-3">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="search"
                    value={transcriptQuery}
                    onChange={(e) => setTranscriptQuery(e.target.value)}
                    placeholder="Filter transcript lines..."
                    className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] py-2 pl-9 pr-3 text-base text-[var(--foreground)] placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:bg-white focus:outline-none sm:text-xs"
                  />
                </div>
                <div className="mt-3 max-h-96 space-y-2 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 font-mono text-xs leading-relaxed text-[var(--text-2)]">
                  {meeting.transcript.trim().length === 0 ? (
                    <p className="text-[var(--text-3)]">No transcript available.</p>
                  ) : transcriptLines.length === 0 ? (
                    <p className="text-[var(--text-3)]">
                      No transcript lines match &ldquo;{transcriptQuery}&rdquo;.
                    </p>
                  ) : (
                    transcriptLines.map((line, idx) => (
                      <p key={idx} className="break-words">
                        {line || "\u00A0"}
                      </p>
                    ))
                  )}
                </div>
              </>
            )}
          </section>
        </div>

        {/* Right 5 columns: Follow-up Email Draft & Linked Email Timeline */}
        <div className="min-w-0 space-y-5 sm:space-y-6 lg:col-span-5">
          {/* Follow-Up Email Draft */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[var(--accent-strong)]" />
                <h3 className="text-sm font-semibold text-[var(--foreground)]">
                  Follow-Up Email Draft
                </h3>
              </div>

              <button
                type="button"
                onClick={() =>
                  copyText(`Subject: ${emailSubject}\n\n${emailBody}`, "email")
                }
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)]"
              >
                {copiedEmail ? (
                  <>
                    <Check className="h-4 w-4 text-[var(--green)]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="mt-3 space-y-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[var(--text-3)]">
                  Subject
                </label>
                <input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-base font-medium text-[var(--foreground)] focus:border-[var(--accent)] focus:bg-white focus:outline-none sm:text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[var(--text-3)]">
                  Body
                </label>
                <textarea
                  rows={10}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm leading-relaxed text-[var(--foreground)] focus:border-[var(--accent)] focus:bg-white focus:outline-none sm:text-xs"
                />
              </div>

              <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  onClick={handleSaveFollowUpDraft}
                  disabled={saving}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3.5 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  Save Draft
                </button>

                <a
                  href={mailtoHref}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3.5 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)]"
                >
                  <Mail className="h-4 w-4" />
                  Open in Mail
                </a>

                <button
                  type="button"
                  onClick={handleLogFollowUpToTimeline}
                  disabled={saving || !emailBody.trim()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3.5 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  Log to Timeline
                </button>

                {googleStatus.connected ? (
                  <button
                    type="button"
                    onClick={openGmailSendModal}
                    disabled={saving || sendingGmail || !emailBody.trim() || !emailSubject.trim()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] disabled:opacity-50 sm:ml-auto"
                  >
                    <Send className="h-4 w-4" />
                    Send via Gmail
                  </button>
                ) : (
                  <Link
                    href="/settings"
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[#f2f4f7] sm:ml-auto"
                    title={
                      googleStatus.configured
                        ? "Connect Google account in Settings to send via Gmail"
                        : "Google OAuth is not configured on the server"
                    }
                  >
                    <Send className="h-4 w-4 text-[var(--text-3)]" />
                    {googleStatus.configured
                      ? "Connect Gmail in Settings"
                      : "Gmail not configured"}
                  </Link>
                )}
              </div>
            </div>
          </section>

          {/* Linked Email Timeline */}
          <section className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[var(--foreground)]">
                  Linked Email Timeline ({meeting.emailTimeline.length})
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-3)]">
                  Correspondence connected to this meeting
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {googleStatus.connected && (
                  <button
                    type="button"
                    onClick={handleSyncGmailTrail}
                    disabled={syncingGmail}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${syncingGmail ? "animate-spin" : ""}`}
                    />
                    {syncingGmail ? "Syncing..." : "Sync Gmail"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowLogEmail((prev) => !prev)}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[#f2f4f7]"
                >
                  <Plus className="h-4 w-4" />
                  Log Email
                </button>
              </div>
            </div>

            {showLogEmail && (
              <div className="mt-3 space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setLogDirection("inbound")}
                    className={`min-h-[44px] flex-1 rounded-md px-3 py-2 text-xs font-medium ${
                      logDirection === "inbound"
                        ? "bg-[var(--foreground)] text-white"
                        : "border border-[var(--border)] bg-white text-[var(--text-2)]"
                    }`}
                  >
                    Inbound Reply
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogDirection("outbound")}
                    className={`min-h-[44px] flex-1 rounded-md px-3 py-2 text-xs font-medium ${
                      logDirection === "outbound"
                        ? "bg-[var(--foreground)] text-white"
                        : "border border-[var(--border)] bg-white text-[var(--text-2)]"
                    }`}
                  >
                    Outbound Sent
                  </button>
                </div>

                <input
                  type="text"
                  value={logSubject}
                  onChange={(e) => setLogSubject(e.target.value)}
                  placeholder="Email subject"
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-xs"
                />
                <input
                  type="text"
                  value={logParticipants}
                  onChange={(e) => setLogParticipants(e.target.value)}
                  placeholder="Participants (comma-separated emails)"
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-xs"
                />
                <textarea
                  rows={3}
                  value={logSnippet}
                  onChange={(e) => setLogSnippet(e.target.value)}
                  placeholder="Summary or excerpt of the email..."
                  className="w-full rounded-xl border border-[var(--border)] bg-white p-2.5 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowLogEmail(false)}
                    className="min-h-[44px] rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[#eaecf0]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleAddTimelineEvent}
                    disabled={
                      saving || !logSubject.trim() || !logSnippet.trim()
                    }
                    className="min-h-[44px] rounded-full bg-[var(--foreground)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1d2939] disabled:opacity-50"
                  >
                    Add to Timeline
                  </button>
                </div>
              </div>
            )}

            {sortedTimeline.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-2)] p-5 text-center">
                <p className="text-xs text-[var(--text-3)]">
                  No emails linked yet. Log the follow-up draft above or add an
                  inbound reply.
                </p>
              </div>
            ) : (
              <ol className="relative mt-4 ml-2.5 space-y-4 border-l border-[var(--border)] pl-5">
                {sortedTimeline.map((evt) => (
                  <li key={evt.id} className="relative min-w-0">
                    <span
                      className={`absolute -left-[27px] top-1 flex h-5 w-5 items-center justify-center rounded-full border bg-white ${
                        evt.direction === "outbound"
                          ? "border-[#99d5cc] text-[var(--accent-strong)]"
                          : "border-[#b2ddff] text-[var(--blue)]"
                      }`}
                    >
                      {evt.direction === "outbound" ? (
                        <ArrowUpRight className="h-3 w-3" />
                      ) : (
                        <ArrowDownLeft className="h-3 w-3" />
                      )}
                    </span>

                    <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                              evt.direction === "outbound"
                                ? "bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                                : "bg-[var(--blue-soft)] text-[var(--blue)]"
                            }`}
                          >
                            {evt.direction} · {evt.status}
                          </span>
                          {(evt.trailDirection ||
                            (new Date(evt.sentAt).getTime() <
                            resolvedWindow.start.getTime()
                              ? "pre"
                              : "post")) && (
                            <span className="rounded bg-[#eaecf0] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                              {(evt.trailDirection ??
                                (new Date(evt.sentAt).getTime() <
                                resolvedWindow.start.getTime()
                                  ? "pre"
                                  : "post")) === "pre"
                                ? "Pre-meeting"
                                : "Post-meeting"}
                            </span>
                          )}
                          {evt.source === "gmail" && (
                            <span className="rounded bg-[var(--red-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--red)]">
                              Gmail
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-[var(--text-3)]">
                          {formatMeetingDate(evt.date || evt.sentAt)}
                        </span>
                      </div>

                      <p className="mt-1.5 break-words text-xs font-semibold text-[var(--foreground)]">
                        {evt.subject}
                      </p>
                      {evt.from && (
                        <p className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                          From: {evt.from}
                        </p>
                      )}
                      <p className="mt-1 break-words text-xs leading-relaxed text-[var(--text-2)]">
                        {evt.snippet}
                      </p>
                      {evt.participants.length > 0 && (
                        <p className="mt-1.5 truncate text-[11px] text-[var(--text-3)]">
                          {evt.participants.join(", ")}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>

      {/* Confirm Send via Gmail Modal */}
      {showGmailModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Send via Gmail"
        >
          <div
            className="fixed inset-0 bg-[#101828]/60 backdrop-blur-[2px]"
            onClick={() => !sendingGmail && setShowGmailModal(false)}
          />
          <div className="relative z-10 w-full max-w-xl rounded-2xl border border-[var(--border)] bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[var(--foreground)]">
                  Confirm Send via Gmail
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-3)]">
                  Review the exact recipient, subject, and body before sending.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !sendingGmail && setShowGmailModal(false)}
                aria-label="Close modal"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[#f2f4f7] hover:text-[var(--text-2)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
                <span className="font-semibold text-[var(--text-2)]">From: </span>
                <span className="text-[var(--foreground)]">{googleStatus.email}</span>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-[var(--text-2)]">
                  To (comma-separated emails)
                </label>
                <input
                  type="text"
                  value={gmailToInput}
                  onChange={(e) => setGmailToInput(e.target.value)}
                  placeholder="recipient@company.com, second@company.com"
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block font-semibold text-[var(--text-2)]">
                  Cc (optional)
                </label>
                <input
                  type="text"
                  value={gmailCcInput}
                  onChange={(e) => setGmailCcInput(e.target.value)}
                  placeholder="optional-cc@company.com"
                  className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none sm:text-xs"
                />
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">
                  Subject
                </p>
                <p className="mt-0.5 break-words font-semibold text-[var(--foreground)]">
                  {emailSubject}
                </p>
                <p className="mt-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">
                  Body Preview
                </p>
                <pre className="mt-1 max-h-52 overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-[var(--text-2)]">
                  {emailBody}
                </pre>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowGmailModal(false)}
                disabled={sendingGmail}
                className="min-h-[44px] rounded-xl border border-[var(--border)] bg-white px-4 py-2 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSendViaGmail}
                disabled={sendingGmail || !gmailToInput.trim()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] disabled:opacity-50"
              >
                {sendingGmail ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Sending via Gmail...</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>Confirm &amp; Send via Gmail</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
