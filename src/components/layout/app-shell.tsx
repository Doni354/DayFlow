"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  Calendar,
  CheckSquare,
  LogIn,
  LogOut,
  Menu,
  MessageSquareText,
  Settings,
  X,
} from "lucide-react";
import { useSession } from "@/components/layout/session-context";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/", label: "Plan", icon: MessageSquareText },
  { href: "/calendar", label: "Calendar", icon: Calendar },
  { href: "/tasks", label: "Tasks", icon: CheckSquare },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { session, loading, signOut } = useSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const isStudioHome = pathname === "/";

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)] text-[var(--foreground)]">
      {/* Slim 56px Top Workspace Bar */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)]/95 px-4 backdrop-blur-xs sm:px-6">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface-muted)] md:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>

            <Link href="/" className="flex items-center gap-2">
              <Image
                src="/logo-120.png"
                alt="Dayflow logo"
                width={28}
                height={28}
                className="h-7 w-7 rounded-lg shadow-2xs"
                priority
              />
              <span className="text-sm font-semibold tracking-tight text-[var(--foreground)]">
                Dayflow
              </span>
            </Link>
          </div>

          <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors",
                    active
                      ? "bg-[var(--surface-muted)] text-[var(--foreground)]"
                      : "text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)]/60 hover:text-[var(--foreground)]",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-3 text-[11px] text-[var(--muted-foreground)] xl:flex">
            <Link href="/privacy" className="hover:text-[var(--foreground)] hover:underline">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-[var(--foreground)] hover:underline">
              Terms
            </Link>
          </div>

          {loading ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
              <progress aria-label="Checking session" className="loading-spinner" />
            </span>
          ) : session?.authenticated ? (
            <>
              <span
                className={cn(
                  "hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex",
                  session.calendarConnected
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-amber-800",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    session.calendarConnected ? "bg-emerald-500" : "bg-amber-500",
                  )}
                  aria-hidden="true"
                />
                <span>
                  {session.calendarConnected
                    ? session.googleEmail ?? "Calendar Synced"
                    : "Calendar Disconnected"}
                </span>
              </span>

              <Button
                variant="ghost"
                size="sm"
                onClick={handleSignOut}
                disabled={signingOut}
                className="h-8 min-h-8 px-2.5 text-xs"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {signingOut ? "Signing out…" : "Sign out"}
                </span>
              </Button>
            </>
          ) : (
            <a
              href={`/api/auth/google?returnTo=${encodeURIComponent(pathname || "/")}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-xs font-medium text-white shadow-xs transition-colors hover:bg-[var(--accent-hover)]"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Connect Google</span>
            </a>
          )}
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-64 max-w-[80vw] flex-col border-r border-[var(--border)] bg-[var(--surface)] shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-[var(--border)] px-4">
              <div className="flex items-center gap-2">
                <Image
                  src="/logo-120.png"
                  alt="Dayflow logo"
                  width={26}
                  height={26}
                  className="h-6.5 w-6.5 rounded-lg"
                />
                <span className="text-sm font-semibold">Dayflow</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-[var(--surface-muted)] text-[var(--foreground)]"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)]/60 hover:text-[var(--foreground)]",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="flex items-center gap-4 border-t border-[var(--border)] px-5 py-3 text-xs text-[var(--muted-foreground)]">
              <Link href="/privacy" onClick={() => setMobileOpen(false)}>
                Privacy Policy
              </Link>
              <Link href="/terms" onClick={() => setMobileOpen(false)}>
                Terms
              </Link>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Main Content */}
      {isStudioHome ? (
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
      ) : (
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </main>
      )}
    </div>
  );
}
