"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, RefreshCw, ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { fetchBlockedIPs, fetchSecurityOverview } from "@/lib/api";

interface SecurityOverviewData {
  overall_status?: string;
  source?: string;
  collected_at?: string;
  active_security_incidents?: number;
  frontend_availability?: string;
  backend_availability?: string;
  database?: { status?: string };
  redis?: { status?: string };
  resources?: {
    cpu_percent?: number | null;
    ram_percent?: number | null;
    process_ram_mb?: number | null;
    available_ram_mb?: number | null;
    disk_percent?: number | null;
  };
}

export default function SecurityCentrePage() {
  const { accessToken } = useAuth();
  const [data, setData] = useState<SecurityOverviewData | null>(null);
  const [blocked, setBlocked] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const [overview, blocks] = await Promise.all([
        fetchSecurityOverview(accessToken),
        fetchBlockedIPs(accessToken),
      ]);
      setData(overview.data as SecurityOverviewData);
      setBlocked(blocks.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load security telemetry.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const resources = (data?.resources ?? {}) as Record<string, unknown>;
  const metrics = [
    ["CPU", resources.cpu_percent == null ? "Unavailable" : `${resources.cpu_percent}%`],
    ["RAM", resources.ram_percent == null ? "Unavailable" : `${resources.ram_percent}%`],
    ["Process memory", resources.process_ram_mb == null ? "Unavailable" : `${resources.process_ram_mb} MB`],
    ["Available memory", resources.available_ram_mb == null ? "Unavailable" : `${resources.available_ram_mb} MB`],
    ["Disk", resources.disk_percent == null ? "Unavailable" : `${resources.disk_percent}%`],
  ];

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">Security Centre</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Real infrastructure telemetry and incident controls. Unavailable measurements are never substituted with estimates.
          </p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-xs font-semibold">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {error && <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700">{error}</div>}

      {loading && !data ? (
        <p className="mt-8 text-sm text-[var(--text-muted)]">Loading live security telemetry…</p>
      ) : (
        <div className="mt-6 space-y-6">
          <section className="portal-card p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Activity className="h-5 w-5 text-emeraldBrand" />
                <div>
                  <p className="text-xs text-[var(--text-muted)]">Overall status</p>
                  <p className="font-display text-2xl font-semibold">{String(data?.overall_status ?? "UNAVAILABLE")}</p>
                </div>
              </div>
              <p className="text-xs text-[var(--text-muted)]">Source: {String(data?.source ?? "Unavailable")} · {String(data?.collected_at ?? "")}</p>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {metrics.map(([label, value]) => (
                <div key={label} className="rounded-xl border border-[var(--border)] p-4">
                  <p className="text-[11px] text-[var(--text-muted)]">{label}</p>
                  <p className="mt-1 font-mono text-lg font-semibold">{value}</p>
                </div>
              ))}
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            {[
              ["Database", data?.database],
              ["Redis", data?.redis],
              ["Backend", data?.backend_availability],
            ].map(([label, value]) => (
              <section key={String(label)} className="portal-card p-5">
                <p className="text-xs text-[var(--text-muted)]">{String(label)}</p>
                <p className="mt-1 font-mono text-sm font-semibold">
                  {typeof value === "object" ? String((value as Record<string, unknown>).status ?? "unavailable") : String(value ?? "Unavailable")}
                </p>
              </section>
            ))}
          </div>

          <section className="portal-card p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold">Security Operations</h2>
              <ShieldAlert className="h-5 w-5 text-amber-600" />
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Link href="/admin/security/incidents" className="rounded-xl border border-[var(--border)] p-4 text-sm font-semibold hover:bg-[var(--surface-elevated)]">
                Incidents · {String(data?.active_security_incidents ?? 0)} active
              </Link>
              <Link href="/admin/security/load-testing" className="rounded-xl border border-[var(--border)] p-4 text-sm font-semibold hover:bg-[var(--surface-elevated)]">
                Controlled load testing
              </Link>
              <div className="rounded-xl border border-[var(--border)] p-4 text-sm">
                <p className="text-[var(--text-muted)]">Active temporary blocks</p>
                <p className="mt-1 font-mono text-xl font-semibold">{blocked.length}</p>
              </div>
              <div className="rounded-xl border border-[var(--border)] p-4 text-sm">
                <p className="text-[var(--text-muted)]">Frontend availability</p>
                <p className="mt-1 font-semibold">{String(data?.frontend_availability ?? "Unavailable")}</p>
              </div>
            </div>
          </section>
        </div>
      )}
    </PortalShell>
  );
}
