"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { acknowledgeSecurityIncident, fetchSecurityIncidents, resolveSecurityIncident } from "@/lib/api";

export default function SecurityIncidentsPage() {
  const { accessToken } = useAuth();
  const [incidents, setIncidents] = useState<Array<Record<string, unknown>>>([]);
  const [severity, setSeverity] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      setIncidents((await fetchSecurityIncidents(accessToken, statusFilter, severity)).data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load incidents.");
    } finally {
      setLoading(false);
    }
  }, [accessToken, severity, statusFilter]);

  useEffect(() => { void load(); }, [load]);

  const act = async (id: string, action: "ack" | "resolve") => {
    if (!accessToken) return;
    try {
      if (action === "ack") await acknowledgeSecurityIncident(accessToken, id);
      else await resolveSecurityIncident(accessToken, id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Incident action failed.");
    }
  };

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="font-display text-4xl font-semibold">Security Incidents</h1><p className="text-sm text-[var(--text-secondary)]">Review, acknowledge and resolve security incidents.</p></div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-xs font-semibold"><RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh</button>
      </div>
      {error && <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700">{error}</div>}
      <div className="mt-5 flex gap-2">
        <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"><option value="">All severities</option>{["INFORMATIONAL","LOW","MEDIUM","HIGH","CRITICAL"].map((v) => <option key={v}>{v}</option>)}</select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"><option value="">All statuses</option>{["OPEN","ACKNOWLEDGED","RESOLVED","REOPENED"].map((v) => <option key={v}>{v}</option>)}</select>
      </div>
      <section className="portal-card mt-4 overflow-x-auto p-4">
        {incidents.length === 0 ? <p className="p-3 text-sm text-[var(--text-muted)]">{loading ? "Loading incidents…" : "No incidents found."}</p> :
          <table className="w-full text-left text-xs"><thead><tr className="border-b border-[var(--border)]"><th className="p-2">Incident</th><th>Severity</th><th>Status</th><th>Category</th><th>Created</th><th>Actions</th></tr></thead>
            <tbody>{incidents.map((item) => <tr key={String(item.id)} className="border-b border-[var(--border)]"><td className="p-2 font-mono">{String(item.incident_number ?? item.id)}</td><td>{String(item.severity)}</td><td>{String(item.status)}</td><td>{String(item.category ?? "—")}</td><td>{item.created_at ? new Date(String(item.created_at)).toLocaleString() : "—"}</td><td className="space-x-2 py-2">{item.status !== "ACKNOWLEDGED" && item.status !== "RESOLVED" && <button onClick={() => void act(String(item.id), "ack")} className="rounded-lg border px-2 py-1">Acknowledge</button>}<button onClick={() => void act(String(item.id), "resolve")} className="rounded-lg border px-2 py-1">Resolve</button></td></tr>)}</tbody>
          </table>}
      </section>
    </PortalShell>
  );
}
