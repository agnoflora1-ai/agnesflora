"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Clock, Leaf, RefreshCw, ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { API_BASE_URL } from "@/lib/api";

interface SystemStatus {
  portal_maintenance?: boolean;
  block_access?: boolean;
  window_status?: "INACTIVE" | "SCHEDULED" | "ACTIVE" | "ENDED";
  duration_minutes?: number | null;
  message?: string | null;
  scheduled_start_at?: string | null;
  scheduled_end_at?: string | null;
  expected_completion_at?: string | null;
}

function formatDuration(mins?: number | null): string | null {
  if (!mins || mins <= 0) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function formatLocal(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return (
    d.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }) + " IST"
  );
}

function formatCountdown(targetIso?: string | null, nowMs?: number): string | null {
  if (!targetIso || !nowMs) return null;
  const target = new Date(targetIso).getTime();
  if (Number.isNaN(target)) return null;
  const diffSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  if (diffSec === 0) return "00:00:00";
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function MaintenanceBanner() {
  const { profile } = useAuth();
  const isSuperAdmin = profile?.role === "SUPER_ADMIN";
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [checking, setChecking] = useState(false);
  const [adminBypassDismissed, setAdminBypassDismissed] = useState(false);

  const fetchStatus = async () => {
    try {
      const r = await fetch(`${API_BASE_URL}/api/v1/public/system-status`, { cache: "no-store" });
      if (!r.ok) return;
      const json = (await r.json()) as { data?: SystemStatus };
      if (json?.data) setStatus(json.data);
    } catch {
      // ignore transient network errors
    }
  };

  useEffect(() => {
    void fetchStatus();
    const id = window.setInterval(() => void fetchStatus(), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const isHardShutdown =
    Boolean(status?.portal_maintenance) &&
    Boolean(status?.block_access) &&
    status?.window_status === "ACTIVE";

  useEffect(() => {
    if (!isHardShutdown || isSuperAdmin) return;
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [isHardShutdown, isSuperAdmin]);

  if (!status?.portal_maintenance) return null;
  if (status.window_status === "ENDED" || status.window_status === "INACTIVE") return null;

  const isScheduled = status.window_status === "SCHEDULED";
  const from = formatLocal(status.scheduled_start_at);
  const endIso = status.scheduled_end_at || status.expected_completion_at;
  const to = formatLocal(endIso);
  const duration = formatDuration(status.duration_minutes);
  const countdown = formatCountdown(endIso, nowMs);

  // Super Admin is NEVER locked out — show a compact admin status bar instead
  if (isHardShutdown && isSuperAdmin) {
    return (
      <div
        role="status"
        className="w-full border-b border-red-600/40 bg-red-950 px-4 py-2 text-center text-xs text-red-100"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <ShieldAlert className="h-4 w-4 text-red-300" />
            Full Shutdown ACTIVE — Super Admin Bypass
          </span>
          {to && <span className="font-mono text-[11px] opacity-85">Until {to}</span>}
          <Link href="/admin/operations" className="font-semibold underline hover:text-white">
            Manage / Bring Back Online →
          </Link>
        </div>
      </div>
    );
  }

  // Full-screen lockout overlay for Students, Teachers, and signed-out visitors
  if (isHardShutdown && !adminBypassDismissed) {
    return (
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label="AgnesFlora portal offline for maintenance"
        className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-[#0D3B2E] px-6 text-center text-[#F8F6F0]"
      >
        <div className="w-full max-w-lg rounded-[32px] border border-[#B8974E]/40 bg-[#0A2E24]/95 p-8 shadow-2xl sm:p-10">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#B8974E]/50 bg-[#0D3B2E]">
            <Leaf className="h-8 w-8 text-[#B8974E]" strokeWidth={1.6} />
          </div>
          <p className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-red-500/20 px-3.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-red-200">
            <ShieldAlert className="h-3.5 w-3.5" /> Portal Offline
          </p>
          <h1 className="mt-4 font-display text-4xl font-semibold">
            Scheduled Maintenance
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#D8E5DD]">
            {status.message ||
              "The AgnesFlora portal is temporarily offline for scheduled maintenance. Please check back shortly."}
          </p>

          {countdown && (
            <div className="mt-6 rounded-2xl border border-[#B8974E]/30 bg-black/20 p-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#B8974E]">
                Estimated Time Remaining
              </p>
              <p className="mt-1 font-mono text-4xl font-semibold tracking-wider text-white">
                {countdown}
              </p>
            </div>
          )}

          {(from || to) && (
            <p className="mt-4 font-mono text-xs text-[#C4D6CC]">
              {from && to ? `${from} → ${to}` : to ? `Expected back: ${to}` : `Started: ${from}`}
              {duration ? ` (${duration})` : ""}
            </p>
          )}

          <div className="mt-7 flex flex-col items-center gap-3">
            <button
              type="button"
              disabled={checking}
              onClick={async () => {
                setChecking(true);
                await fetchStatus();
                setChecking(false);
              }}
              className="inline-flex items-center gap-2 rounded-full bg-[#B8974E] px-6 py-2.5 text-sm font-semibold text-[#0D3B2E] transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
              {checking ? "Checking…" : "Check Again"}
            </button>
            {!profile && (
              <button
                type="button"
                onClick={() => setAdminBypassDismissed(true)}
                className="text-[11px] text-[#C4D6CC]/80 underline hover:text-white"
              >
                Super Admin emergency sign-in
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className={`w-full border-b px-4 py-2.5 text-center text-xs sm:text-sm ${
        isScheduled
          ? "border-amber-500/35 bg-amber-50 text-amber-950 dark:bg-amber-950/60 dark:text-amber-100"
          : "border-red-500/35 bg-red-50 text-red-950 dark:bg-red-950/60 dark:text-red-100"
      }`}
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          {isScheduled ? (
            <Clock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-300" />
          )}
          {isScheduled ? "Scheduled Portal Maintenance:" : "Portal Maintenance in Progress:"}
        </span>
        <span>
          {status.message || "AgnesFlora is undergoing scheduled maintenance. Please check back shortly."}
        </span>
        {(from || to) && (
          <span className="font-mono text-[11px] opacity-85">
            {from && to ? `${from} → ${to}` : from ? `From ${from}` : `Until ${to}`}
            {duration ? ` (${duration})` : ""}
          </span>
        )}
      </div>
    </div>
  );
}
