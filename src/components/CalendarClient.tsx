"use client";

/**
 * Google Calendar-style calendar: week/day/month, readable solid event
 * blocks, event popover, click-slot create modal, Meet Join / Join & Record.
 * Data source unchanged (meetings prop + 30s poll of /api/meetings).
 */
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, Calendar as CalendarIcon, ChevronDown, ChevronLeft,
  ChevronRight, Circle, Clock, Edit3, MapPin, Mic, Plus, Search,
  Settings, Trash2, Users, Video, X,
} from "lucide-react";
import type { Meeting, MeetingStatus } from "@/lib/types";
import { formatTimeOnly, formatTimeRange, getStatusLabel, resolveMeetingWindow, toLocalDateKey, istDateKey, istTodayKey } from "@/lib/format";
import { MeetingTrailDrawer } from "./MeetingTrailDrawer";
import { MeetButtons, isValidMeetLink } from "./MeetButtons";
import { RatingBadge, useTrails } from "./TrailsPanel";
import { StandupToggle, useShowDailyStandups } from "./StandupToggle";
import { SyncButton } from "./SyncControl";
import { countHiddenSeries, visibleMeetings } from "@/lib/hidden-series";

type View = "day" | "week" | "month";
const HOUR_H = 56;
const HOURS = Array.from({ length: 24 }, (_, i) => i);
/* Pastel blocks + saturated accent (Clay/Apple) — readable at any height */
const COLORS: Record<MeetingStatus, { bg: string; text: string; dot: string; ring: string }> = {
  scheduled: { bg: "#eff4ff", text: "#1849a9", dot: "#1570ef", ring: "rgba(21,112,239,.28)" },
  completed: { bg: "#ecfdf3", text: "#05603a", dot: "#12b76a", ring: "rgba(18,183,106,.30)" },
  pending_summary: { bg: "#fffaeb", text: "#93370d", dot: "#f79009", ring: "rgba(247,144,9,.32)" },
  processing: { bg: "#f4f3ff", text: "#53389e", dot: "#7a5af8", ring: "rgba(122,90,248,.30)" },
  draft: { bg: "#f2f4f7", text: "#344054", dot: "#98a2b3", ring: "rgba(152,162,179,.35)" },
};
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
function startOfWeek(d: Date) { const x = startOfDay(d); const day = x.getDay(); return addDays(x, day === 0 ? -6 : 1 - day); }
const hourLabel = (h: number) => h === 0 ? "" : h < 12 ? `${h} AM` : h === 12 ? "12 PM" : `${h - 12} PM`;

interface Pos { m: Meeting; s: number; e: number; col: number; cols: number }
function layout(day: Meeting[]): Pos[] {
  const items = day.map((m) => { const w = resolveMeetingWindow(m); const s = w.start.getHours() * 60 + w.start.getMinutes(); return { m, s, e: Math.min(1440, Math.max(s + 30, s + w.durationMinutes)) }; })
    .sort((a, b) => a.s - b.s || a.e - b.e);
  const out: Pos[] = []; let cluster: typeof items = []; let end = -1;
  const flush = () => { const ends: number[] = []; const placed = cluster.map((ev) => { let c = ends.findIndex((t) => t <= ev.s); if (c < 0) { c = ends.length; ends.push(ev.e); } else ends[c] = ev.e; return { ...ev, col: c }; }); placed.forEach((p) => out.push({ ...p, cols: Math.max(1, ends.length) })); cluster = []; end = -1; };
  for (const ev of items) { if (!cluster.length || ev.s < end) { cluster.push(ev); end = Math.max(end, ev.e); } else { flush(); cluster.push(ev); end = ev.e; } }
  flush(); return out;
}

interface Draft { id?: string; title: string; date: string; time: string; duration: number; attendees: string; meetLink: string; agenda: string }

