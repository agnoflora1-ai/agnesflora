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

const IST_OFFSET_MS = 330 * 60_000; // UTC+05:30

function isoToIstInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
}

function istInputToIso(val: string): string | null {
  if (!val) return null;
  // Interpret YYYY-MM-DDTHH:mm explicitly as Asia/Kolkata (IST, +05:30)
  const d = new Date(`${val}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function formatDurationLabel(startVal: string, endVal: string): string | null {
  const sIso = istInputToIso(startVal);
  const eIso = istInputToIso(endVal);
  if (!sIso || !eIso) return null;
  const s = new Date(sIso).getTime();
  const e = new Date(eIso).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return null;
  const mins = Math.round((e - s) / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export default function AdminOperationsPage() {
  const { accessToken } = useAuth();
  const [health, setHealth] = useState<HealthItem[]>([]);
  const [releases, setReleases] = useState<Array<Record<string, unknown>>>([]);
  const [events, setEvents] = useState<SecurityEventItem[]>([]);
  const [webMaint, setWebMaint] = useState(false);
  const [portalMaint, setPortalMaint] = useState(false);
  const [mobileMaint, setMobileMaint] = useState(false);
  const [blockAccess, setBlockAccess] = useState(false);
  const [maintMsg, setMaintMsg] = useState("");
  const [schedStart, setSchedStart] = useState("");
  const [schedEnd, setSchedEnd] = useState("");
  const [windowStatus, setWindowStatus] = useState("INACTIVE");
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
      setPortalMaint(Boolean(m.data.portal_enabled));
      setMobileMaint(Boolean(m.data.mobile_enabled));
      setBlockAccess(Boolean(m.data.block_access));
      setMaintMsg(m.data.message ?? "");
      setSchedStart(isoToIstInput(m.data.scheduled_start_at));
      setSchedEnd(isoToIstInput(m.data.scheduled_end_at ?? m.data.expected_completion_at));
      setWindowStatus(m.data.window_status ?? "INACTIVE");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load operations telemetry.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyDurationPreset = (minutes: number) => {
    const startIso = istInputToIso(schedStart) ?? new Date().toISOString();
    const baseMs = new Date(startIso).getTime();
    const endIso = new Date(baseMs + minutes * 60_000).toISOString();
    if (!schedStart) setSchedStart(isoToIstInput(startIso));
    setSchedEnd(isoToIstInput(endIso));
  };

  const handleSaveMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSavingMaint(true);
    setError(null);
    setNotice(null);
    const startIso = istInputToIso(schedStart);
    const endIso = istInputToIso(schedEnd);
    if (startIso && endIso && new Date(endIso) <= new Date(startIso)) {
      setError("Scheduled end time must be after the start time.");
      setSavingMaint(false);
      return;
    }
    try {
      await updateAdminMaintenance(accessToken, {
        web_enabled: webMaint,
        portal_enabled: portalMaint,
        mobile_enabled: mobileMaint,
        block_access: blockAccess,
        message: maintMsg.trim() || undefined,
        scheduled_start_at: startIso,
        scheduled_end_at: endIso,
        clear_schedule: !startIso && !endIso,
      });
      setNotice("Maintenance mode & schedule saved. Active banners/lockout update immediately.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update maintenance settings.");
    } finally {
      setSavingMaint(false);
    }
  };

  const handleBringBackOnline = async () => {
    if (!accessToken) return;
    setSavingMaint(true);
    setError(null);
    setNotice(null);
    try {
      await updateAdminMaintenance(accessToken, {
        web_enabled: false,
        portal_enabled: false,
        mobile_enabled: false,
        block_access: false,
        clear_schedule: true,
      });
      setNotice("All platforms are back online immediately.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to restore platforms.");
    } finally {
      setSavingMaint(false);
    }
  };

  const durationLabel = formatDurationLabel(schedStart, schedEnd);

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">System Health &amp; APK Releases</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Monitor backend services, review Android APK releases, inspect security events, and
            schedule maintenance banners across Web, Portal, and Mobile.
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-2xl font-semibold">Maintenance Mode</h2>
              <div className="flex items-center gap-2">
                {durationLabel && (
                  <span className="rounded-full border border-[var(--border)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                    Duration: {durationLabel}
                  </span>
                )}
                <StatusBadge status={windowStatus === "INACTIVE" ? "DRAFT" : windowStatus} />
              </div>
            </div>

            <form onSubmit={(e) => void handleSaveMaintenance(e)} className="mt-4 space-y-4">
              <div className="flex flex-wrap gap-x-6 gap-y-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={webMaint}
                    onChange={(e) => setWebMaint(e.target.checked)}
                    className="h-4 w-4 accent-forest"
                  />
                  Public Website
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={portalMaint}
                    onChange={(e) => setPortalMaint(e.target.checked)}
                    className="h-4 w-4 accent-forest"
                  />
                  Web Portal
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={mobileMaint}
                    onChange={(e) => setMobileMaint(e.target.checked)}
                    className="h-4 w-4 accent-forest"
                  />
                  Android App
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    Scheduled From (IST — UTC+05:30, optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={schedStart}
                    onChange={(e) => setSchedStart(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                    Scheduled To (IST — UTC+05:30, optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={schedEnd}
                    onChange={(e) => setSchedEnd(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[var(--text-muted)]">Quick duration:</span>
                {[
                  { label: "30 min", mins: 30 },
                  { label: "1 hr", mins: 60 },
                  { label: "2 hr", mins: 120 },
                  { label: "4 hr", mins: 240 },
                ].map((p) => (
                  <button
                    key={p.mins}
                    type="button"
                    onClick={() => applyDurationPreset(p.mins)}
                    className="rounded-full border border-[var(--border)] px-3 py-1 font-semibold hover:bg-[var(--surface-elevated)]"
                  >
                    {p.label}
                  </button>
                ))}
                {(schedStart || schedEnd) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSchedStart("");
                      setSchedEnd("");
                    }}
                    className="rounded-full border border-red-500/30 px-3 py-1 font-semibold text-red-700 hover:bg-red-500/10 dark:text-red-300"
                  >
                    Clear Schedule
                  </button>
                )}
              </div>

              <input
                type="text"
                value={maintMsg}
                onChange={(e) => setMaintMsg(e.target.value)}
                placeholder="Banner message shown to visitors and users (min 4 chars)..."
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-sm"
              />
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-sm">
                <input
                  type="checkbox"
                  checked={blockAccess}
                  onChange={(e) => setBlockAccess(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-red-600"
                />
                <div>
                  <span className="font-semibold text-red-800 dark:text-red-200">
                    Full Shutdown (Block Access During ACTIVE Window)
                  </span>
                  <p className="mt-0.5 text-xs text-red-700/90 dark:text-red-300/90">
                    When unchecked, shows a soft warning banner only. When checked, replaces the
                    selected platform(s) with a full-screen offline page + countdown and returns
                    HTTP 503 on user APIs while keeping Super Admin access unlocked.
                  </p>
                </div>
              </label>

              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  disabled={savingMaint}
                  className="rounded-full bg-forest px-5 py-2 text-xs font-semibold text-ivory disabled:opacity-50"
                >
                  {savingMaint ? "Saving…" : "Save Maintenance Settings"}
                </button>
                {(webMaint || portalMaint || mobileMaint || blockAccess) && (
                  <button
                    type="button"
                    disabled={savingMaint}
                    onClick={() => void handleBringBackOnline()}
                    className="rounded-full border border-emeraldBrand/50 px-5 py-2 text-xs font-semibold text-emeraldBrand hover:bg-emeraldBrand/10 disabled:opacity-50 dark:text-emeraldBrand-dark"
                  >
                    Bring Back Online Now
                  </button>
                )}
              </div>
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
