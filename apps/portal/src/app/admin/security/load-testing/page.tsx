"use client";

import React, { useCallback, useEffect, useState } from "react";
import { cancelLoadTest, createLoadTest, fetchLoadTests } from "@/lib/api";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";

export default function LoadTestingPage() {
  const { accessToken } = useAuth();
  const [runs, setRuns] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState({
    target_url: "",
    profile: "SMOKE",
    virtual_users: 5,
    request_rate: 5,
    duration_seconds: 30,
    ramp_up_seconds: 10,
    max_request_count: 300,
  });

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      setRuns((await fetchLoadTests(accessToken)).data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load test history.");
    }
  }, [accessToken]);

  useEffect(() => { if (accessToken) void load(); }, [accessToken, load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    try {
      await createLoadTest(accessToken, form);
      setNotice(
        "Staging test authorization saved as pending. No requests were sent; execution requires an isolated load-test worker."
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create load test.");
    }
  };

  const cancel = async (id: string) => {
    if (!accessToken) return;
    try {
      await cancelLoadTest(accessToken, id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel load test.");
    }
  };

  const setNumber = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: Number(value) }));

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <h1 className="font-display text-4xl font-semibold">Controlled Load Testing</h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">Staging only. Production targets and unrestricted browser load generation are disabled.</p>
      {error && <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700">{error}</div>}
      {notice && <div className="mt-4 rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs">{notice}</div>}
      <form onSubmit={submit} className="portal-card mt-6 grid gap-4 p-6 sm:grid-cols-2">
        <label className="sm:col-span-2 text-xs font-semibold">Approved staging target
          <input required value={form.target_url} onChange={(e) => setForm({ ...form, target_url: e.target.value })} placeholder="https://staging.example.com/api/v1/health" className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-mono text-xs" />
        </label>
        <label className="text-xs font-semibold">Profile
          <select value={form.profile} onChange={(e) => setForm({ ...form, profile: e.target.value })} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
            {["SMOKE","NORMAL","CONCURRENCY","GRADUAL","ENDPOINT","RECOVERY"].map((profile) => <option key={profile}>{profile}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">Virtual users (hard limit: 10)
          <input type="number" min="1" max="10" value={form.virtual_users} onChange={(e) => setNumber("virtual_users", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <label className="text-xs font-semibold">Request rate / second (hard limit: 20)
          <input type="number" min="1" max="20" value={form.request_rate} onChange={(e) => setNumber("request_rate", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <label className="text-xs font-semibold">Duration seconds (hard limit: 60)
          <input type="number" min="10" max="60" value={form.duration_seconds} onChange={(e) => setNumber("duration_seconds", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <label className="text-xs font-semibold">Ramp-up seconds
          <input type="number" min="0" max="30" value={form.ramp_up_seconds} onChange={(e) => setNumber("ramp_up_seconds", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <label className="text-xs font-semibold">Maximum requests (hard limit: 1000)
          <input type="number" min="1" max="1000" value={form.max_request_count} onChange={(e) => setNumber("max_request_count", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <button type="submit" className="sm:col-span-2 rounded-xl bg-forest px-4 py-3 text-xs font-semibold text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep">Create authorization-bound staging test</button>
      </form>
      <section className="portal-card mt-6 p-6">
        <h2 className="font-display text-2xl font-semibold">Test history</h2>
        {runs.length === 0 ? <p className="mt-3 text-sm text-[var(--text-muted)]">No load tests recorded.</p> :
          <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b border-[var(--border)]"><th className="p-2">Profile</th><th>Status</th><th>Target</th><th>Created</th><th></th></tr></thead><tbody>{runs.map((run) => <tr key={String(run.id)} className="border-b border-[var(--border)]"><td className="p-2">{String(run.profile)}</td><td>{String(run.status)}</td><td className="font-mono">{String(run.target_url)}</td><td>{run.created_at ? new Date(String(run.created_at)).toLocaleString() : "—"}</td><td>{run.status !== "CANCELLED" && run.status !== "COMPLETED" && <button type="button" onClick={() => void cancel(String(run.id))} className="rounded-lg border px-2 py-1">Cancel</button>}</td></tr>)}</tbody></table></div>}
      </section>
    </PortalShell>
  );
}