export function CalendarClient({ initialMeetings }: { initialMeetings: Meeting[] }) {
  const [polled, setPolled] = useState<{ base: Meeting[]; meetings: Meeting[] } | null>(null);
  const meetings = polled && polled.base === initialMeetings ? polled.meetings : initialMeetings;
  const [view, setView] = useState<View>("week");
  const [cursor, setCursor] = useState<Date>(() => { const [y,m,d] = istTodayKey().split('-').map(Number); return new Date(y, m-1, d); });
  const [query, setQuery] = useState("");
  const [popoverId, setPopoverId] = useState<string | null>(null);
  const { data: trails } = useTrails();
  const [showStandups, setShowStandups] = useShowDailyStandups();
  const hiddenCount = useMemo(() => countHiddenSeries(meetings), [meetings]);
  const shownMeetings = useMemo(() => visibleMeetings(meetings, showStandups), [meetings, showStandups]);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const todayKey = istTodayKey();

  useEffect(() => {
    let last = Date.now();
    const refresh = async () => { try { const r = await fetch("/api/meetings", { cache: "no-store" }); if (!r.ok) return; const d = await r.json() as { meetings?: Meeting[] }; if (Array.isArray(d.meetings)) { setPolled({ base: initialMeetings, meetings: d.meetings }); last = Date.now(); } } catch { /* offline */ } };
    const iv = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 30_000);
    const vis = () => { if (document.visibilityState === "visible" && Date.now() - last >= 30_000) void refresh(); };
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("crm:refresh", refresh);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", vis); window.removeEventListener("crm:refresh", refresh); };
  }, [initialMeetings]);

  useEffect(() => {
    if ((view === "week" || view === "day") && scrollRef.current) {
      const target = 8; // working hours, never midnight
      scrollRef.current.scrollTop = target * HOUR_H;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const filtered = useMemo(() => query.trim() ? shownMeetings.filter((m) => (m.title + " " + m.attendees.map((a) => a.name).join(" ")).toLowerCase().includes(query.trim().toLowerCase())) : shownMeetings, [shownMeetings, query]);
  const byDay = useMemo(() => { const map = new Map<string, Meeting[]>(); for (const m of filtered) { const k = istDateKey(resolveMeetingWindow(m).start); map.set(k, [...(map.get(k) ?? []), m]); } for (const v of map.values()) v.sort((a, b) => resolveMeetingWindow(a).start.getTime() - resolveMeetingWindow(b).start.getTime()); return map; }, [filtered]);
  const todays = useMemo(() => shownMeetings.filter((m) => istDateKey(resolveMeetingWindow(m).start) === todayKey).sort((a, b) => resolveMeetingWindow(a).start.getTime() - resolveMeetingWindow(b).start.getTime()), [shownMeetings, todayKey]);
  const overdue = useMemo(() => shownMeetings.flatMap((m) => m.actionItems.filter((i) => !i.completed && /^\d{4}-\d{2}-\d{2}$/.test(i.dueDate) && i.dueDate < todayKey).map((i) => ({ m, i }))).sort((a, b) => a.i.dueDate.localeCompare(b.i.dueDate)), [shownMeetings, todayKey]);
  const popover = meetings.find((m) => m.id === popoverId) ?? null;
  const drawer = meetings.find((m) => m.id === drawerId) ?? null;
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(cursor), i)), [cursor]);
  const monthDays = useMemo(() => { const s = startOfWeek(new Date(cursor.getFullYear(), cursor.getMonth(), 1)); return Array.from({ length: 42 }, (_, i) => addDays(s, i)); }, [cursor]);
  const title = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(cursor);
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();

  function step(dir: -1 | 1) { setCursor((p) => view === "day" ? addDays(p, dir) : view === "week" ? addDays(p, dir * 7) : new Date(p.getFullYear(), p.getMonth() + dir, 1)); }
  function upsert(m: Meeting) { setPolled({ base: initialMeetings, meetings: meetings.some((x) => x.id === m.id) ? meetings.map((x) => x.id === m.id ? m : x) : [...meetings, m] }); }
  function openCreate(date: Date, hour = 9) { setFormError(null); setDraft({ title: "", date: toLocalDateKey(date), time: `${String(hour).padStart(2, "0")}:00`, duration: 30, attendees: "", meetLink: "", agenda: "" }); }
  function openEdit(m: Meeting) { const w = resolveMeetingWindow(m); setFormError(null); setDraft({ id: m.id, title: m.title, date: toLocalDateKey(w.start), time: `${String(w.start.getHours()).padStart(2, "0")}:${String(w.start.getMinutes()).padStart(2, "0")}`, duration: w.durationMinutes, attendees: m.attendees.map((a) => a.name).join(", "), meetLink: m.meetLink ?? "", agenda: m.agenda ?? "" }); setPopoverId(null); }

  async function saveDraft() {
    if (!draft) return;
    if (!draft.title.trim()) { setFormError("Add a title."); return; }
    if (draft.meetLink.trim() && !isValidMeetLink(draft.meetLink)) { setFormError("Meet link must look like https://meet.google.com/abc-defg-hij"); return; }
    setSaving(true); setFormError(null);
    try {
      const startsAt = new Date(`${draft.date}T${draft.time}:00`).toISOString();
      const endsAt = new Date(new Date(startsAt).getTime() + draft.duration * 60000).toISOString();
      const original = draft.id ? meetings.find((m) => m.id === draft.id)?.attendees ?? [] : [];
      const attendees = draft.attendees.split(",").map((s) => s.trim()).filter(Boolean)
        .map((name) => original.find((a) => a.name.toLowerCase() === name.toLowerCase()) ?? { name });
      const body = draft.id
        ? { title: draft.title.trim(), startsAt, endsAt, durationMinutes: draft.duration, attendees, meetLink: draft.meetLink.trim(), agenda: draft.agenda.trim() }
        : { title: draft.title.trim(), date: startsAt, startsAt, endsAt, durationMinutes: draft.duration, attendees, meetLink: draft.meetLink.trim() || undefined, agenda: draft.agenda.trim() || undefined, status: "scheduled", transcript: "", summary: "", decisions: [], actionItems: [], followUpEmail: { subject: `Follow-up: ${draft.title.trim()}`, body: "" }, emailTimeline: [] };
      const r = await fetch(draft.id ? `/api/meetings/${draft.id}` : "/api/meetings", { method: draft.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json() as { meeting?: Meeting; error?: string };
      if (!r.ok || !d.meeting) throw new Error(d.error || "Save failed.");
      upsert(d.meeting); setDraft(null);
    } catch (e) { setFormError(e instanceof Error ? e.message : "Save failed."); } finally { setSaving(false); }
  }
  async function deleteMeeting(m: Meeting) {
    if (!window.confirm(`Delete "${m.title}"?`)) return;
    const r = await fetch(`/api/meetings/${m.id}`, { method: "DELETE" });
    if (r.ok) { setPolled({ base: initialMeetings, meetings: meetings.filter((x) => x.id !== m.id) }); setPopoverId(null); }
    else window.alert("Delete failed. Check your connection and try again.");
  }
  async function completeAction(m: Meeting, itemId: string) {
    const r = await fetch(`/api/meetings/${m.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actionItems: m.actionItems.map((i) => i.id === itemId ? { ...i, completed: true } : i) }) });
    const d = await r.json() as { meeting?: Meeting }; if (r.ok && d.meeting) upsert(d.meeting);
  }

  const eventBlock = (ev: Pos) => {
    const w = resolveMeetingWindow(ev.m); const c = COLORS[ev.m.status];
    const top = (ev.s / 60) * HOUR_H + 1;
    const height = Math.max(26, ((ev.e - ev.s) / 60) * HOUR_H - 2);
    const cascade = ev.cols > 1 ? ev.col * 16 : 0;
    const tall = height >= 46;
    return (
      <button key={ev.m.id} type="button" onClick={(e) => { e.stopPropagation(); setPopoverId(ev.m.id); }}
        title={`${ev.m.title} · ${formatTimeRange(w.start, w.end)}`}
        aria-label={`${ev.m.title}, ${formatTimeRange(w.start, w.end)}`}
        style={{ top, height, left: cascade + 3, width: `calc(100% - ${cascade + 6}px)`, zIndex: 10 + ev.col, background: c.bg, color: c.text, boxShadow: `inset 0 0 0 1px ${c.ring}, -3px 0 6px -3px rgba(16,24,40,.18)` }}
        className="absolute overflow-hidden rounded-[8px] py-1 pl-2.5 pr-1.5 text-left transition-shadow hover:!z-30 hover:shadow-[var(--shadow-md)]">
        <span aria-hidden className="absolute inset-y-1 left-1 w-[3px] rounded-full" style={{ background: c.dot }} />
        {tall ? (
          <>
            <span className="line-clamp-2 text-[12.5px] font-semibold leading-[16px]">{ev.m.title}</span>
            <span className="block truncate text-[11px] font-medium leading-[14px] opacity-75">{formatTimeRange(w.start, w.end)}</span>
          </>
        ) : (
          <span className="flex items-baseline gap-1.5 leading-[18px]">
            <span className="shrink-0 text-[11px] font-semibold tabular-nums opacity-75">{formatTimeOnly(w.start).replace(/\s?[AP]M$/i, "")}</span>
            <span className="truncate text-[12.5px] font-semibold">{ev.m.title}</span>
          </span>
        )}
      </button>
    );
  };

  const timeGrid = (days: Date[]) => (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
      <div className="grid border-b border-[var(--border)]" style={{ gridTemplateColumns: `64px repeat(${days.length},minmax(0,1fr))` }}>
        <div />
        {days.map((d) => { const k = toLocalDateKey(d); const isT = k === todayKey; return (
          <button key={k} type="button" onClick={() => { setCursor(d); setView("day"); }} className="py-2.5 text-center">
            <span className={`block text-[11px] font-bold uppercase tracking-[0.08em] ${isT ? "text-[var(--accent-strong)]" : "text-[var(--text-3)]"}`}>{new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(d)}</span>
            <span className={`mx-auto mt-1 flex h-10 w-10 items-center justify-center rounded-full text-[19px] font-semibold tabular-nums transition ${isT ? "bg-[var(--accent)] text-white shadow-[0_6px_14px_-6px_rgba(14,147,132,0.8)]" : "hover:bg-[#f2f4f7]"}`}>{d.getDate()}</span>
          </button> ); })}
      </div>
      <div className="grid border-b border-[var(--border)] bg-[var(--surface-2)]" style={{ gridTemplateColumns: `64px repeat(${days.length},minmax(0,1fr))` }}>
        <div className="pr-2.5 text-right text-[10px] font-medium leading-7 text-[var(--text-3)]">all-day</div>
        {days.map((d) => <div key={toLocalDateKey(d)} className="min-h-[28px] border-l border-[var(--border)]" />)}
      </div>
      <div ref={scrollRef} className="max-h-[calc(100vh-300px)] min-h-[480px] overflow-y-auto overscroll-contain">
        <div className="relative grid" style={{ gridTemplateColumns: `64px repeat(${days.length},minmax(0,1fr))`, height: 24 * HOUR_H }}>
          <div>{HOURS.map((h) => <div key={h} className="relative pr-2.5 text-right" style={{ height: HOUR_H }}><span className="relative -top-2 text-[11px] font-medium tabular-nums text-[var(--text-3)]">{hourLabel(h)}</span></div>)}</div>
          {days.map((d) => { const k = toLocalDateKey(d); const isT = k === todayKey; return (
            <div key={k} className={`relative border-l border-[var(--border)] ${isT ? "bg-teal-50/40" : ""}`} onClick={(e) => { const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect(); openCreate(d, Math.min(23, Math.max(0, Math.floor((e.clientY - rect.top) / HOUR_H)))); }}>
              {HOURS.map((h) => <div key={h} className="border-b border-[var(--border)]" style={{ height: HOUR_H }}><div className="h-1/2 border-b border-[var(--border)]" /></div>)}
              {isT && <div className="pointer-events-none absolute inset-x-0 z-20 flex items-center" style={{ top: (nowMin / 60) * HOUR_H }}><span className="ml-[3px] h-[9px] w-[9px] shrink-0 rounded-full bg-[var(--red)] ring-2 ring-white" /><span className="h-[2px] flex-1 rounded bg-[var(--red)]" /></div>}
              {layout(byDay.get(k) ?? []).map(eventBlock)}
            </div> ); })}
        </div>
      </div>
    </div>
  );

  return (
    <div className="card overflow-hidden !rounded-[20px]">
      {/* Google-style header */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-4 py-3 sm:gap-3 sm:px-5">
        <div className="relative">
          <button type="button" onClick={() => setCreateOpen((v) => !v)} className="btn btn-primary !min-h-[44px]">
            <Plus className="h-5 w-5" /> Create <ChevronDown className="h-4 w-4 opacity-70" />
          </button>
          {createOpen && <div className="animate-pop-in absolute left-0 top-[52px] z-40 w-56 rounded-2xl border border-[var(--border)] bg-white p-1.5 shadow-[var(--shadow-lg)]">
            <button type="button" className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium hover:bg-[var(--surface-2)]" onClick={() => { setCreateOpen(false); openCreate(cursor, new Date().getHours()); }}><CalendarIcon className="h-5 w-5 text-[var(--blue)]" /> Event</button>
            <Link href="/meetings/new?mode=record&autostart=1" className="flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-[var(--surface-2)]" onClick={() => setCreateOpen(false)}><Mic className="h-5 w-5 text-[var(--red)]" /> Record meeting</Link>
          </div>}
        </div>
        <button type="button" onClick={() => { const [y,m,d] = istTodayKey().split('-').map(Number); setCursor(new Date(y, m-1, d)); }} className="btn btn-ghost !min-h-[40px]">Today</button>
        <span className="flex">
          <button type="button" aria-label="Previous" onClick={() => step(-1)} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#f2f4f7]"><ChevronLeft className="h-5 w-5 text-[var(--text-2)]" /></button>
          <button type="button" aria-label="Next" onClick={() => step(1)} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#f2f4f7]"><ChevronRight className="h-5 w-5 text-[var(--text-2)]" /></button>
        </span>
        <h2 className="text-[20px] font-bold tracking-tight">{title}</h2>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <SyncButton variant="prominent" />
          <StandupToggle show={showStandups} onChange={setShowStandups} hiddenCount={hiddenCount} />
          <label className="hidden h-11 items-center gap-2 rounded-full bg-[#f2f4f7] px-4 transition focus-within:bg-white focus-within:ring-4 focus-within:ring-teal-600/10 md:flex"><Search className="h-[18px] w-[18px] text-[var(--text-3)]" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search calendar" className="w-28 bg-transparent text-sm outline-none placeholder:text-[var(--text-3)]" /></label>
          <Link href="/settings" aria-label="Settings" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#f2f4f7]"><Settings className="h-5 w-5 text-[var(--text-2)]" /></Link>
          <span className="ml-1 flex rounded-full bg-slate-100 p-1" role="tablist" aria-label="Calendar view">
            {(["day", "week", "month"] as View[]).map((v) => <button key={v} type="button" onClick={() => setView(v)} className={`min-h-[36px] rounded-full px-3.5 text-sm capitalize transition ${view === v ? "bg-white font-semibold shadow-[var(--shadow-xs)]" : "font-medium text-[var(--text-2)] hover:text-[var(--foreground)]"}`}>{v}</button>)}
          </span>
          <button type="button" onClick={() => setRailOpen((v) => !v)} className="hidden min-h-[40px] rounded-full px-3 text-sm font-semibold text-[var(--accent-strong)] hover:bg-[var(--accent-soft)] min-[1400px]:block">{railOpen ? "Hide panel" : "Show panel"}</button>
        </span>
      </div>

      <div className="flex min-w-0">
        {view === "week" && timeGrid(weekDays)}
        {view === "day" && timeGrid([cursor])}
        {view === "month" && (
          <div className="min-w-0 flex-1">
            <div className="grid grid-cols-7">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-2.5 text-center text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--text-3)]">{d}</div>)}</div>
            <div className="grid grid-cols-7 border-t border-[var(--border)]">
              {monthDays.map((d) => { const k = toLocalDateKey(d); const evs = byDay.get(k) ?? []; const inM = d.getMonth() === cursor.getMonth(); return (
                <div key={k} className={`min-h-[118px] border-b border-r border-[var(--border)] p-1.5 ${k === todayKey ? "bg-teal-50/50" : ""}`} onClick={() => openCreate(d)}>
                  <button type="button" onClick={(e) => { e.stopPropagation(); setCursor(d); setView("day"); }} className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums ${k === todayKey ? "bg-[var(--accent)] text-white" : inM ? "hover:bg-[#f2f4f7]" : "text-[var(--text-3)] hover:bg-[#f2f4f7]"}`}>{d.getDate()}</button>
                  <div className="mt-0.5 space-y-0.5">
                    {evs.slice(0, 3).map((m) => <button key={m.id} type="button" onClick={(e) => { e.stopPropagation(); setPopoverId(m.id); }} className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[11.5px] hover:bg-[#f2f4f7]"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: COLORS[m.status].dot }} /><span className="shrink-0 font-medium">{formatTimeOnly(resolveMeetingWindow(m).start)}</span><span className="truncate">{m.title}</span></button>)}
                    {evs.length > 3 && <button type="button" onClick={(e) => { e.stopPropagation(); setCursor(d); setView("day"); }} className="px-1.5 text-[11.5px] font-semibold text-[var(--accent-strong)] hover:underline">+{evs.length - 3} more</button>}
                  </div>
                </div> ); })}
            </div>
          </div>
        )}

        {/* Right rail — fixed width, wraps, collapsible, never clips */}
        {railOpen && (
          <aside className="hidden w-[288px] shrink-0 space-y-6 overflow-y-auto border-l border-[var(--border)] bg-[var(--surface-2)] p-5 min-[1400px]:block">
            <section>
              <h3 className="text-[15px] font-bold tracking-tight">Today</h3>
              <p className="mt-0.5 text-[13px] text-[var(--text-3)]">{new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", month: "short", day: "numeric" }).format(new Date())}</p>
              {todays.length === 0 ? <p className="mt-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-white p-4 text-[13px] text-[var(--text-2)]">No meetings today. Enjoy the clear day.</p> :
                <div className="mt-3 space-y-2">{todays.map((m) => { const w = resolveMeetingWindow(m); return (
                  <div key={m.id} className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[var(--shadow-xs)]">
                    <button type="button" onClick={() => setPopoverId(m.id)} className="block w-full text-left">
                      <span className="flex items-center gap-1.5 text-xs font-semibold tabular-nums text-[var(--text-2)]"><span className="h-2 w-2 rounded-full" style={{ background: COLORS[m.status].dot }} />{formatTimeRange(w.start, w.end)}</span>
                      <span className="mt-1 block break-words text-sm font-semibold leading-snug">{m.title}</span>
                    </button>
                    {m.meetLink && <div className="mt-2"><MeetButtons meeting={m} /></div>}
                  </div> ); })}</div>}
            </section>
            <section>
              <h3 className="flex items-center gap-1.5 text-[15px] font-bold tracking-tight"><AlertTriangle className={`h-[18px] w-[18px] ${overdue.length ? "text-[var(--red)]" : "text-[var(--green)]"}`} /> Overdue actions ({overdue.length})</h3>
              {overdue.length === 0 ? <p className="mt-2 text-[13px] text-[var(--text-2)]">Nothing overdue. All caught up.</p> :
                <div className="mt-2 space-y-2">{overdue.slice(0, 6).map(({ m, i }) => (
                  <div key={`${m.id}-${i.id}`} className="flex items-start gap-2.5 rounded-2xl border border-red-100 bg-[var(--red-soft)]/70 p-3.5">
                    <button type="button" aria-label="Mark done" onClick={() => completeAction(m, i.id)} className="mt-0.5 shrink-0 text-[var(--red)] hover:text-[var(--green)]"><Circle className="h-4 w-4" /></button>
                    <button type="button" onClick={() => setPopoverId(m.id)} className="min-w-0 flex-1 text-left">
                      <span className="block break-words text-sm font-medium leading-snug">{i.task}</span>
                      <span className="mt-1 block break-words text-xs text-[var(--red)]">{i.owner} · due {i.dueDate} · {m.title}</span>
                    </button>
                  </div> ))}</div>}
            </section>
            <section className="space-y-1.5 text-[13px] text-[var(--text-2)]"><p className="eyebrow pb-1">Status</p>
              {(Object.keys(COLORS) as MeetingStatus[]).map((s) => <p key={s} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORS[s].dot }} />{getStatusLabel(s)}</p>)}
            </section>
          </aside>
        )}
      </div>

      {/* Event popover (Google style) */}
      {popover && (() => { const w = resolveMeetingWindow(popover); return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]" onClick={() => setPopoverId(null)}>
          <div className="animate-pop-in w-full max-w-[440px] rounded-[24px] bg-white p-6 shadow-[var(--shadow-lg)]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-[3px]" style={{ background: COLORS[popover.status].dot }} />
              <div className="min-w-0 flex-1">
                <h3 className="break-words text-[21px] font-bold leading-7 tracking-tight">{popover.title}</h3>
                <p className="mt-1 text-sm text-[var(--text-2)]">{new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(w.start)} · {formatTimeRange(w.start, w.end)}</p>
                <p className="mt-1.5 flex flex-wrap items-center gap-1.5"><RatingBadge rating={trails?.ratings[popover.id]} showGrade /><span className="pill" style={{ background: COLORS[popover.status].bg, color: COLORS[popover.status].text }}>{getStatusLabel(popover.status)}</span></p>
              </div>
              <span className="flex shrink-0">
                <button type="button" aria-label="Edit" onClick={() => openEdit(popover)} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#f2f4f7]"><Edit3 className="h-[18px] w-[18px] text-[var(--text-2)]" /></button>
                <button type="button" aria-label="Delete" onClick={() => deleteMeeting(popover)} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#f2f4f7]"><Trash2 className="h-[18px] w-[18px] text-[var(--text-2)]" /></button>
                <button type="button" aria-label="Close" onClick={() => setPopoverId(null)} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#f2f4f7]"><X className="h-5 w-5 text-[var(--text-2)]" /></button>
              </span>
            </div>
            <div className="mt-4 space-y-3 pl-7 text-sm text-[var(--text-2)]">
              {popover.meetLink ? <div><MeetButtons meeting={popover} /><p className="mt-1.5 break-all text-xs font-medium text-[var(--blue)]">{popover.meetLink}</p><p className="mt-1 text-[11px] text-[var(--text-2)]">Join &amp; Record opens Meet plus the CRM recorder attached to this meeting. With the Meet capture extension installed it can capture tab audio; otherwise keep the recorder tab running.</p></div>
                : <p className="flex items-center gap-2 text-[var(--text-2)]"><Video className="h-4 w-4" /> No Meet link — Edit to add one.</p>}
              {popover.attendees.length > 0 && <p className="flex items-start gap-2"><Users className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-2)]" /><span>{popover.attendees.map((a) => a.name).join(", ")}</span></p>}
              {popover.location && <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-[var(--text-2)]" />{popover.location}</p>}
              {popover.agenda && <p className="whitespace-pre-wrap break-words">{popover.agenda}</p>}
              <div className="flex flex-wrap gap-2 pt-1">
                <Link href={`/meetings/new?mode=record&autostart=1&meetingId=${encodeURIComponent(popover.id)}`} className="btn btn-soft !min-h-[40px] !text-[13px]"><Mic className="h-4 w-4" /> Record</Link>
                <button type="button" onClick={() => { setDrawerId(popover.id); setPopoverId(null); }} className="btn btn-ghost !min-h-[40px] !text-[13px]"><Clock className="h-4 w-4" /> Full trail &amp; MOM</button>
                <Link href={`/meetings/${popover.id}`} className="btn !min-h-[40px] !text-[13px] text-[var(--accent-strong)] hover:bg-[var(--accent-soft)]">Open meeting</Link>
              </div>
            </div>
          </div>
        </div> ); })()}

      {/* Create / edit modal */}
      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]" onClick={() => setDraft(null)}>
          <div className="animate-pop-in w-full max-w-[500px] rounded-[24px] bg-white p-6 shadow-[var(--shadow-lg)] sm:p-7" onClick={(e) => e.stopPropagation()}>
            <input autoFocus value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Add title" className="w-full border-b-2 border-[var(--border)] pb-2 text-[22px] font-semibold tracking-tight outline-none placeholder:font-normal placeholder:text-[var(--text-3)] focus:border-[var(--accent)]" />
            <div className="mt-5 space-y-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Clock className="h-5 w-5 text-[var(--text-2)]" />
                <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} className="input !w-auto !min-h-[44px]" />
                <input type="time" value={draft.time} onChange={(e) => setDraft({ ...draft, time: e.target.value })} className="input !w-auto !min-h-[44px]" />
                <select value={draft.duration} onChange={(e) => setDraft({ ...draft, duration: Number(e.target.value) })} className="input !w-auto !min-h-[44px]">
                  {[15, 30, 45, 60, 90, 120].map((d) => <option key={d} value={d}>{d} min</option>)}
                </select>
              </div>
              <label className="flex items-center gap-3"><Users className="h-5 w-5 shrink-0 text-[var(--text-2)]" /><input value={draft.attendees} onChange={(e) => setDraft({ ...draft, attendees: e.target.value })} placeholder="Add attendees (comma separated)" className="input" /></label>
              <label className="flex items-center gap-3"><Video className="h-5 w-5 shrink-0 text-[var(--text-2)]" /><input value={draft.meetLink} onChange={(e) => setDraft({ ...draft, meetLink: e.target.value })} placeholder="Google Meet link (meet.google.com/abc-defg-hij)" className="input" /></label>
              <textarea value={draft.agenda} onChange={(e) => setDraft({ ...draft, agenda: e.target.value })} placeholder="Add agenda / description" rows={3} className="input" />
              {formError && <p className="rounded-xl bg-[var(--red-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--red)]">{formError}</p>}
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} className="btn btn-ghost">Cancel</button>
              <button type="button" disabled={saving} onClick={saveDraft} className="btn btn-accent !px-6 disabled:opacity-60">{saving ? "Saving…" : "Save"}</button>
            </div>
          </div>
        </div>
      )}

      {drawer && <MeetingTrailDrawer meeting={drawer} onClose={() => setDrawerId(null)} onMeetingUpdated={upsert} />}
    </div>
  );
}
