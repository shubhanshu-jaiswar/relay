"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, X, WifiOff } from "lucide-react";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

const DISMISS_STORAGE_KEY = "meetcrm_install_dismissed_at";
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot() {
  return typeof navigator !== "undefined" ? navigator.onLine : true;
}

function subscribeMediaStandalone(callback: () => void) {
  const mql = window.matchMedia("(display-mode: standalone)");
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getStandaloneSnapshot() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

function noopSubscribe() {
  return () => {};
}

function getIOSSnapshot() {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !(window as Window & { MSStream?: unknown }).MSStream
  );
}

function readDismissedSnapshot() {
  if (typeof window === "undefined") return true;
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch(() => {
        // Non-fatal if SW registration fails in restricted contexts
      });
  }, []);

  return null;
}

export function clearServiceWorkerUserCache() {
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    navigator.serviceWorker.controller?.postMessage({
      type: "CLEAR_USER_CACHE",
    });
  }
}

export function useInstallPromptState() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installedOverride, setInstalledOverride] = useState(false);
  const [dismissedOverride, setDismissedOverride] = useState<boolean | null>(
    null
  );

  const isStandaloneMedia = useSyncExternalStore(
    subscribeMediaStandalone,
    getStandaloneSnapshot,
    () => false
  );
  const isIOS = useSyncExternalStore(
    noopSubscribe,
    getIOSSnapshot,
    () => false
  );
  const storedDismissed = useSyncExternalStore(
    noopSubscribe,
    readDismissedSnapshot,
    () => true
  );

  const isStandalone = isStandaloneMedia || installedOverride;
  const dismissed = dismissedOverride ?? storedDismissed;

  useEffect(() => {
    function handleBeforeInstallPrompt(e: Event) {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    }

    function handleAppInstalled() {
      setDeferredPrompt(null);
      setInstalledOverride(true);
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  async function triggerInstall() {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }

  function dismissBanner() {
    setDismissedOverride(true);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  }

  return {
    canPromptInstall: Boolean(deferredPrompt) && !isStandalone,
    showIOSHint: isIOS && !isStandalone && !deferredPrompt,
    isStandalone,
    dismissed,
    triggerInstall,
    dismissBanner,
  };
}

export function PwaBanners({
  canPromptInstall,
  showIOSHint,
  dismissed,
  onInstall,
  onDismiss,
}: {
  canPromptInstall: boolean;
  showIOSHint: boolean;
  dismissed: boolean;
  onInstall: () => void;
  onDismiss: () => void;
}) {
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    () => true
  );

  const showInstallBanner = !dismissed && (canPromptInstall || showIOSHint);

  return (
    <>
      {!isOnline && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900">
          <div className="mx-auto flex max-w-7xl items-center gap-2">
            <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>
              You are offline. Viewing cached shell — reconnect to sync or
              record new meetings.
            </span>
          </div>
        </div>
      )}

      {showInstallBanner && (
        <div className="border-b border-teal-800/30 bg-slate-900 px-3 py-2.5 text-white sm:px-6">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white">
                <Download className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">
                  Install Relay app
                </p>
                {canPromptInstall ? (
                  <p className="truncate text-[11px] text-slate-300">
                    One-tap recording &amp; calendar right from your home screen
                  </p>
                ) : (
                  <p className="flex items-center gap-1 text-[11px] text-slate-300">
                    <span>Tap</span>
                    <Share className="inline h-3 w-3 text-teal-400" />
                    <span>Share then &ldquo;Add to Home Screen&rdquo;</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {canPromptInstall && (
                <button
                  type="button"
                  onClick={onInstall}
                  className="tap-haptic min-h-[36px] rounded-lg bg-teal-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-teal-400"
                >
                  Install
                </button>
              )}
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss install banner"
                className="tap-haptic flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
