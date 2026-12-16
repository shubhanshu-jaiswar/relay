"use client";

/**
 * "Show daily standups" toggle — Daily Wrap Up and daily standup
 * Daily Stand Up are hidden by default; this chip brings them back.
 * Choice persists in localStorage and stays in sync across views
 * (dashboard, calendar) via a window event.
 */
import { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

const STORAGE_KEY = "relay:show-daily-standups";
const CHANGE_EVENT = "relay:show-daily-standups-changed";

export function useShowDailyStandups(): [boolean, (next: boolean) => void] {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const read = () => {
      try {
        setShow(window.localStorage.getItem(STORAGE_KEY) === "1");
      } catch {
        setShow(false);
      }
    };
    read();
    window.addEventListener(CHANGE_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(CHANGE_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);

  const update = useCallback((next: boolean) => {
    setShow(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      // storage unavailable — toggle still works for this session
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return [show, update];
}

export function StandupToggle({
  show,
  onChange,
  hiddenCount,
  className = "",
}: {
  show: boolean;
  onChange: (next: boolean) => void;
  hiddenCount?: number;
  className?: string;
}) {
  const Icon = show ? Eye : EyeOff;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={show}
      aria-label="Show daily standups"
      title={
        show
          ? "Daily Wrap Up and POD standups are shown"
          : "Daily Wrap Up and POD standups are hidden"
      }
      onClick={() => onChange(!show)}
      className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold ring-1 ring-inset transition ${
        show
          ? "bg-[var(--accent-soft)] text-[var(--accent-strong)] ring-[var(--accent)]/30 hover:bg-[var(--accent-soft)]"
          : "bg-white text-[var(--text-2)] ring-[var(--border)] hover:bg-[var(--surface-2)] hover:text-[var(--foreground)]"
      } ${className}`}
    >
      <Icon className="h-4 w-4" />
      Show daily standups
      {!show && typeof hiddenCount === "number" && hiddenCount > 0 && (
        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[var(--text-2)]">
          {hiddenCount} hidden
        </span>
      )}
      <span
        aria-hidden
        className={`relative h-5 w-9 rounded-full transition ${
          show ? "bg-[var(--accent)]" : "bg-slate-200"
        }`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${
            show ? "left-[18px]" : "left-0.5"
          }`}
        />
      </span>
    </button>
  );
}
