"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { API_ENDPOINTS } from "@agnesflora/constants";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import {
  adminArchiveToggle,
  downloadBlob,
  fetchAdminPlants,
  triggerBrowserDownload,
} from "@/lib/api";

export default function AdminPlantsPage() {
  const { accessToken } = useAuth();
  const [plants, setPlants] = useState<Array<Record<string, unknown>>>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminPlants(accessToken);
      setPlants(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load plants.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleArchive = async (plantId: string, archived: boolean) => {
    if (!accessToken) return;
    setBusyId(plantId);
    setError(null);
    try {
      await adminArchiveToggle(accessToken, plantId, archived ? "restore" : "archive");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Archive toggle failed.");
    } finally {
      setBusyId(null);
    }
  };

  const dl = async (plantId: string, format: "png" | "pdf") => {
    if (!accessToken) return;
    setError(null);
    try {
      const ep =
        format === "png"
          ? `${API_ENDPOINTS.QR_PLANT_DOWNLOAD(plantId)}?format=png`
          : `${API_ENDPOINTS.QR_PLANT_LABEL(plantId)}?template=STANDARD`;
      const blob = await downloadBlob(ep, accessToken);
      triggerBrowserDownload(blob, `agnesflora_${plantId}.${format}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed.");
    }
  };

  const q = search.trim().toLowerCase();
  const visible = q
    ? plants.filter(
        (p) =>
          String(p.common_name ?? "").toLowerCase().includes(q) ||
          String(p.scientific_name ?? "").toLowerCase().includes(q) ||
          String(p.accession_code ?? "").toLowerCase().includes(q)
      )
    : plants;

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">All Campus Plants</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage global plant records, soft-archive/restore status, and QR label exports. Permanent
            plant IDs are preserved across archives.
          </p>
        </div>
        <Link
          href="/teacher/submissions"
          className="rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory"
        >
          Review Pending Submissions
        </Link>
      </div>

      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter by common name, scientific name, or AGF code..."
        className="mt-5 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm"
      />

      {error && (
        <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="mt-5 space-y-3">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading plants…</p>
        ) : visible.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            No matching plant records.
          </div>
        ) : (
          visible.map((p) => {
            const id = String(p.id);
            const status = String(p.approval_status ?? "");
            const isArchived = status === "ARCHIVED" || Boolean(p.deleted_at);
            return (
              <div
                key={id}
                className="portal-card flex flex-wrap items-center justify-between gap-4 p-5"
              >
                <div>
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">
                    {String(p.accession_code ?? p.permanent_code ?? id.slice(0, 8))} ·{" "}
                    {String(p.category ?? "UNCLASSIFIED")}
                  </p>
                  <p className="text-lg font-semibold">{String(p.common_name ?? "")}</p>
                  <p className="text-xs italic text-[var(--text-secondary)]">
                    {String(p.scientific_name ?? "")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={isArchived ? "ARCHIVED" : status} />
                  {status === "APPROVED" && !isArchived && (
                    <>
                      <button
                        type="button"
                        onClick={() => void dl(id, "png")}
                        className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
                      >
                        QR PNG
                      </button>
                      <button
                        type="button"
                        onClick={() => void dl(id, "pdf")}
                        className="rounded-full bg-forest px-3 py-1.5 text-xs font-semibold text-ivory"
                      >
                        Label PDF
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busyId === id}
                    onClick={() => void toggleArchive(id, isArchived)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40 ${
                      isArchived
                        ? "border border-emeraldBrand/40 text-emeraldBrand hover:bg-emeraldBrand/10 dark:text-emeraldBrand-dark"
                        : "border border-slate-500/40 text-slate-700 hover:bg-slate-500/10 dark:text-slate-300"
                    }`}
                  >
                    {isArchived ? "Restore" : "Archive"}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </PortalShell>
  );
}
