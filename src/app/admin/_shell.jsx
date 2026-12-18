"use client";

import Image from "next/image";
import { Suspense, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { logout } from "../login/actions";
import { canAccess, ROLE_LABELS } from "@/lib/auth/roles";
import { UserProvider } from "./_user-context";
import { AdminDataProvider, useAdminData } from "./_data-context";
import { describeEntry, timeAgo, useSeenUntil } from "./_grouping-history";
import { fetchSongGrouping } from "./settings/actions";
import {
  Mic2,
  ChevronLeft,
  ChevronDown,
  Bell,
  Search,
  Menu,
  User,
  LogOut,
  HelpCircle,
  X,
  LayoutDashboard,
  Music,
  Users,
  ShieldAlert,
  RefreshCw,
  Settings,
} from "lucide-react";

const NAV_PRIMARY = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/songs", label: "Songs", icon: Music },
  { href: "/admin/artists", label: "Artists", icon: Users },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

const PAGE_META = {
  "/admin": "Dashboard",
  "/admin/songs": "Songs",
  "/admin/artists": "Artists",
  "/admin/users": "Users",
  "/admin/settings": "Settings",
};

function cn(...xs) {
  return xs.filter(Boolean).join(" ");
}

function initials(name = "") {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part[0].toUpperCase())
      .join("") || "?"
  );
}

// Shown on the Dashboard after the proxy bounced someone from a page
// their role can't open (it adds ?denied=/that/page).
function AccessDeniedNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const denied = params.get("denied");
  if (!denied) return null;
  return (
    <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
      <ShieldAlert size={16} className="mt-0.5 shrink-0" />
      <p className="flex-1">
        Your role doesn&apos;t have access to{" "}
        <span className="font-medium">{PAGE_META[denied] ?? denied}</span>. Ask
        a Super Admin if you need it.
      </p>
      <button
        onClick={() => router.replace("/admin")}
        className="rounded p-0.5 text-amber-700 hover:bg-amber-100"
        aria-label="Dismiss"
      >
        <X size={14} />
      </button>
    </div>
  );
}

// Where the numbers come from + a button to fetch the latest data.
function DataStatus() {
  const router = useRouter();
  const { META } = useAdminData();
  const [pending, startTransition] = useTransition();
  const isMock = META.source === "mock";
  const loadedAt = META.loadedAt ? new Date(META.loadedAt) : null;

  return (
    <div className="hidden items-center gap-1 md:flex">
      <span
        title={
          isMock
            ? "DATA_SOURCE=mock: built-in demo data, not data from the API"
            : "Data received through the API"
        }
        className={cn(
          "rounded-md px-2 py-0.5 text-[11px] font-medium",
          isMock ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700",
        )}
      >
        {isMock ? "Demo data" : "Live data"}
      </span>
      <button
        type="button"
        onClick={() => startTransition(() => router.refresh())}
        disabled={pending}
        title={
          loadedAt
            ? `Loaded ${loadedAt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}. Click to load the latest data.`
            : "Load the latest data"
        }
        aria-label="Refresh data"
        suppressHydrationWarning
        className="rounded-md p-2 text-neutral-500 hover:bg-neutral-100 disabled:opacity-50"
      >
        <RefreshCw size={15} className={cn(pending && "animate-spin")} />
      </button>
    </div>
  );
}

function NavItem({
  href,
  icon: Icon,
  label,
  active,
  collapsed,
  onClick,
  nested,
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      title={collapsed ? label : undefined}
      className={cn(
        "group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
        nested && !collapsed && "pl-9",
        active
          ? "bg-[var(--brand-primary)]/10 font-medium text-black"
          : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900",
      )}
    >
      {Icon ? (
        <Icon
          size={17}
          strokeWidth={2}
          className={cn(
            "shrink-0",
            active
              ? "text-[var(--brand-primary)]"
              : "text-neutral-400 group-hover:text-neutral-600",
          )}
        />
      ) : (
        <span className="w-[17px] shrink-0" />
      )}
      {!collapsed && <span className="truncate">{label}</span>}
      {active && !collapsed && (
        <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--brand-primary)]" />
      )}
    </Link>
  );
}

