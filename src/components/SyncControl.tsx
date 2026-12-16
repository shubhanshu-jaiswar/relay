"use client";

/**
 * Google Sync control — one shared store behind every Sync button
 * (app-shell header, Dashboard, Calendar) so they never double-sync.
 * Manual sync: spinner + toast with counts. Auto-sync: on load when
 * the last sync is >15 min old, then every 15 min while the tab is
 * open; quiet unless new meetings land. After a sync we dispatch
 * "relay:sync-complete"; AppShell answers with router.refresh() so
 * new calendar events appear without a full reload.
 */
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { CheckCircle2, RefreshCw, TriangleAlert, X } from "lucide-react";

const AUTO_SYNC_MS = 15 * 60_000;

interface SyncSummary {
  calendarEventsFetched: number;
  meetingsCreated: number;
  meetingsUpdated: number;
  gmailMessagesAdded: number;
  syncedAt: string;
}

interface Toast {
  id: number;
  kind: "success" | "error";
  message: string;
}

interface SyncState {
  statusLoaded: boolean;
  configured: boolean;
  connected: boolean;
  lastSyncAt: string | null;
  syncing: boolean;
  toast: Toast | null;
}

const INITIAL_STATE: SyncState = {
  statusLoaded: false,
  configured: false,
  connected: false,
  lastSyncAt: null,
  syncing: false,
  toast: null,
};
let state: SyncState = INITIAL_STATE;
const listeners = new Set<() => void>();
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

function useSyncState() {
  // Server snapshot must be the pristine initial state: returning the
  // live (already-fetched) state made SSR HTML differ from hydration.
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL_STATE
  );
}

function showToast(kind: Toast["kind"], message: string) {
  if (toastTimer) clearTimeout(toastTimer);
  setState({ toast: { id: Date.now(), kind, message } });
  toastTimer = setTimeout(() => setState({ toast: null }), 8_000);
}

async function fetchStatus(): Promise<void> {
  try {
    const res = await fetch("/api/google/status", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      configured?: boolean;
      connected?: boolean;
      lastSyncAt?: string;
    };
    setState({
      statusLoaded: true,
      configured: Boolean(data.configured),
      connected: Boolean(data.connected),
      lastSyncAt: data.lastSyncAt ?? state.lastSyncAt,
    });
  } catch {
    // transient; next auto-sync check retries
  }
}

export async function runGoogleSync(source: "manual" | "auto"): Promise<void> {
  if (state.syncing) return;
  setState({ syncing: true }); // synchronous: double-click cannot double-sync
  try {
  if (!state.statusLoaded) await fetchStatus();
  if (!state.connected) {
    if (source === "manual")
      showToast("error", state.statusLoaded ? "Google is not connected. Connect it in Settings first." : "Could not check Google connection. Check your network and retry.");
    return;
  }
  try {
    const res = await fetch("/api/google/sync", { method: "POST" });
    const data = (await res.json().catch(() => ({}))) as {
      summary?: SyncSummary;
      status?: { lastSyncAt?: string };
      error?: string;
    };
    if (!res.ok || !data.summary) {
      throw new Error(data.error || "Google sync failed. Please retry.");
    }
    const s = data.summary;
    setState({ lastSyncAt: data.status?.lastSyncAt ?? s.syncedAt });
    window.dispatchEvent(new CustomEvent("relay:sync-complete"));
    window.dispatchEvent(new CustomEvent("crm:refresh"));
    if (source === "manual") {
      showToast(
        "success",
        `Synced · ${s.calendarEventsFetched} events fetched, ${s.meetingsCreated} new meeting${s.meetingsCreated === 1 ? "" : "s"}, ${s.meetingsUpdated} updated, ${s.gmailMessagesAdded} Gmail linked.`
      );
    } else if (s.meetingsCreated > 0) {
      showToast(
        "success",
        `${s.meetingsCreated} new meeting${s.meetingsCreated === 1 ? "" : "s"} synced from Google Calendar.`
      );
    }
  } catch (err) {
    if (source === "manual") {
      showToast(
        "error",
        err instanceof Error ? err.message : "Google sync failed. Please retry."
      );
    }
  } finally {
    setState({ syncing: false });
  }
  } finally {
    setState({ syncing: false });
  }
}

