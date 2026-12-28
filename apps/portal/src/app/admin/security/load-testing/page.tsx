"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import {
  cancelLoadTest,
  createLoadTest,
  fetchLoadTestLogs,
  fetchLoadTestResults,
  fetchLoadTestEnvironments,
  fetchLoadTests,
  fetchLoadTestWorkerStatus,
} from "@/lib/api";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";

interface LoadTestEnvironment {
  id: "staging-api" | "staging-web";
  display_name: string;
  enabled: boolean;
}

interface WorkerStatus {
  available?: boolean;
  health?: string;
  worker_id?: string | null;
  active_job_id?: string | null;
  queue_size?: number | null;
  last_heartbeat_age_seconds?: number | null;
  cpu_percent?: number | null;
  memory_mb?: number | null;
}

type LoadTestProfile = "SMOKE" | "NORMAL" | "GRADUAL" | "RECOVERY";

const PROFILE_PRESETS: Record<LoadTestProfile, {
  virtual_users: number;
  request_rate: number;
  duration_seconds: number;
  ramp_up_seconds: number;
  max_request_count: number;
}> = {
  SMOKE: { virtual_users: 1, request_rate: 1, duration_seconds: 10, ramp_up_seconds: 2, max_request_count: 10 },
  NORMAL: { virtual_users: 5, request_rate: 2, duration_seconds: 30, ramp_up_seconds: 10, max_request_count: 60 },
  GRADUAL: { virtual_users: 10, request_rate: 5, duration_seconds: 60, ramp_up_seconds: 30, max_request_count: 300 },
  RECOVERY: { virtual_users: 2, request_rate: 1, duration_seconds: 30, ramp_up_seconds: 5, max_request_count: 20 },
};

const PROFILE_LIMITS: Record<LoadTestProfile, {
  virtual_users: number;
  request_rate: number;
  duration_seconds: number;
  max_request_count: number;
}> = {
  SMOKE: { virtual_users: 2, request_rate: 1, duration_seconds: 15, max_request_count: 15 },
  NORMAL: { virtual_users: 5, request_rate: 2, duration_seconds: 30, max_request_count: 60 },
  GRADUAL: { virtual_users: 10, request_rate: 5, duration_seconds: 60, max_request_count: 1000 },
  RECOVERY: { virtual_users: 2, request_rate: 1, duration_seconds: 30, max_request_count: 30 },
};