function SidebarContent({ collapsed, onNavigate, user }) {
  const pathname = usePathname();
  const navItems = NAV_PRIMARY.filter(item => canAccess(user.role, item.href));

  return (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          "flex items-center gap-2.5 px-4 py-5",
          collapsed && "justify-center px-0",
        )}
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-black">
          <Image
            width={35}
            height={35}
            src="/icon.svg"
            alt="Platinum Karaoke Logo"
          />
        </div>
        {!collapsed && (
          <span className="text-[15px] font-semibold tracking-tight text-neutral-900">
            Platinum Karaoke
          </span>
        )}
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
        {navItems.map(item => (
          <NavItem
            key={item.href}
            {...item}
            collapsed={collapsed}
            active={
              pathname === item.href ||
              (item.href === "/admin/songs" && pathname === "/admin/songs") ||
              (item.href === "/admin/artists" && pathname === "/admin/artists")
            }
            onClick={onNavigate}
          />
        ))}
      </nav>

      <div
        className={cn(
          "border-t border-neutral-100 p-3",
          collapsed && "flex justify-center",
        )}
      >
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg px-2 py-2",
            !collapsed && "bg-neutral-50",
          )}
        >
          <div
            title={
              collapsed ? `${user.name} · ${ROLE_LABELS[user.role]}` : undefined
            }
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-200 text-xs font-semibold text-neutral-600"
          >
            {initials(user.name)}
          </div>
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <p className="truncate text-xs font-medium text-neutral-800">
                {user.name}
              </p>
              <p className="truncate text-[11px] text-neutral-400">
                {ROLE_LABELS[user.role] ?? user.role}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Notifications: the newest song grouping changes (who grouped or    */
/*  ungrouped what). The badge counts the ones made by someone else    */
/*  since this person last opened the bell.                            */
/* ------------------------------------------------------------------ */
const BELL_ITEMS = 12;

function NotificationBell({ user, open, onToggle, onClose }) {
  const { SONG_GROUPING, SONG_BY_NUMBER } = useAdminData();
  const [seenUntil, markSeen] = useSeenUntil(user.email);
  // Taken when the bell is opened: the time for "5 min ago", and what
  // was still new then, so those stay highlighted while it is open.
  const [opened, setOpened] = useState({ at: 0, newAfter: "" });

  // Close on a click anywhere outside, or Escape
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = event => {
      if (!box.current?.contains(event.target)) onClose();
    };
    const onKey = event => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const history = SONG_GROUPING.history;
  const isNew = (entry, after) => entry.at > after && entry.by !== user.email;
  const unread = history.filter(entry => isNew(entry, seenUntil)).length;
  const items = history.slice(-BELL_ITEMS).reverse();

  function toggle() {
    if (!open) {
      setOpened({ at: Date.now(), newAfter: seenUntil });
      markSeen(history.at(-1)?.at);
    }
    onToggle();
  }

  return (
    <div className="relative" ref={box}>
      <button
        onClick={toggle}
        aria-label={
          unread > 0 ? `Notifications, ${unread} new` : "Notifications"
        }
        className="relative rounded-md p-2 text-neutral-500 hover:bg-neutral-100"
      >
        <Bell size={17} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold leading-none text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <>
          <div className="absolute right-0 z-50 mt-2 w-80 rounded-xl border border-neutral-200 bg-white p-2 shadow-lg">
            <p className="px-2 py-1 text-xs font-medium text-neutral-400">
              Notifications
            </p>
            {items.length === 0 ? (
              <p className="px-2 py-3 text-sm text-neutral-500">
                Nothing yet. You will see it here when songs are grouped or
                ungrouped.
              </p>
            ) : (
              <div className="max-h-96 overflow-y-auto">
                {items.map(entry => {
                  const item = describeEntry(entry, SONG_BY_NUMBER);
                  const fresh = isNew(entry, opened.newAfter);
                  return (
                    <div
                      key={entry.id}
                      className={cn(
                        "flex gap-2 rounded-lg px-2 py-2",
                        fresh && "bg-[var(--brand-primary)]/10",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                          fresh ? "bg-rose-500" : "bg-transparent",
                        )}
                      />
                      <div className="min-w-0">
                        <p className="text-sm text-neutral-700">{item.text}</p>
                        <p className="text-xs text-neutral-400">
                          {entry.by === user.email ? "You" : item.who} ·{" "}
                          {timeAgo(item.at, opened.at)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {canAccess(user.role, "/admin/settings") && history.length > 0 && (
              <Link
                href="/admin/settings?tab=history"
                onClick={onClose}
                className="mt-1 block rounded-lg px-2 py-2 text-center text-xs font-medium text-neutral-600 hover:bg-neutral-50"
              >
                See all history
              </Link>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Asks the server once a minute for the current song groups, so a
// change made by someone else shows up here (regrouped numbers and a
// notification on the bell) without reloading the page. Skipped while
// the tab is in the background.
const GROUPING_SYNC_MS = 60 * 1000;

function GroupingSync() {
  const { SONG_GROUPING, setSongGrouping } = useAdminData();
  useEffect(() => {
    let stopped = false;
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      let result;
      try {
        result = await fetchSongGrouping();
      } catch {
        return; // offline or signed out: try again next time
      }
      if (stopped || !result?.ok) return;
      if (JSON.stringify(result.grouping) !== JSON.stringify(SONG_GROUPING)) {
        setSongGrouping(result.grouping);
      }
    }, GROUPING_SYNC_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [SONG_GROUPING, setSongGrouping]);
  return null;
}

function Header({ collapsed, setCollapsed, setMobileOpen, user }) {
  const pathname = usePathname();
  const router = useRouter();
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchVal, setSearchVal] = useState("");

  function handleSearch(q) {
    if (!q.trim()) return;
    router.push(`/admin/songs?q=${encodeURIComponent(q.trim())}`);
  }

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-neutral-200 bg-white/90 px-4 backdrop-blur">
      <button
        onClick={() => setMobileOpen(true)}
        className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 md:hidden"
      >
        <Menu size={19} />
      </button>
      <button
        onClick={() => setCollapsed(c => !c)}
        className="hidden rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 md:block"
      >
        <ChevronLeft
          size={17}
          className={cn("transition-transform", collapsed && "rotate-180")}
        />
      </button>
      <h1 className="text-[15px] font-semibold text-neutral-900">
        {PAGE_META[pathname] || "Dashboard"}
      </h1>

      <div className="ml-auto flex items-center gap-1.5">
        <DataStatus />
        <form
          onSubmit={e => {
            e.preventDefault();
            handleSearch(searchVal);
          }}
          className="relative hidden sm:block"
        >
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400"
          />
          <input
            value={searchVal}
            onChange={e => setSearchVal(e.target.value)}
            placeholder="Search songs, artists…"
            className="w-52 rounded-lg border border-neutral-200 bg-neutral-50 py-1.5 pl-8 pr-3 text-sm placeholder:text-neutral-400 focus:border-[var(--brand-primary)] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/20"
          />
        </form>

        <NotificationBell
          user={user}
          open={notifOpen}
          onToggle={() => {
            setNotifOpen(v => !v);
            setProfileOpen(false);
          }}
          onClose={() => setNotifOpen(false)}
        />

        <div className="relative">
          <button
            onClick={() => {
              setProfileOpen(v => !v);
              setNotifOpen(false);
            }}
            className="flex items-center gap-1.5 rounded-md py-1 pl-1.5 pr-2 hover:bg-neutral-100"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--brand-primary)] text-xs font-semibold text-black">
              {initials(user.name)}
            </div>
            <span className="hidden text-sm font-medium text-neutral-700 sm:block">
              {user.name}
            </span>
            <ChevronDown
              size={13}
              className="hidden text-neutral-400 sm:block"
            />
          </button>
          {profileOpen && (
            <>
              <button
                aria-hidden
                className="fixed inset-0 z-40"
                onClick={() => setProfileOpen(false)}
              />
              <div className="absolute right-0 z-50 mt-2 w-56 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-lg">
                <div className="px-2.5 py-2">
                  <p className="truncate text-sm font-medium text-neutral-900">
                    {user.name}
                  </p>
                  <p className="truncate text-xs text-neutral-500">
                    {user.email}
                  </p>
                  <span className="mt-1.5 inline-flex rounded-md bg-[var(--brand-primary)]/10 px-2 py-0.5 text-[11px] font-medium text-black">
                    {ROLE_LABELS[user.role] ?? user.role}
                  </span>
                </div>
                <div className="my-1 border-t border-neutral-100" />
                <button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-neutral-700 hover:bg-neutral-50">
                  <User size={15} /> Profile
                </button>
                <button className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-neutral-700 hover:bg-neutral-50">
                  <HelpCircle size={15} /> Help
                </button>
                <div className="my-1 border-t border-neutral-100" />
                <form action={logout}>
                  <button
                    type="submit"
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut size={15} /> Log out
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export default function AdminShell({ user, data, children }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <UserProvider user={user}>
      <AdminDataProvider payload={data}>
      <GroupingSync />
      <div
        className="flex h-full min-h-screen w-full bg-neutral-50 text-neutral-900"
        style={{ fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif" }}
      >
        <aside
          className={cn(
            "hidden shrink-0 border-r border-neutral-200 bg-white transition-[width] duration-200 md:block",
            collapsed ? "w-[68px]" : "w-60",
          )}
        >
          <Suspense fallback={null}>
            <SidebarContent collapsed={collapsed} user={user} />
          </Suspense>
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <button
              aria-label="Close menu"
              className="absolute inset-0 bg-neutral-900/40"
              onClick={() => setMobileOpen(false)}
            />
            <div className="absolute inset-y-0 left-0 w-64 bg-white shadow-xl">
              <div className="flex items-center justify-end px-3 pt-3">
                <button
                  onClick={() => setMobileOpen(false)}
                  className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
                >
                  <X size={18} />
                </button>
              </div>
              <Suspense fallback={null}>
                <SidebarContent
                  user={user}
                  collapsed={false}
                  onNavigate={() => setMobileOpen(false)}
                />
              </Suspense>
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <Header
            collapsed={collapsed}
            setCollapsed={setCollapsed}
            setMobileOpen={setMobileOpen}
            user={user}
          />
          <main className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="mx-auto max-w-7xl">
              <Suspense fallback={null}>
                <AccessDeniedNotice />
              </Suspense>
              {children}
            </div>
          </main>
        </div>
      </div>
      </AdminDataProvider>
    </UserProvider>
  );
}