function isStale(lastSyncAt: string | null): boolean {
  if (!lastSyncAt) return true;
  const t = new Date(lastSyncAt).getTime();
  return !Number.isFinite(t) || Date.now() - t > AUTO_SYNC_MS;
}

/** Mount once (AppShell): status load, stale-on-load + 15-min auto-sync, toast. */
export function SyncManager() {
  const { toast } = useSyncState();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await fetchStatus();
      if (!cancelled && state.connected && isStale(state.lastSyncAt)) {
        void runGoogleSync("auto");
      }
    })();
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      if (state.connected && isStale(state.lastSyncAt)) {
        void runGoogleSync("auto");
      }
    };
    const interval = setInterval(tick, AUTO_SYNC_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  if (!toast) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pb-safe fixed inset-x-4 bottom-20 z-[60] mx-auto flex max-w-md items-start gap-2.5 rounded-2xl bg-[var(--foreground)] px-4 py-3 text-sm font-medium text-white shadow-[var(--shadow-lg)] lg:bottom-6"
    >
      {toast.kind === "success" ? (
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
      ) : (
        <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
      )}
      <p className="min-w-0 flex-1 leading-snug">{toast.message}</p>
      {toast.kind === "error" && (
        <button
          type="button"
          onClick={() => void runGoogleSync("manual")}
          className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-[13px] font-semibold hover:bg-white/25"
        >
          Retry
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => setState({ toast: null })}
        className="shrink-0 rounded-full p-0.5 text-white/70 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

function relativeSyncLabel(lastSyncAt: string | null, now: number): string {
  if (!lastSyncAt) return "Not synced yet";
  const diff = now - new Date(lastSyncAt).getTime();
  if (!Number.isFinite(diff)) return "Not synced yet";
  if (diff < 60_000) return "Synced just now";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `Synced ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Synced ${hours}h ago`;
  return `Synced ${Math.floor(hours / 24)}d ago`;
}

export function SyncButton({
  variant = "header",
}: {
  variant?: "header" | "prominent";
}) {
  const { statusLoaded, connected, lastSyncAt, syncing } = useSyncState();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!state.statusLoaded) void fetchStatus();
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  if (statusLoaded && !connected) {
    return (
      <Link
        href="/settings"
        title="Connect Google Calendar & Gmail in Settings"
        className={
          variant === "prominent"
            ? "btn btn-accent !min-h-[44px]"
            : "btn btn-soft !min-h-[44px] !px-3.5"
        }
      >
        <RefreshCw className="h-[18px] w-[18px]" />
        <span className={variant === "header" ? "hidden md:inline" : ""}>
          Connect Google
        </span>
      </Link>
    );
  }

  const label = syncing ? "Syncing…" : "Sync";
  const sub = syncing
    ? "Fetching calendar & Gmail"
    : relativeSyncLabel(lastSyncAt, now);

  if (variant === "prominent") {
    return (
      <button
        type="button"
        onClick={() => void runGoogleSync("manual")}
        disabled={syncing}
        aria-label={`Sync Google Calendar and Gmail. ${sub}`}
        title={`Sync Google Calendar & Gmail · ${sub}`}
        className="btn btn-accent !min-h-[44px] disabled:opacity-70"
      >
        <RefreshCw
          className={`h-[18px] w-[18px] ${syncing ? "animate-spin" : ""}`}
        />
        <span className="flex flex-col items-start leading-tight">
          <span>{label}</span>
          <span className="text-[11px] font-medium opacity-85">{sub}</span>
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void runGoogleSync("manual")}
      disabled={syncing}
      aria-label={`Sync Google Calendar and Gmail. ${sub}`}
      title={`Sync Google Calendar & Gmail · ${sub}`}
      className="btn btn-soft !min-h-[44px] !px-3.5 disabled:opacity-70"
    >
      <RefreshCw
        className={`h-[18px] w-[18px] ${syncing ? "animate-spin" : ""}`}
      />
      <span className="hidden md:inline">{label}</span>
      <span className="hidden text-[11px] font-medium opacity-80 xl:inline">
        {sub.replace(/^Synced /, "")}
      </span>
    </button>
  );
}
