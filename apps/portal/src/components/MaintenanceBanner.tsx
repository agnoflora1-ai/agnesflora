"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, Clock } from "lucide-react";
import { API_BASE_URL } from "@/lib/api";

interface SystemStatus {
  portal_maintenance?: boolean;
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

export function MaintenanceBanner() {
  const [status, setStatus] = useState<SystemStatus | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      fetch(`${API_BASE_URL}/api/v1/public/system-status`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (active && json?.data) {
            setStatus(json.data as SystemStatus);
          }
        })
        .catch(() => undefined);
    };
    load();
    const id = window.setInterval(load, 60_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  if (!status?.portal_maintenance) return null;
  if (status.window_status === "ENDED" || status.window_status === "INACTIVE") return null;

  const isScheduled = status.window_status === "SCHEDULED";
  const from = formatLocal(status.scheduled_start_at);
  const to = formatLocal(status.scheduled_end_at || status.expected_completion_at);
  const duration = formatDuration(status.duration_minutes);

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
