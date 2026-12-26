"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import {
  fetchAdminMaintenance,
  fetchAdminReleases,
  fetchAdminSecurityEvents,
  fetchAdminSystemHealth,
  updateAdminMaintenance,
} from "@/lib/api";

interface HealthItem {
  service: string;
  status: string;
  latency_ms?: number | null;
  detail?: string | null;
}

interface SecurityEventItem {
  id: string;
  event_type: string;
  severity: string;
  outcome: string;
  created_at: string;
}

export default function AdminOperationsPage() {
  const { accessToken } = useAuth();
  const [health, setHealth] = useState<HealthItem[]>([]);
  const [releases, setReleases] = useState<Array<Record<string, unknown>>>([]);
  const [events, setEvents] = useState<SecurityEventItem[]>([]);
  const [webMaint, setWebMaint] = useState(false);
  const [mobileMaint, setMobileMaint] = useState(false);
  const [maintMsg, setMaintMsg] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingMaint, setSavingMaint] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const [h, r, e, m] = await Promise.all([
        fetchAdminSystemHealth(accessToken),
        fetchAdminReleases(accessToken),
        fetchAdminSecurityEvents(accessToken),
        fetchAdminMaintenance(accessToken),
      ]);
      setHealth(h.data);
      setReleases(r.data);
      setEvents(e.data);
      setWebMaint(Boolean(m.data.web_enabled));
      setMobileMaint(Boolean(m.data.mobile_enabled));
      setMaintMsg(m.data.message ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load operations telemetry.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSavingMaint(true);
    setError(null);
    setNotice(null);
    try {
      await updateAdminMaintenance(accessToken, {
        web_enabled: webMaint,
        mobile_enabled: mobileMaint,
        message: maintMsg.trim() || undefined,
      });
      setNotice("Maintenance mode settings saved and logged to security events.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update maintenance settings.");
    } finally {
      setSavingMaint(false);
    }
  };

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">System Health &amp; APK Releases</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Monitor backend services, review Android APK releases, inspect security events, and
            toggle maintenance banners.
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
      {notice && (
        <div className="mt-4 rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs text-emeraldBrand dark:text-emeraldBrand-dark">
          {notice}
        </div>
      )}

      {loading && health.length === 0 ? (
        <p className="mt-8 text-sm text-[var(--text-muted)]">Checking live services…</p>
      ) : (
        <div className="mt-6 space-y-6">
          {/* Service Health */}
          <section className="portal-card p-6">
            <h2 className="font-display text-2xl font-semibold">Service Health</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {health.map((item) => (
                <div
                  key={item.service}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{item.service}</p>
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="mt-2 font-mono text-[11px] text-[var(--text-muted)]">
                    {item.latency_ms != null ? `${item.latency_ms} ms · ` : ""}
                    {item.detail || "—"}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Maintenance Mode */}
          <section className="portal-card p-6">
            <h2 className="font-display text-2xl font-semibold">Maintenance Mode</h2>
            <form onSubmit={(e) => void handleSaveMaintenance(e)} className="mt-4 space-y-4">
              <div className="flex flex-wrap gap-6">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={webMaint}
                    onChange={(e) => setWebMaint(e.target.checked)}
                    className="h-4 w-4 accent-forest"
                  />
                  Public Website Maintenance Banner
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={mobileMaint}
                    onChange={(e) => setMobileMaint(e.target.checked)}
                    className="h-4 w-4 accent-forest"
                  />
                  Android App Maintenance Banner
                </label>
              </div>
              <input
                type="text"
                value={maintMsg}
                onChange={(e) => setMaintMsg(e.target.value)}
                placeholder="Banner message shown to visitors and mobile users (min 4 chars)..."
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={savingMaint}
                className="rounded-full bg-forest px-5 py-2 text-xs font-semibold text-ivory disabled:opacity-50"
              >
                {savingMaint ? "Saving…" : "Save Maintenance Settings"}
              </button>
            </form>
          </section>

          {/* APK Releases */}
          <section className="portal-card p-6">
            <h2 className="font-display text-2xl font-semibold">Android APK Releases</h2>
            {releases.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--text-muted)]">No APK releases registered yet.</p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {releases.map((rel) => (
                  <div
                    key={String(rel.id)}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
                  >
                    <div>
                      <p className="text-sm font-semibold">
                        v{String(rel.version_name ?? "?")} (code {String(rel.version_code ?? "?")})
                        {Boolean(rel.is_mandatory) && (
                          <span className="ml-2 rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-[10px] text-red-700 dark:text-red-300">
                            MANDATORY
                          </span>
                        )}
                      </p>
                      <p className="font-mono text-[10px] text-[var(--text-muted)]">
                        Channel: {String(rel.channel ?? "production")} · Rollout:{" "}
                        {String(rel.rollout_percentage ?? 100)}% · Audience:{" "}
                        {String(rel.target_audience ?? "ALL")}
                      </p>
                    </div>
                    <StatusBadge status={String(rel.status ?? "DRAFT")} />
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Security Events */}
          <section className="portal-card p-6">
            <h2 className="font-display text-2xl font-semibold">Recent Security Events</h2>
            {events.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--text-muted)]">No security events logged.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--text-muted)]">
                      <th className="pb-2 pr-4 font-semibold">Event</th>
                      <th className="pb-2 pr-4 font-semibold">Severity</th>
                      <th className="pb-2 pr-4 font-semibold">Outcome</th>
                      <th className="pb-2 font-semibold">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {events.slice(0, 25).map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-2.5 pr-4 font-mono text-[11px]">{ev.event_type}</td>
                        <td className="py-2.5 pr-4 font-mono text-[10px]">{ev.severity}</td>
                        <td className="py-2.5 pr-4 font-mono text-[10px]">{ev.outcome}</td>
                        <td className="py-2.5 text-[var(--text-muted)]">
                          {ev.created_at ? new Date(ev.created_at).toLocaleString() : "—"}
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
