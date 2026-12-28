"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  KeyRound,
  Leaf,
  LogOut,
  MapPin,
  Menu,
  Moon,
  PlusCircle,
  QrCode,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  X,
  Activity,
} from "lucide-react";
import type { AppRole } from "@agnesflora/shared-types";
import { useAuth } from "@/components/AuthContext";
import { MaintenanceBanner } from "@/components/MaintenanceBanner";
import { PUBLIC_SITE_URL } from "@/lib/api";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ROLE_NAV: Record<AppRole, NavItem[]> = {
  STUDENT: [
    { href: "/student", label: "Dashboard", icon: Leaf },
    { href: "/student/add-plant", label: "Add Plant", icon: PlusCircle },
    { href: "/student/my-plants", label: "My Plants", icon: ClipboardCheck },
    { href: "/notifications", label: "Notifications", icon: Bell },
    { href: "/change-password", label: "Change Password", icon: KeyRound },
  ],
  TEACHER: [
    { href: "/teacher", label: "Dashboard", icon: Leaf },
    { href: "/teacher/submissions", label: "Submissions", icon: CheckCircle2 },
    { href: "/teacher/collection", label: "Plant Collection", icon: ClipboardCheck },
    { href: "/teacher/qr", label: "QR & Bulk Labels", icon: QrCode },
    { href: "/notifications", label: "Notifications", icon: Bell },
    { href: "/change-password", label: "Change Password", icon: KeyRound },
  ],
  SUPER_ADMIN: [
    { href: "/admin", label: "Overview", icon: ShieldCheck },
    { href: "/teacher/submissions", label: "Submissions Review", icon: CheckCircle2 },
    { href: "/admin/users", label: "Users & Roles", icon: Users },
    { href: "/admin/plants", label: "All Plants", icon: Leaf },
    { href: "/admin/locations", label: "Garden Zones & GPS", icon: MapPin },
    { href: "/admin/qr", label: "QR & Bulk Exports", icon: QrCode },
    { href: "/admin/glossary", label: "Glossary", icon: BookOpen },
    { href: "/admin/intelligence", label: "AI & Quality", icon: Sparkles },
    { href: "/admin/operations", label: "System & APKs", icon: Settings },
    { href: "/admin/security", label: "Security Centre", icon: Activity },
    { href: "/notifications", label: "Notifications", icon: Bell },
    { href: "/change-password", label: "Change Password", icon: KeyRound },
  ],
};

export function PortalShell({
  allowedRoles,
  children,
}: {
  allowedRoles: AppRole[];
  children: React.ReactNode;
}) {
  const { status, profile, signOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [dark, setDark] = useState(false);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  };

  if (status === "LOADING") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-[var(--text-muted)]">Verifying your session…</p>
      </div>
    );
  }

  if (status !== "AUTHENTICATED" || !profile) {
    router.replace("/login");
    return null;
  }

  if (!allowedRoles.includes(profile.role)) {
    const fallback =
      profile.role === "SUPER_ADMIN"
        ? "/admin"
        : profile.role === "TEACHER"
          ? "/teacher"
          : "/student";
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <ShieldCheck className="h-10 w-10 text-amber-600" />
        <h1 className="mt-3 font-display text-3xl font-semibold">Access Restricted</h1>
        <p className="mt-2 max-w-md text-sm text-[var(--text-secondary)]">
          Your server-verified role ({profile.role}) does not permit access to this workspace.
        </p>
        <Link
          href={fallback}
          className="mt-5 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory"
        >
          Go to Your Dashboard
        </Link>
      </div>
    );
  }

  const navItems = ROLE_NAV[profile.role];

  return (
    <div className="flex min-h-screen">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] p-4 lg:flex">
        <Link href="/" className="flex items-center gap-2.5 px-2 py-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest text-ivory">
            <Leaf className="h-4 w-4" />
          </span>
          <div>
            <span className="block font-display text-xl font-semibold leading-none">
              AgnesFlora
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
              {profile.role.replace("_", " ")}
            </span>
          </div>
        </Link>

        <nav className="mt-6 flex-1 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-[var(--border)] pt-4">
          <a
            href={PUBLIC_SITE_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Public Garden Site
          </a>
          <div className="px-3 py-1">
            <p className="truncate text-xs font-semibold">{profile.full_name}</p>
            <p className="truncate text-[11px] text-[var(--text-muted)]">{profile.email}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] py-2 text-xs font-medium hover:bg-[var(--surface-elevated)]"
            >
              {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {dark ? "Light" : "Dark"}
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-500/30 py-2 text-xs font-semibold text-red-700 hover:bg-red-500/10 dark:text-red-300"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <MaintenanceBanner />
        <header className="flex h-14 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 lg:hidden">
          <span className="font-display text-lg font-semibold">AgnesFlora Portal</span>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="rounded-lg border border-[var(--border)] p-1.5"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </header>

        {menuOpen && (
          <nav className="border-b border-[var(--border)] bg-[var(--surface)] p-3 lg:hidden">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="block rounded-xl px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
              >
                {item.label}
              </Link>
            ))}
            <button
              type="button"
              onClick={() => void signOut()}
              className="mt-2 block w-full rounded-xl border border-red-500/30 px-3 py-2 text-left text-xs font-semibold text-red-700"
            >
              Sign Out ({profile.full_name})
            </button>
          </nav>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 p-5 sm:p-8">{children}</main>
      </div>
    </div>
  );
}
