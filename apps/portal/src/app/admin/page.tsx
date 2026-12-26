"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, RefreshCw } from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { fetchAdminDashboard } from "@/lib/api";

interface DashboardData {
  admin_name?: string;
  user_stats?: {
    total_users?: number;
    total_students?: number;
    total_teachers?: number;
    active_users?: number;
    inactive_users?: number;
  };
  plant_stats?: {
    total_plants?: number;
    approved_plants?: number;
    pending_submissions?: number;
    rejected_submissions?: number;
    archived_plants?: number;
  };
  website_stats?: {
    qr_scans?: number;
  };
  system_summary?: {
    overall_status?: string;
    redis_status?: string;
    database_status?: string;
  };
  recent_audit_logs?: Array<{
    id: string;
    action: string;
    entity_type: string;
    actor_role: string;
    created_at: string;
  }>;
}

export default function AdminOverviewPage() {
  const { accessToken, profile } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminDashboard(accessToken);
      setData(res.data as DashboardData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load platform overview.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const userStats = data?.user_stats;
  const plantStats = data?.plant_stats;
  const systemSummary = data?.system_summary;
  const auditLogs = data?.recent_audit_logs ?? [];

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">Super Admin Overview</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Welcome, {data?.admin_name || profile?.full_name}. Real-time platform status and
            administrative metrics.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-xs font-semibold hover:bg-[var(--surface-elevated)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && !data ? (
        <p className="mt-8 text-sm text-[var(--text-muted)]">Loading platform telemetry…</p>
      ) : (
        <div className="mt-6 space-y-6">
          {/* System Status Strip */}
          <div className="portal-card flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Platform Health
              </span>
              <StatusBadge status={systemSummary?.overall_status ?? "UNKNOWN"} />
            </div>
            <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)]">
              <span>
                Database:{" "}
                <strong className="font-mono uppercase">
                  {systemSummary?.database_status ?? "unknown"}
                </strong>
              </span>
              <span>
                Redis:{" "}
                <strong className="font-mono uppercase">
                  {systemSummary?.redis_status ?? "unknown"}
                </strong>
              </span>
              <span>
                Total QR Scans:{" "}
                <strong className="font-mono">{data?.website_stats?.qr_scans ?? 0}</strong>
              </span>
            </div>
            <Link
              href="/admin/operations"
              className="inline-flex items-center gap-1 text-xs font-semibold text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
            >
              System &amp; APKs <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {/* Users & Plants KPI Grids */}
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="portal-card p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-2xl font-semibold">User Accounts</h2>
                <Link
                  href="/admin/users"
                  className="text-xs font-semibold text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                >
                  Manage Users
                </Link>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  { label: "Total Users", value: userStats?.total_users ?? 0 },
                  { label: "Students", value: userStats?.total_students ?? 0 },
                  { label: "Teachers", value: userStats?.total_teachers ?? 0 },
                  { label: "Active", value: userStats?.active_users ?? 0 },
                  { label: "Inactive", value: userStats?.inactive_users ?? 0 },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 text-center"
                  >
                    <p className="font-display text-3xl font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
                      {s.value}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">{s.label}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="portal-card p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-2xl font-semibold">Botanical Records</h2>
                <div className="flex items-center gap-3">
                  <Link
                    href="/teacher/submissions"
                    className="text-xs font-semibold text-amber-700 hover:underline dark:text-amber-300"
                  >
                    Review Submissions
                  </Link>
                  <Link
                    href="/admin/plants"
                    className="text-xs font-semibold text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                  >
                    View All Plants
                  </Link>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  { label: "Total Plants", value: plantStats?.total_plants ?? 0 },
                  { label: "Approved", value: plantStats?.approved_plants ?? 0 },
                  { label: "Pending Review", value: plantStats?.pending_submissions ?? 0 },
                  { label: "Rejected", value: plantStats?.rejected_submissions ?? 0 },
                  { label: "Archived", value: plantStats?.archived_plants ?? 0 },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 text-center"
                  >
                    <p className="font-display text-3xl font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
                      {s.value}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--text-muted)]">{s.label}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Quick Shortcuts */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              { href: "/teacher/submissions", label: "Review Submissions" },
              { href: "/admin/qr", label: "QR & Bulk Exports" },
              { href: "/admin/glossary", label: "Botanical Glossary" },
              { href: "/admin/intelligence", label: "AI & Data Quality" },
              { href: "/admin/operations", label: "APKs & Maintenance" },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="portal-card flex items-center justify-between p-4 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
              >
                {item.label}
                <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              </Link>
            ))}
          </div>

          {/* Recent Audit Logs */}
          <section className="portal-card p-6">
            <h2 className="font-display text-2xl font-semibold">Recent Audit Activity</h2>
            {auditLogs.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--text-muted)]">No audit events recorded yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                      <th className="pb-2 pr-4 font-semibold">Action</th>
                      <th className="pb-2 pr-4 font-semibold">Entity</th>
                      <th className="pb-2 pr-4 font-semibold">Actor Role</th>
                      <th className="pb-2 font-semibold">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 pr-4 font-mono text-[11px]">{log.action}</td>
                        <td className="py-2.5 pr-4 text-[var(--text-secondary)]">
                          {log.entity_type}
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-[10px]">{log.actor_role}</td>
                        <td className="py-2.5 text-[var(--text-muted)]">
                          {log.created_at ? new Date(log.created_at).toLocaleString() : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </PortalShell>
  );
}
