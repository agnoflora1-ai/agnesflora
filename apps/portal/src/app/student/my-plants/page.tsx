"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, PlusCircle, Search } from "lucide-react";
import { API_ENDPOINTS } from "@agnesflora/constants";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import {
  PUBLIC_SITE_URL,
  deleteStudentDraft,
  downloadBlob,
  fetchStudentPlants,
  submitStudentPlant,
  triggerBrowserDownload,
} from "@/lib/api";

export default function StudentMyPlantsPage() {
  const { accessToken } = useAuth();
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [labelTemplate, setLabelTemplate] = useState("STANDARD");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchStudentPlants(accessToken, { status: statusFilter, search });
      setItems(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load your plants.");
    } finally {
      setLoading(false);
    }
  }, [accessToken, statusFilter, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleQrDownload = async (plantId: string, format: "png" | "svg" | "pdf") => {
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    try {
      const path =
        format === "pdf"
          ? `${API_ENDPOINTS.QR_PLANT_LABEL(plantId)}?template=${labelTemplate}`
          : `${API_ENDPOINTS.QR_PLANT_DOWNLOAD(plantId)}?format=${format}`;
      const blob = await downloadBlob(path, accessToken);
      triggerBrowserDownload(blob, `agnesflora_${plantId}_${format}.${format}`);
      setNotice(`Downloaded ${format.toUpperCase()} asset.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed.");
    }
  };

  const handleCopyUrl = async (plantId: string, code: string) => {
    const url = `${PUBLIC_SITE_URL}/p/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(plantId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setNotice(`Public URL: ${url}`);
    }
  };

  return (
    <PortalShell allowedRoles={["STUDENT"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">My Plants</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Track drafts, submit for faculty verification, and download vector QR labels for
            approved plants.
          </p>
        </div>
        <Link
          href="/student/add-plant"
          className="inline-flex items-center gap-1.5 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory"
        >
          <PlusCircle className="h-3.5 w-3.5" /> Add Plant
        </Link>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {["ALL", "DRAFT", "PENDING_REVIEW", "REVISION_REQUESTED", "APPROVED", "REJECTED"].map((st) => (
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
            {st.replaceAll("_", " ")}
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
            placeholder="Search by common name, scientific name, or code..."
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
        <p className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-3 rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs text-emeraldBrand dark:text-emeraldBrand-dark">
          {notice}
        </p>
      )}

      <div className="mt-5 space-y-3">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading…</p>
        ) : items.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            No records match this filter.
          </div>
        ) : (
          items.map((item) => {
            const st = String(item.status ?? "");
            const id = String(item.id);
            const publicPlantId = item.plant_id ? String(item.plant_id) : null;
            const permCode = String(item.permanent_code ?? item.submission_code ?? "");
            const isBusy = busyId === id;
            return (
              <div
                key={id}
                className="portal-card flex flex-wrap items-center justify-between gap-4 p-5"
              >
                <div>
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">{permCode}</p>
                  <p className="text-lg font-semibold">{String(item.common_name ?? "")}</p>
                  <p className="text-xs italic text-[var(--text-secondary)]">
                    {String(item.scientific_name ?? "")}
                  </p>
                  {Boolean(item.rejection_reason || item.reviewer_notes) && (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                      Feedback: {String(item.rejection_reason || item.reviewer_notes)}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={st} />
                  {(st === "DRAFT" || st === "REVISION_REQUESTED" || st === "REJECTED") && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        if (!accessToken) return;
                        setBusyId(id);
                        setError(null);
                        try {
                          await submitStudentPlant(accessToken, id);
                          setNotice("Submitted for faculty verification.");
                          await load();
                        } catch (err) {
                          setError(err instanceof Error ? err.message : "Could not submit.");
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="rounded-full bg-forest px-3.5 py-1.5 text-xs font-semibold text-ivory disabled:opacity-50"
                    >
                      {st === "DRAFT" ? "Submit" : "Resubmit"}
                    </button>
                  )}
                  {st === "DRAFT" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        if (!accessToken) return;
                        if (!window.confirm(`Delete draft "${String(item.common_name ?? "")}"?`)) return;
                        setBusyId(id);
                        setError(null);
                        try {
                          await deleteStudentDraft(accessToken, id);
                          setNotice("Draft deleted.");
                          await load();
                        } catch (err) {
                          setError(err instanceof Error ? err.message : "Could not delete draft.");
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="rounded-full border border-red-500/30 px-3.5 py-1.5 text-xs font-semibold text-red-700 disabled:opacity-50 dark:text-red-300"
                    >
                      Delete
                    </button>
                  )}
                  {st === "APPROVED" && publicPlantId && (
                    <>
                      {permCode && (
                        <button
                          type="button"
                          onClick={() => void handleCopyUrl(publicPlantId, permCode)}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
                        >
                          {copiedId === publicPlantId ? (
                            <Check className="h-3.5 w-3.5 text-emeraldBrand" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          URL
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleQrDownload(publicPlantId, "svg")}
                        className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold"
                      >
                        SVG
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleQrDownload(publicPlantId, "png")}
                        className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold"
                      >
                        PNG
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleQrDownload(publicPlantId, "pdf")}
                        className="rounded-full bg-emeraldBrand px-3.5 py-1.5 text-xs font-semibold text-ivory"
                      >
                        Label PDF
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </PortalShell>
  );
}
