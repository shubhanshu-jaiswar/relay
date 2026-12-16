"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Link2,
  Unlink,
  Calendar,
  Mail,
  Sparkles,
  Clock,
  ShieldCheck,
  Bot,
  ArrowUpRight,
  Copy,
  Puzzle,
} from "lucide-react";
import type { AgentActivity, AgentActivityStatus } from "@/lib/activity";
import { formatMeetingDate } from "@/lib/format";
import type { GoogleConnectionStatus } from "@/lib/settings";

interface AiProviderStatus {
  id: string;
  label: string;
  model: string;
  envKey: string;
  configured: boolean;
}

interface SyncResultSummary {
  calendarEventsFetched: number;
  meetingsCreated: number;
  meetingsUpdated: number;
  gmailMeetingsScanned: number;
  gmailMessagesAdded: number;
  syncedAt: string;
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return "just now";
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

function getActionBadgeLabel(action: string): string {
  switch (action) {
    case "create_meeting":
      return "Created meeting";
    case "update_meeting":
      return "Updated meeting";
    case "delete_meeting":
      return "Deleted meeting";
    case "summarise_meeting":
      return "Summarised";
    case "add_action":
      return "Added action";
    case "update_action":
      return "Updated action";
    case "complete_action":
      return "Completed action";
    case "sync_google":
      return "Google sync";
    default:
      return action;
  }
}

export function SettingsClient({
  initialGoogleStatus,
  aiProviders,
  initialActivityStatus,
}: {
  initialGoogleStatus: GoogleConnectionStatus;
  aiProviders: AiProviderStatus[];
  initialActivityStatus: AgentActivityStatus;
}) {
  const searchParams = useSearchParams();
  const googleParam = searchParams.get("google");
  const googleErrorParam = searchParams.get("google_error");

  const [googleStatus, setGoogleStatus] =
    useState<GoogleConnectionStatus>(initialGoogleStatus);
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [error, setError] = useState<string | null>(googleErrorParam);
  const [notice, setNotice] = useState<string | null>(
    googleParam === "connected"
      ? "Google account connected successfully."
      : null
  );
  const [lastSyncResult, setLastSyncResult] =
    useState<SyncResultSummary | null>(null);

  const [activities, setActivities] = useState<AgentActivity[]>(
    initialActivityStatus.activities
  );
  const [agentActiveRecently, setAgentActiveRecently] = useState<boolean>(
    initialActivityStatus.agentActiveRecently
  );
  const [refreshingActivity, setRefreshingActivity] = useState(false);
  const [copyingToken, setCopyingToken] = useState(false);
  const [tokenCopied, setTokenCopied] = useState(false);

  async function handleCopyExtensionToken() {
    setCopyingToken(true);
    setTokenCopied(false);
    setError(null);
    try {
      const res = await fetch("/api/settings/extension-token", {
        method: "POST",
        cache: "no-store",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.token) {
        throw new Error(data.error || "Could not fetch the extension token.");
      }
      await navigator.clipboard.writeText(data.token);
      setTokenCopied(true);
      setNotice(
        "Extension token copied. Paste it in the Relay extension Settings, then Test connection."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Copy failed. Allow clipboard access and try again."
      );
    } finally {
      setCopyingToken(false);
    }
  }

  const refreshActivityFeed = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshingActivity(true);
    try {
      const res = await fetch("/api/activity?limit=50", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        activities?: AgentActivity[];
        agentActiveRecently?: boolean;
      };
      if (data.ok && Array.isArray(data.activities)) {
        setActivities(data.activities);
        setAgentActiveRecently(Boolean(data.agentActiveRecently));
      }
    } catch {
      // ignore transient refresh failure
    } finally {
      if (showSpinner) setRefreshingActivity(false);
    }
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshActivityFeed(false);
      }
    }, 10_000);

    function handleVisibility() {
      if (document.visibilityState === "visible") {
        void refreshActivityFeed(false);
      }
    }
    function handleCrmRefresh() {
      void refreshActivityFeed(false);
    }

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("crm:refresh", handleCrmRefresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("crm:refresh", handleCrmRefresh);
    };
  }, [refreshActivityFeed]);

  async function handleSyncNow() {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/google/sync", { method: "POST" });
      const data = (await res.json()) as {
        ok?: boolean;
        summary?: SyncResultSummary;
        status?: GoogleConnectionStatus;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Google sync failed.");
      }
      if (data.status) setGoogleStatus(data.status);
      if (data.summary) setLastSyncResult(data.summary);
      setNotice(
        data.status?.lastSyncSummary ||
          "Google Calendar and Gmail trail synced."
      );
      void refreshActivityFeed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleDisconnect() {
    setDisconnecting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/google/disconnect", { method: "POST" });
      const data = (await res.json()) as {
        ok?: boolean;
        status?: GoogleConnectionStatus;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to disconnect Google account.");
      }
      if (data.status) {
        setGoogleStatus(data.status);
      } else {
        setGoogleStatus({ configured: googleStatus.configured, connected: false });
      }
      setConfirmDisconnect(false);
      setLastSyncResult(null);
      setNotice("Google account disconnected.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Disconnect failed.");
    } finally {
      setDisconnecting(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#fecdca] bg-[var(--red-soft)] px-4 py-3 text-sm text-[var(--red)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#a6f4c5] bg-[var(--green-soft)] px-4 py-3 text-sm text-[var(--green)]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{notice}</span>
        </div>
      )}

      {/* Google connection section */}
      <section className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[var(--shadow-xs)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold text-[var(--foreground)]">
                Google connection
              </h2>
              {!googleStatus.configured ? (
                <span className="inline-flex items-center rounded-full bg-[var(--amber-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--amber)] ring-1 ring-inset ring-amber-600/20">
                  Not configured
                </span>
              ) : googleStatus.connected ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--green-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--green)] ring-1 ring-inset ring-[#a6f4c5]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--green)]" />
                  Connected
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-[#f2f4f7] px-2.5 py-0.5 text-xs font-medium text-[var(--text-2)] ring-1 ring-inset ring-slate-500/20">
                  Not connected
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              Sync Google Calendar events (past 30 to next 60 days), link Gmail
              correspondence to meetings, and send follow-up emails via Gmail.
            </p>
          </div>
        </div>

        {!googleStatus.configured ? (
          <div className="mt-4 rounded-xl border border-[#fedf89]/80 bg-[var(--amber-soft)]/70 p-4 text-xs leading-relaxed text-amber-950">
            <p className="font-semibold">Google OAuth is not configured</p>
            <p className="mt-1 text-amber-900">
              Set <code className="rounded bg-[var(--amber-soft)] px-1 py-0.5 font-mono">GOOGLE_CLIENT_ID</code> and{" "}
              <code className="rounded bg-[var(--amber-soft)] px-1 py-0.5 font-mono">GOOGLE_CLIENT_SECRET</code> in your server environment to enable Google Calendar and Gmail sync. All other CRM features continue to work normally.
            </p>
          </div>
        ) : googleStatus.connected ? (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">
                  Connected Account
                </p>
                <p className="mt-1 flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                  <Mail className="h-4 w-4 text-[var(--accent-strong)]" />
                  <span className="truncate">{googleStatus.email}</span>
                </p>
                {googleStatus.connectedAt && (
                  <p className="mt-1 text-[11px] text-[var(--text-3)]">
                    Connected {formatMeetingDate(googleStatus.connectedAt)}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">
                  Last Sync
                </p>
                <p className="mt-1 flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                  <Clock className="h-4 w-4 text-[var(--text-3)]" />
                  <span>
                    {googleStatus.lastSyncAt
                      ? formatMeetingDate(googleStatus.lastSyncAt)
                      : "Never synced"}
                  </span>
                </p>
                {googleStatus.lastSyncSummary && (
                  <p className="mt-1 text-[11px] text-[var(--text-2)]">
                    {googleStatus.lastSyncSummary}
                  </p>
                )}
              </div>
            </div>

            {lastSyncResult && (
              <div className="rounded-xl border border-teal-200 bg-[var(--accent-soft)]/60 px-4 py-3 text-xs text-teal-950">
                <p className="font-semibold">Latest Sync Breakdown</p>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-teal-800">
                  <span>
                    Calendar events fetched: {lastSyncResult.calendarEventsFetched}
                  </span>
                  <span>New scheduled meetings: {lastSyncResult.meetingsCreated}</span>
                  <span>Meetings updated: {lastSyncResult.meetingsUpdated}</span>
                  <span>
                    Gmail messages linked: {lastSyncResult.gmailMessagesAdded}
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleSyncNow}
                disabled={syncing || disconnecting}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--foreground)] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d2939] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                />
                <span>{syncing ? "Syncing Calendar & Gmail..." : "Sync now"}</span>
              </button>

              {!confirmDisconnect ? (
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(true)}
                  disabled={syncing || disconnecting}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border)] bg-white px-4 py-2 text-xs font-medium text-[var(--text-2)] hover:border-[#fecdca] hover:bg-[var(--red-soft)] hover:text-[var(--red)] disabled:opacity-50"
                >
                  <Unlink className="h-4 w-4" />
                  <span>Disconnect</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#fecdca] bg-[var(--red-soft)] px-3 py-1.5">
                  <span className="text-xs font-medium text-[var(--red)]">
                    Disconnect {googleStatus.email}?
                  </span>
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    disabled={disconnecting}
                    className="min-h-[34px] rounded-md bg-[var(--red)] px-3 text-xs font-semibold text-white hover:bg-[#b42318] disabled:opacity-50"
                  >
                    {disconnecting ? "Disconnecting..." : "Confirm"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(false)}
                    className="min-h-[34px] rounded-md px-2.5 text-xs text-[var(--text-2)] hover:bg-white"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs">
                <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-strong)]" />
                <div>
                  <p className="font-semibold text-[var(--foreground)]">
                    Google Calendar (Read-only)
                  </p>
                  <p className="mt-0.5 text-[var(--text-3)]">
                    Imports events (-30d to +60d) with attendees, location, agenda,
                    and Meet links.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-strong)]" />
                <div>
                  <p className="font-semibold text-[var(--foreground)]">
                    Gmail Read &amp; Send
                  </p>
                  <p className="mt-0.5 text-[var(--text-3)]">
                    Links pre/post meeting emails to the trail and sends approved
                    follow-up drafts.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--green)]" />
                Offline refresh token is stored securely server-side and never
                sent to the browser.
              </p>
              <a
                href="/api/google/connect"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--foreground)] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d2939]"
              >
                <Link2 className="h-4 w-4" />
                <span>Connect Google Account</span>
              </a>
            </div>
          </div>
        )}
      </section>

      {/* Relay Meet extension */}
      <section className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[var(--shadow-xs)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Puzzle className="h-4 w-4 text-[var(--accent-strong)]" />
              <h2 className="text-base font-semibold text-[var(--foreground)]">
                Relay Meet extension
              </h2>
            </div>
            <p className="mt-1 max-w-xl text-xs text-[var(--text-3)]">
              Copy the extension token here, then paste it once in the
              extension Settings with Relay URL{" "}
              <span className="font-mono">https://your-relay.vercel.app</span>{" "}
              and tap Test connection. The token is shown to no one else and
              never appears on this page.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyExtensionToken()}
            disabled={copyingToken}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {tokenCopied ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            <span>
              {copyingToken
                ? "Copying..."
                : tokenCopied
                  ? "Token copied"
                  : "Copy extension token"}
            </span>
          </button>
        </div>
      </section>

      {/* AI Summarisation Chain status */}
      <section className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[var(--shadow-xs)] sm:p-6">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--accent-strong)]" />
          <h2 className="text-base font-semibold text-[var(--foreground)]">
            AI Summarisation Router
          </h2>
        </div>
        <p className="mt-1 text-xs text-[var(--text-3)]">
          Antigravity worker remains primary. If a job stays pending for more
          than 3 minutes or you trigger fallback manually, the server walks this
          provider chain in order (skipping unconfigured keys).
        </p>

        <div className="mt-4 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-2)]/60 px-4 py-3 text-xs">
            <div>
              <p className="font-semibold text-[var(--foreground)]">
                1. Antigravity Worker (Primary)
              </p>
              <p className="text-[11px] text-[var(--text-3)]">
                External VM worker via ntfy trigger &amp; /api/jobs/pending
              </p>
            </div>
            <span className="rounded-full bg-[var(--blue-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--blue)] ring-1 ring-inset ring-sky-600/20">
              Primary Flow
            </span>
          </div>

          {aiProviders.map((provider, idx) => (
            <div
              key={provider.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
            >
              <div>
                <p className="font-semibold text-[var(--foreground)]">
                  {idx + 2}. {provider.label}
                </p>
                <p className="font-mono text-[11px] text-[var(--text-3)]">
                  {provider.model} ({provider.envKey})
                </p>
              </div>
              {provider.configured ? (
                <span className="rounded-full bg-[var(--green-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--green)] ring-1 ring-inset ring-[#a6f4c5]">
                  Configured
                </span>
              ) : (
                <span className="rounded-full bg-[#f2f4f7] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                  Skipped (key unset)
                </span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Agent Activity Feed */}
      <section
        id="agent-activity"
        className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[var(--shadow-xs)] sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Bot className="h-4 w-4 text-[var(--accent-strong)]" />
              <h2 className="text-base font-semibold text-[var(--foreground)]">
                Agent activity
              </h2>
              {agentActiveRecently ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--green-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--green)] ring-1 ring-inset ring-[#a6f4c5]">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--green)]" />
                  Live (last 5m)
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-[#f2f4f7] px-2.5 py-0.5 text-xs font-medium text-[var(--text-2)]">
                  Auto-refreshing
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              Live log of programmatic changes by your agent, sync runs, and AI
              summarisation events.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshActivityFeed(true)}
            disabled={refreshingActivity}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-white px-3 py-1.5 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshingActivity ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>
        </div>

        {activities.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-2)]/70 px-4 py-8 text-center">
            <p className="text-xs font-medium text-[var(--text-2)]">
              No agent activity recorded yet
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-3)]">
              API mutations via <code className="font-mono">/api/agent/*</code>,
              Google syncs, and AI summaries will appear here in real time.
            </p>
          </div>
        ) : (
          <div className="mt-4 max-h-[420px] divide-y divide-[var(--border)] overflow-y-auto rounded-xl border border-[var(--border)]">
            {activities.map((item) => {
              const actorTone =
                item.actor === "owner" || item.actor === "user"
                  ? "bg-[#f2f4f7] text-[var(--text-2)] ring-slate-500/20"
                  : item.actor === "system"
                  ? "bg-[var(--blue-soft)] text-[var(--blue)] ring-sky-600/20"
                  : "bg-[var(--green-soft)] text-[var(--green)] ring-[#a6f4c5]";

              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-1.5 px-4 py-3 text-xs sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ring-1 ring-inset ${actorTone}`}
                      >
                        {item.actor}
                      </span>
                      <span className="inline-flex items-center rounded-md bg-[#f2f4f7] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                        {getActionBadgeLabel(item.action)}
                      </span>
                      {item.meetingId && item.action !== "delete_meeting" && (
                        <Link
                          href={`/meetings/${item.meetingId}`}
                          className="inline-flex items-center gap-0.5 font-mono text-[11px] text-[var(--accent-strong)] hover:underline"
                        >
                          <span>{item.meetingId}</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      )}
                    </div>
                    <p className="break-words text-xs text-[var(--text-2)]">
                      {item.detail || item.action}
                    </p>
                  </div>
                  <div className="shrink-0 text-[11px] text-[var(--text-3)] sm:text-right">
                    <p className="font-medium text-[var(--text-2)]">
                      {formatRelativeTime(item.ts)}
                    </p>
                    <p>{formatMeetingDate(item.ts)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
