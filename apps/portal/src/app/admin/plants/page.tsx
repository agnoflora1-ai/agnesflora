"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, Search } from "lucide-react";
import { API_ENDPOINTS, CONSERVATION_STATUS_LABELS } from "@agnesflora/constants";
import type { ConservationStatus } from "@agnesflora/shared-types";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import {
  PUBLIC_SITE_URL,
  adminArchiveToggle,
  downloadBlob,
  fetchAdminPlants,
  syncApprovedImages,
  triggerBrowserDownload,
  updatePlantConservationStatus,
} from "@/lib/api";

export default function AdminPlantsPage() {
  const { accessToken } = useAuth();
  const [plants, setPlants] = useState<Array<Record<string, unknown>>>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "APPROVED" | "ARCHIVED">("ALL");
  const [labelTemplate, setLabelTemplate] = useState("STANDARD");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savingStatusId, setSavingStatusId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleConservationChange = async (plantId: string, next: ConservationStatus) => {
    if (!accessToken) return;
    setSavingStatusId(plantId);
    setError(null);
    try {
      await updatePlantConservationStatus(accessToken, plantId, next);
      setPlants((prev) =>
        prev.map((row) =>
          String(row.id) === plantId ? { ...row, conservation_status: next } : row
        )
      );
      setNotice(`Conservation status updated to ${CONSERVATION_STATUS_LABELS[next]}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update conservation status.");
    } finally {
      setSavingStatusId(null);
    }
  };

  const handleSyncPhotos = async () => {
    if (!accessToken) return;
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await syncApprovedImages(accessToken);
      const d = res.data;
      if (d.failed.length > 0) {
        setError(
          `Synced ${d.promoted} photo(s), ${d.skipped_already_public} already public, ${d.failed.length} failed: ${d.failed[0]?.error ?? "unknown error"}`
        );
      } else {
        setNotice(
          `Synced ${d.promoted} approved photo(s) to public plant-images (${d.skipped_already_public} already public, ${d.submissions_checked} checked).`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sync approved photos.");
    } finally {
      setSyncing(false);
    }
  };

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

  const dl = async (plantId: string, format: "png" | "svg" | "pdf") => {
    if (!accessToken) return;
    setError(null);
    try {
      const ep =
        format === "pdf"
          ? `${API_ENDPOINTS.QR_PLANT_LABEL(plantId)}?template=${labelTemplate}`
          : `${API_ENDPOINTS.QR_PLANT_DOWNLOAD(plantId)}?format=${format}`;
      const blob = await downloadBlob(ep, accessToken);
      triggerBrowserDownload(blob, `agnesflora_${plantId}_${format}.${format}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed.");
    }
  };

  const copyUrl = async (plantId: string, code: string) => {
    const url = `${PUBLIC_SITE_URL}/p/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(plantId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const q = search.trim().toLowerCase();
  const visible = plants.filter((p) => {
    const st = String(p.approval_status ?? "");
    const isArchived = st === "ARCHIVED" || Boolean(p.deleted_at);
    if (statusFilter === "APPROVED" && (st !== "APPROVED" || isArchived)) return false;
    if (statusFilter === "ARCHIVED" && !isArchived) return false;
    if (!q) return true;
    return (
      String(p.common_name ?? "").toLowerCase().includes(q) ||
      String(p.scientific_name ?? "").toLowerCase().includes(q) ||
      String(p.permanent_code ?? p.accession_code ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">All Campus Plants</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage global plant records, soft-archive/restore status, and vector QR label exports.
            Permanent plant IDs are preserved across archives.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncPhotos()}
            className="rounded-full border border-emeraldBrand/40 px-4 py-2.5 text-xs font-semibold text-emeraldBrand hover:bg-emeraldBrand/10 disabled:opacity-50 dark:text-emeraldBrand-dark"
          >
            {syncing ? "Syncing Photos…" : "Sync Approved Photos to Public"}
          </button>
          <Link
            href="/teacher/submissions"
            className="rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory"
          >
            Review Pending Submissions
          </Link>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {(["ALL", "APPROVED", "ARCHIVED"] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              statusFilter === st
                ? "bg-forest text-ivory"
                : "border border-[var(--border)] bg-[var(--surface)]"
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[var(--text-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by common name, scientific name, or AGF code..."
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 pl-10 pr-4 text-sm"
          />
        </div>
        <select
          aria-label="PDF label template"
          value={labelTemplate}
          onChange={(e) => setLabelTemplate(e.target.value)}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-xs font-semibold"
        >
          <option value="STANDARD">PDF: Standard</option>
          <option value="DETAILED">PDF: Detailed</option>
          <option value="COMPACT">PDF: Compact</option>
          <option value="QR_ONLY">PDF: QR Only</option>
        </select>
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
            const code = String(p.permanent_code ?? p.accession_code ?? "");
            const isArchived = status === "ARCHIVED" || Boolean(p.deleted_at);
            return (
              <div
                key={id}
                className="portal-card flex flex-wrap items-center justify-between gap-4 p-5"
              >
                <div>
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">
                    {code || id.slice(0, 8)} · {String(p.category ?? "UNCLASSIFIED")}
                  </p>
                  <p className="text-lg font-semibold">{String(p.common_name ?? "")}</p>
                  <p className="text-xs italic text-[var(--text-secondary)]">
                    {String(p.scientific_name ?? "")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Conservation status for ${String(p.common_name ?? "")}`}
                    value={String(p.conservation_status ?? "UNKNOWN")}
                    disabled={savingStatusId === id}
                    onChange={(e) =>
                      void handleConservationChange(id, e.target.value as ConservationStatus)
                    }
                    className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                  >
                    {(Object.keys(CONSERVATION_STATUS_LABELS) as ConservationStatus[]).map((cs) => (
                      <option key={cs} value={cs}>
                        {CONSERVATION_STATUS_LABELS[cs]}
                      </option>
                    ))}
                  </select>
                  <StatusBadge status={isArchived ? "ARCHIVED" : status} />
                  {status === "APPROVED" && !isArchived && (
                    <>
                      {code && (
                        <button
                          type="button"
                          onClick={() => void copyUrl(id, code)}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
                        >
                          {copiedId === id ? (
                            <Check className="h-3.5 w-3.5 text-emeraldBrand" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          URL
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void dl(id, "svg")}
                        className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
                      >
                        SVG
                      </button>
                      <button
                        type="button"
                        onClick={() => void dl(id, "png")}
                        className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
                      >
                        PNG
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