export default function LoadTestingPage() {
  const { accessToken } = useAuth();
  const [runs, setRuns] = useState<Array<Record<string, unknown>>>([]);
  const [environments, setEnvironments] = useState<LoadTestEnvironment[]>([]);
  const [worker, setWorker] = useState<WorkerStatus | null>(null);
  const [selectedResult, setSelectedResult] = useState<{
    jobId: string;
    result: Record<string, unknown> | null;
    logs: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    environment_id: "staging-api" as LoadTestEnvironment["id"],
    profile: "NORMAL" as LoadTestProfile,
    scenario: "HEALTH",
    virtual_users: 5,
    request_rate: 2,
    duration_seconds: 30,
    ramp_up_seconds: 10,
    max_request_count: 60,
  });

  const load = useCallback(async () => {
    if (!accessToken) return;
    setError(null);
    try {
      const [jobResponse, environmentResponse, workerResponse] = await Promise.all([
        fetchLoadTests(accessToken),
        fetchLoadTestEnvironments(accessToken),
        fetchLoadTestWorkerStatus(accessToken),
      ]);
      setRuns(jobResponse.data);
      setEnvironments(environmentResponse.data);
      setWorker(workerResponse.data as WorkerStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load worker status and job history.");
    }
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken) return;
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(timer);
  }, [accessToken, load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!accessToken || creating) return;
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const idempotencyKey = crypto.randomUUID();
      await createLoadTest(accessToken, { ...form, idempotency_key: idempotencyKey });
      setNotice("Test job queued for the on-demand GitHub Actions staging worker. Check its status below; no production target is accepted.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not queue the staging test.");
    } finally {
      setCreating(false);
    }
  };

  const cancel = async (id: string) => {
    if (!accessToken) return;
    try {
      await cancelLoadTest(accessToken, id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not request cancellation.");
    }
  };

  const showResults = async (id: string) => {
    if (!accessToken) return;
    try {
      const [resultResponse, logsResponse] = await Promise.all([
        fetchLoadTestResults(accessToken, id),
        fetchLoadTestLogs(accessToken, id),
      ]);
      const logs = logsResponse.data.flatMap((entry) => {
        const details = entry.details;
        if (!details || typeof details !== "object" || Array.isArray(details)) return [];
        const entryLogs = (details as Record<string, unknown>).logs;
        return typeof entryLogs === "string" && entryLogs.trim() ? [entryLogs] : [];
      }).join("\n\n");
      setSelectedResult({ jobId: id, result: resultResponse.data.result, logs });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load test measurements and diagnostics.");
    }
  };

  const setNumber = (
    key: "virtual_users" | "request_rate" | "duration_seconds" | "ramp_up_seconds" | "max_request_count",
    value: string
  ) => {
    const next = Number(value);
    setForm((current) => ({
      ...current,
      [key]: next,
      ...(key === "request_rate" || key === "duration_seconds"
        ? { max_request_count: Math.min(current.max_request_count, key === "request_rate" ? next * current.duration_seconds : current.request_rate * next) }
        : {}),
    }));
  };

  const setProfile = (profile: LoadTestProfile) => {
    setForm((current) => ({
      ...current,
      profile,
      ...PROFILE_PRESETS[profile],
      scenario: current.environment_id === "staging-web"
        ? "PUBLIC_VISITOR"
        : profile === "RECOVERY"
          ? "HEALTH"
          : current.scenario,
    }));
  };

  const workerReady = worker?.available === true;
  const profileLimits = PROFILE_LIMITS[form.profile];
  const scenarios = form.environment_id === "staging-web"
    ? ["PUBLIC_VISITOR"]
    : form.profile === "RECOVERY"
      ? ["HEALTH"]
      : ["HEALTH", "PUBLIC_READ_ONLY"];

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">Controlled Load Testing</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Requests run only from the isolated worker to configured staging targets. Production URLs are never accepted.
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-xs font-semibold">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {error && <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700">{error}</div>}
      {notice && <div className="mt-4 rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs">{notice}</div>}

      <section className="portal-card mt-6 p-5">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-emeraldBrand" />
          <h2 className="font-display text-xl font-semibold">Worker status</h2>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            ["Health", worker?.health ?? "Unavailable"],
            ["Queue size", worker?.queue_size ?? "Unavailable"],
            ["Active job", worker?.active_job_id ?? "None"],
            ["CPU", worker?.cpu_percent == null ? "Unavailable" : `${worker.cpu_percent}%`],
            ["RAM", worker?.memory_mb == null ? "Unavailable" : `${worker.memory_mb} MB`],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-xl border border-[var(--border)] p-3">
              <p className="text-[11px] text-[var(--text-muted)]">{String(label)}</p>
              <p className="mt-1 break-all font-mono text-sm font-semibold">{String(value)}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-[var(--text-muted)]">
          Worker: {worker?.worker_id ?? "Unavailable"} · {worker?.health === "ON_DEMAND_READY" ? "GitHub Actions starts when a job is queued" : `Last heartbeat: ${worker?.last_heartbeat_age_seconds == null ? "Unavailable" : `${worker.last_heartbeat_age_seconds}s ago`}`}
        </p>
      </section>

      <form onSubmit={submit} className="portal-card mt-6 grid gap-4 p-6 sm:grid-cols-2">
        <label className="text-xs font-semibold">Approved environment
          <select required value={form.environment_id} onChange={(e) => {
            const environmentId = e.target.value as LoadTestEnvironment["id"];
            setForm((current) => ({
              ...current,
              environment_id: environmentId,
              scenario: environmentId === "staging-web" ? "PUBLIC_VISITOR" : "HEALTH",
            }));
          }} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
            {environments.map((environment) => <option key={environment.id} value={environment.id}>{environment.display_name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">Profile
          <select value={form.profile} onChange={(e) => setProfile(e.target.value as LoadTestProfile)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
            {(["SMOKE", "NORMAL", "GRADUAL", "RECOVERY"] as const).map((profile) => <option key={profile}>{profile}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">Read-only scenario
          <select value={form.scenario} onChange={(e) => setForm({ ...form, scenario: e.target.value })} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
            {scenarios.map((scenario) => <option key={scenario}>{scenario}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">Virtual users (profile max {profileLimits.virtual_users})
          <input type="number" min="1" max={profileLimits.virtual_users} value={form.virtual_users} onChange={(e) => setNumber("virtual_users", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <label className="text-xs font-semibold">Request rate / second (profile max {profileLimits.request_rate})
          <input type="number" min="1" max={profileLimits.request_rate} value={form.request_rate} onChange={(e) => setNumber("request_rate", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <label className="text-xs font-semibold">Duration seconds (profile max {profileLimits.duration_seconds})
          <input type="number" min="10" max={profileLimits.duration_seconds} value={form.duration_seconds} onChange={(e) => setNumber("duration_seconds", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <label className="text-xs font-semibold">Ramp-up seconds (max 30)
          <input type="number" min="0" max="30" value={form.ramp_up_seconds} onChange={(e) => setNumber("ramp_up_seconds", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <label className="text-xs font-semibold">Maximum requests (profile max {profileLimits.max_request_count})
          <input type="number" min="1" max={Math.min(profileLimits.max_request_count, form.request_rate * form.duration_seconds)} value={form.max_request_count} onChange={(e) => setNumber("max_request_count", e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2" />
        </label>
        <div className="sm:col-span-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-[var(--text-secondary)]">
          Only configured staging environments are selectable. This test is read-only and strictly limited to 10 users, 5 requests/second, 60 seconds, and 1000 requests.
        </div>
        <button type="submit" disabled={!workerReady || environments.length === 0 || creating} className="sm:col-span-2 rounded-xl bg-forest px-4 py-3 text-xs font-semibold text-ivory disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emeraldBrand-dark dark:text-forest-deep">
          {creating ? "Queueing…" : workerReady ? "Queue staging test" : "Worker unavailable"}
        </button>
      </form>

      <section className="portal-card mt-6 p-6">
        <h2 className="font-display text-2xl font-semibold">Test history</h2>
        {runs.length === 0 ? <p className="mt-3 text-sm text-[var(--text-muted)]">No test jobs recorded.</p> :
          <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-xs">
            <thead><tr className="border-b border-[var(--border)]"><th className="p-2">Job</th><th>Environment</th><th>Profile</th><th>Status</th><th>Created</th><th>Action</th></tr></thead>
            <tbody>{runs.map((run) => <tr key={String(run.id)} className="border-b border-[var(--border)]">
              <td className="p-2 font-mono">{String(run.id).slice(0, 8)}</td>
              <td>{String(run.environment_id)}</td>
              <td>{String(run.profile)}</td>
              <td>{String(run.status)}</td>
              <td>{run.created_at ? new Date(String(run.created_at)).toLocaleString() : "—"}</td>
              <td className="space-x-2">
                {["QUEUED", "RUNNING", "CANCELLING"].includes(String(run.status)) &&
                  <button type="button" onClick={() => void cancel(String(run.id))} className="rounded-lg border px-2 py-1">Cancel</button>}
                {["QUEUED", "RUNNING", "CANCELLING"].includes(String(run.status)) === false &&
                  <button type="button" onClick={() => void showResults(String(run.id))} className="rounded-lg border px-2 py-1">Results</button>}
              </td>
            </tr>)}</tbody>
          </table></div>}
        {selectedResult && <div className="mt-4 rounded-xl border border-[var(--border)] p-4">
          <h3 className="text-sm font-semibold">Measurements for {selectedResult.jobId.slice(0, 8)}</h3>
          {!selectedResult.result ? <p className="mt-2 text-xs text-[var(--text-muted)]">No measurements were produced.</p> :
            <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
              {[
                ["Requests", selectedResult.result.total_requests],
                ["Successful", selectedResult.result.successful_requests],
                ["Failed", selectedResult.result.failed_requests],
                ["Requests / second", selectedResult.result.requests_per_second],
                ["Error rate", selectedResult.result.error_rate == null ? null : `${selectedResult.result.error_rate}%`],
                ["Median latency", selectedResult.result.median_latency_ms == null ? null : `${selectedResult.result.median_latency_ms} ms`],
                ["P95 latency", selectedResult.result.p95_latency_ms == null ? null : `${selectedResult.result.p95_latency_ms} ms`],
                ["P99 latency", selectedResult.result.p99_latency_ms == null ? null : `${selectedResult.result.p99_latency_ms} ms`],
                ["Recovery time", selectedResult.result.recovery_time_seconds == null ? null : `${selectedResult.result.recovery_time_seconds} s`],
              ].map(([label, value]) => <div key={String(label)}>
                <dt className="text-[var(--text-muted)]">{String(label)}</dt>
                <dd className="mt-1 font-mono">{value == null ? "—" : String(value)}</dd>
              </div>)}
            </dl>}
          <div className="mt-4 border-t border-[var(--border)] pt-3">
            <h4 className="text-xs font-semibold">Worker diagnostics</h4>
            {selectedResult.logs
              ? <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--surface)] p-3 text-[11px]">{selectedResult.logs}</pre>
              : <p className="mt-2 text-xs text-[var(--text-muted)]">No worker diagnostics were recorded.</p>}
          </div>
        </div>}
      </section>
    </PortalShell>
  );
}
