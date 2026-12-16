"use client";

/**
 * App shell — Clay airiness, Salesforce structure, Apple HIG polish.
 * Light sidebar rail, translucent top bar (search · Record · avatar),
 * mobile bottom tab bar with centre Record button. All behaviour
 * (agent pulse, pull-to-refresh, PWA banners, logout) preserved.
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type TouchEvent,
} from "react";
import {
  LayoutDashboard,
  CalendarDays,
  Mic,
  Users,
  LogOut,
  Menu,
  X,
  MoreHorizontal,
  Upload,
  Download,
  RefreshCw,
  Settings,
  Bot,
  Search,
  Plus,
  Video,
  Mail,
} from "lucide-react";
import {
  PwaBanners,
  clearServiceWorkerUserCache,
  useInstallPromptState,
} from "./PwaManager";
import { SyncButton, SyncManager } from "./SyncControl";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/meetings/new", label: "Meetings", icon: Video },
  { href: "/threads", label: "Threads", icon: Mail },
  { href: "/contacts", label: "Audiences", icon: Users },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isNavActive(pathname: string, href: string) {
  if (href === "/") {
    return (
      pathname === "/" ||
      (pathname.startsWith("/meetings/") && pathname !== "/meetings/new")
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

function LogoMark({ size = "md" }: { size?: "md" | "sm" }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/logo.png"
      alt="Relay logo"
      className={`shrink-0 rounded-[10px] border border-[var(--border)] bg-white object-contain ${
        size === "md" ? "h-9 w-9" : "h-8 w-8"
      }`}
    />
  );
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className="flex-1 px-3 py-5">
      <p className="eyebrow px-3 pb-2">Workspace</p>
      <ul className="space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = isNavActive(pathname, item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={`tap-haptic group relative flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium transition-colors ${
                  active
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-strong)]"
                    : "text-[var(--text-2)] hover:bg-[#f2f4f7] hover:text-[var(--foreground)]"
                }`}
              >
                {active && (
                  <span className="absolute left-[3px] top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-[var(--accent)]" />
                )}
                <Icon
                  className={`h-5 w-5 shrink-0 ${
                    active
                      ? "text-[var(--accent)]"
                      : "text-[var(--text-3)] group-hover:text-[var(--text-2)]"
                  }`}
                  strokeWidth={active ? 2.2 : 1.9}
                />
                <span>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="mt-8 rounded-2xl bg-[var(--accent-soft)] p-4">
        <p className="text-sm font-semibold text-[var(--foreground)]">
          Never miss a MOM
        </p>
        <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-2)]">
          One tap records, transcribes and writes the minutes for you.
        </p>
        <Link
          href="/meetings/new?mode=record&autostart=1"
          onClick={onNavigate}
          className="btn btn-record mt-3 w-full !min-h-[40px] text-sm"
        >
          <Mic className="h-4 w-4" /> Record now
        </Link>
      </div>
    </nav>
  );
}

function SidebarNavFallback() {
  return (
    <nav className="flex-1 px-3 py-5" aria-hidden>
      <p className="eyebrow px-3 pb-2">Workspace</p>
      <div className="space-y-1">
        {NAV_ITEMS.map((item) => (
          <div key={item.href} className="skeleton h-11" />
        ))}
      </div>
    </nav>
  );
}

function MobileBottomTabBar({
  onOpenMore,
  moreOpen,
}: {
  onOpenMore: () => void;
  moreOpen: boolean;
}) {
  const pathname = usePathname();
  const homeActive = isNavActive(pathname, "/");
  const calendarActive = isNavActive(pathname, "/calendar");
  const contactsActive = isNavActive(pathname, "/contacts");
  const tab = (active: boolean) =>
    `tap-haptic flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-medium ${
      active ? "text-[var(--accent-strong)]" : "text-[var(--text-3)]"
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-white/85 backdrop-blur-xl lg:hidden"
    >
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1">
        <Link href="/" className={tab(homeActive)}>
          <LayoutDashboard className="h-5 w-5" />
          <span>Home</span>
        </Link>
        <Link href="/calendar" className={tab(calendarActive)}>
          <CalendarDays className="h-5 w-5" />
          <span>Calendar</span>
        </Link>
        <div className="flex items-center justify-center">
          <Link
            href="/meetings/new?mode=record&autostart=1"
            aria-label="Record meeting"
            className="tap-haptic-lg -mt-5 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--red)] text-white shadow-lg shadow-red-600/35 ring-4 ring-white hover:bg-[#b42318]"
          >
            <Mic className="h-6 w-6" />
          </Link>
        </div>
        <Link href="/contacts" className={tab(contactsActive)}>
          <Users className="h-5 w-5" />
          <span>Audiences</span>
        </Link>
        <button
          type="button"
          onClick={onOpenMore}
          aria-expanded={moreOpen}
          className={tab(moreOpen)}
        >
          <MoreHorizontal className="h-5 w-5" />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
}

function MobileBottomTabBarFallback() {
  return (
    <div className="pb-safe fixed inset-x-0 bottom-0 z-30 h-16 border-t border-[var(--border)] bg-white/85 lg:hidden" />
  );
}

export function AppShell({
  children,
  title,
  subtitle,
  actions,
}: {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [search, setSearch] = useState("");

  const touchStartYRef = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const [agentLive, setAgentLive] = useState<{
    active: boolean;
    actor: string;
    detail: string;
    ts: string | null;
  }>({ active: false, actor: "agent", detail: "", ts: null });

  const fetchAgentPulse = useCallback(async () => {
    try {
      const res = await fetch("/api/activity?limit=5", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        agentActiveRecently?: boolean;
        lastAgentActionAt?: string | null;
        lastAgentActivity?: {
          actor?: string;
          action?: string;
          detail?: string;
          ts?: string;
        } | null;
      };
      setAgentLive({
        active: Boolean(data.agentActiveRecently),
        actor: data.lastAgentActivity?.actor || "agent",
        detail:
          data.lastAgentActivity?.detail ||
          data.lastAgentActivity?.action ||
          "Recent agent activity",
        ts: data.lastAgentActionAt ?? null,
      });
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    const initialTimer = setTimeout(() => void fetchAgentPulse(), 0);
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void fetchAgentPulse();
    }, 15_000);
    const onVis = () => {
      if (document.visibilityState === "visible") void fetchAgentPulse();
    };
    const onRefresh = () => void fetchAgentPulse();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("crm:refresh", onRefresh);
    const onSyncComplete = () => router.refresh();
    window.addEventListener("relay:sync-complete", onSyncComplete);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("crm:refresh", onRefresh);
      window.removeEventListener("relay:sync-complete", onSyncComplete);
    };
  }, [fetchAgentPulse, router]);

  const installState = useInstallPromptState();

  const triggerRefresh = useCallback(() => {
    setRefreshing(true);
    router.refresh();
    window.dispatchEvent(new CustomEvent("crm:refresh"));
    setTimeout(() => setRefreshing(false), 700);
  }, [router]);

  function handleTouchStart(e: TouchEvent<HTMLDivElement>) {
    if (window.scrollY > 2 || refreshing) {
      touchStartYRef.current = null;
      return;
    }
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  }
  function handleTouchMove(e: TouchEvent<HTMLDivElement>) {
    if (touchStartYRef.current === null || window.scrollY > 2 || refreshing)
      return;
    const delta =
      (e.touches[0]?.clientY ?? touchStartYRef.current) -
      touchStartYRef.current;
    setPullDistance(delta > 8 ? Math.min(76, (delta - 8) * 0.45) : 0);
  }
  function handleTouchEnd() {
    if (touchStartYRef.current === null) return;
    touchStartYRef.current = null;
    if (pullDistance >= 52 && !refreshing) triggerRefresh();
    setPullDistance(0);
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      clearServiceWorkerUserCache();
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    const q = search.trim();
    router.push(q ? `/?q=${encodeURIComponent(q)}` : "/");
  }

  const sidebarContent = (
    <div className="pt-safe pb-safe flex h-full flex-col bg-white">
      <div className="flex h-[68px] items-center gap-3 px-5">
        <LogoMark />
        <div className="min-w-0 leading-tight">
          <p className="truncate text-[17px] font-bold tracking-tight text-[var(--foreground)]">
            Relay
          </p>
          <p className="truncate text-xs font-medium text-[var(--text-3)]">
            Meeting Intelligence
          </p>
        </div>
      </div>

      <Suspense fallback={<SidebarNavFallback />}>
        <SidebarNav onNavigate={() => setMobileOpen(false)} />
      </Suspense>

      <div className="border-t border-[var(--border)] p-3">
        <div className="flex items-center gap-3 rounded-2xl px-2.5 py-2">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-[13px] font-bold text-white">
            S
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-semibold text-[var(--foreground)]">
              My Workspace
            </p>
            <p className="truncate text-xs text-[var(--text-3)]">
              Single-user session
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            aria-label={loggingOut ? "Signing out" : "Sign out"}
            title="Sign out"
            className="tap-haptic flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[#f2f4f7] hover:text-[var(--foreground)] disabled:opacity-60"
          >
            <LogOut className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen overflow-x-clip bg-[var(--background)]">
      <aside className="hidden w-[264px] shrink-0 border-r border-[var(--border)] lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#101828]/45 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="animate-drawer-in relative z-10 w-[280px] max-w-[84vw] shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="tap-haptic absolute right-2 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-2)] hover:bg-[#f2f4f7]"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {moreOpen && (
        <div className="fixed inset-0 z-50 flex items-end lg:hidden">
          <div
            className="fixed inset-0 bg-[#101828]/45 backdrop-blur-[2px]"
            onClick={() => setMoreOpen(false)}
          />
          <div className="pb-safe animate-sheet-up relative z-10 w-full rounded-t-3xl bg-white px-4 pb-4 pt-3 shadow-2xl">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border-strong)]" />
            <div className="mb-3 flex items-center justify-between px-1">
              <div className="flex items-center gap-2.5">
                <LogoMark size="sm" />
                <div className="leading-tight">
                  <p className="text-sm font-semibold">Relay</p>
                  <p className="text-[11px] text-[var(--text-3)]">
                    My Workspace · Single-user session
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="tap-haptic flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-2)] hover:bg-[#f2f4f7]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1.5">
              {[
                {
                  href: "/meetings/new",
                  label: "New Meeting / Upload Audio",
                  icon: Upload,
                },
                {
                  href: "/threads",
                  label: "Email Threads",
                  icon: Mail,
                },
                {
                  href: "/settings",
                  label: "Settings & Google Sync",
                  icon: Settings,
                },
              ].map((row) => (
                <Link
                  key={row.href}
                  href={row.href}
                  onClick={() => setMoreOpen(false)}
                  className="tap-haptic flex min-h-[52px] items-center gap-3 rounded-2xl bg-[var(--surface-2)] px-4 text-[15px] font-medium hover:bg-[#f2f4f7]"
                >
                  <row.icon className="h-5 w-5 text-[var(--accent)]" />
                  {row.label}
                </Link>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  triggerRefresh();
                }}
                className="tap-haptic flex min-h-[52px] w-full items-center gap-3 rounded-2xl bg-[var(--surface-2)] px-4 text-left text-[15px] font-medium hover:bg-[#f2f4f7]"
              >
                <RefreshCw className="h-5 w-5 text-[var(--blue)]" />
                Refresh Workspace
              </button>
              {installState.canPromptInstall && (
                <button
                  type="button"
                  onClick={async () => {
                    await installState.triggerInstall();
                    setMoreOpen(false);
                  }}
                  className="tap-haptic flex min-h-[52px] w-full items-center gap-3 rounded-2xl bg-[var(--accent-soft)] px-4 text-left text-[15px] font-semibold text-[var(--accent-strong)]"
                >
                  <Download className="h-5 w-5" />
                  Install Relay App
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  handleLogout();
                }}
                disabled={loggingOut}
                className="tap-haptic flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-4 text-left text-[15px] font-medium text-[var(--red)] hover:bg-[var(--red-soft)] disabled:opacity-60"
              >
                <LogOut className="h-5 w-5" />
                {loggingOut ? "Signing out..." : "Sign out"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        className="flex min-w-0 flex-1 flex-col"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <header className="pt-safe sticky top-0 z-20 border-b border-[var(--border)] bg-white/80 backdrop-blur-xl">
          <div className="mx-auto flex h-[68px] w-full max-w-[1440px] items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="tap-haptic flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text-2)] hover:bg-[#f2f4f7] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0 shrink-0 lg:min-w-[180px]">
              {title && (
                <h1 className="truncate text-[19px] font-bold tracking-tight text-[var(--foreground)]">
                  {title}
                </h1>
              )}
              {subtitle && (
                <p className="hidden truncate text-[13px] text-[var(--text-3)] xl:block">
                  {subtitle}
                </p>
              )}
            </div>

            <form
              onSubmit={handleSearch}
              role="search"
              className="relative mx-auto hidden w-full max-w-md flex-1 md:block"
            >
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search meetings, people, MOMs…"
                aria-label="Search meetings"
                className="h-11 w-full rounded-full border border-transparent bg-[#f2f4f7] pl-11 pr-4 text-sm outline-none transition placeholder:text-[var(--text-3)] focus:border-[var(--accent)] focus:bg-white focus:ring-4 focus:ring-[rgba(14,147,132,0.12)]"
              />
            </form>

            <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-2.5">
              {agentLive.active && (
                <Link
                  href="/settings#agent-activity"
                  title={`${agentLive.actor}: ${agentLive.detail}`}
                  className="pill !py-1.5 bg-[var(--green-soft)] text-[var(--green)] ring-1 ring-inset ring-emerald-600/20 transition hover:bg-emerald-100"
                >
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                  <Bot className="hidden h-3.5 w-3.5 sm:inline" />
                  <span className="capitalize">{agentLive.actor}</span>
                  <span className="hidden sm:inline">live</span>
                </Link>
              )}
              {actions}
              <SyncButton variant="header" />
              <Link
                href="/meetings/new?mode=record&autostart=1"
                className="btn btn-record !min-h-[44px] !px-4"
              >
                <Mic className="h-[18px] w-[18px]" />
                <span className="hidden sm:inline">Record</span>
              </Link>
              <Link
                href="/meetings/new"
                aria-label="New meeting"
                title="New meeting"
                className="btn btn-ghost hidden !min-h-[44px] !px-3.5 xl:inline-flex"
              >
                <Plus className="h-[18px] w-[18px]" />
                New
              </Link>
              <span
                aria-hidden
                className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--foreground)] text-[13px] font-bold text-white ring-2 ring-white sm:flex"
              >
                S
              </span>
            </div>
          </div>
        </header>

        <PwaBanners
          canPromptInstall={installState.canPromptInstall}
          showIOSHint={installState.showIOSHint}
          dismissed={installState.dismissed}
          onInstall={installState.triggerInstall}
          onDismiss={installState.dismissBanner}
        />

        {(pullDistance > 0 || refreshing) && (
          <div
            className="flex items-center justify-center gap-2 overflow-hidden bg-[#f2f4f7] text-xs font-medium text-[var(--text-2)] transition-all duration-150 lg:hidden"
            style={{ height: refreshing ? 40 : Math.max(24, pullDistance) }}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-[var(--accent)] ${
                refreshing || pullDistance >= 52 ? "animate-spin" : ""
              }`}
            />
            <span>
              {refreshing
                ? "Refreshing..."
                : pullDistance >= 52
                  ? "Release to refresh"
                  : "Pull to refresh"}
            </span>
          </div>
        )}

        <main className="pb-mobile-nav mx-auto w-full min-w-0 max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>

      <SyncManager />
      <Suspense fallback={<MobileBottomTabBarFallback />}>
        <MobileBottomTabBar
          moreOpen={moreOpen}
          onOpenMore={() => setMoreOpen((prev) => !prev)}
        />
      </Suspense>
    </div>
  );
}
