"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Search } from "lucide-react";
import { API_ENDPOINTS, CONSERVATION_STATUS_LABELS } from "@agnesflora/constants";
import type { ConservationStatus } from "@agnesflora/shared-types";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import {
  PUBLIC_SITE_URL,
  downloadBlob,
  fetchTeacherPlants,
  triggerBrowserDownload,
  updatePlantConservationStatus,
} from "@/lib/api";

export default function TeacherCollectionPage() {
  const { accessToken } = useAuth();
  const [plants, setPlants] = useState<Array<Record<string, unknown>>>([]);
  const [search, setSearch] = useState("");
  const [labelTemplate, setLabelTemplate] = useState("STANDARD");
  const [loading, setLoading] = useState(true);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update conservation status.");
    } finally {
      setSavingStatusId(null);
    }
  };

  useEffect(() => {
    if (!accessToken) return;
    fetchTeacherPlants(accessToken)
      .then((res) => setPlants(res.data))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load collection."))
      .finally(() => setLoading(false));
  }, [accessToken]);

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
  const visible = q
    ? plants.filter(
        (p) =>
          String(p.common_name ?? "").toLowerCase().includes(q) ||
          String(p.scientific_name ?? "").toLowerCase().includes(q) ||
          String(p.permanent_code ?? p.accession_code ?? "").toLowerCase().includes(q)
      )
    : plants;

  return (
    <PortalShell allowedRoles={["TEACHER", "SUPER_ADMIN"]}>
      <h1 className="font-display text-4xl font-semibold">Campus Plant Collection</h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Download vector QR assets and print-ready botanical labels for approved plants.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[var(--text-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by common name, scientific name, or AGF code..."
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

      <div className="mt-5 space-y-3">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading…</p>
        ) : visible.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            No matching approved plants.
          </div>
        ) : (
          visible.map((p) => {
            const id = String(p.id);
            const code = String(p.permanent_code ?? p.accession_code ?? "");
            return (
              <div
                key={id}
                className="portal-card flex flex-wrap items-center justify-between gap-4 p-5"
              >
                <div>
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">
                    {code}
                    {p.category ? ` · ${String(p.category)}` : ""}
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
                  <StatusBadge status={String(p.approval_status ?? "")} />
                  {p.approval_status === "APPROVED" && (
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
                        className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold"
                      >
                        SVG
                      </button>
                      <button
                        type="button"
                        onClick={() => void dl(id, "png")}
                        className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold"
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
                </div>
              </div>
            );
          })
        )}
      </div>
    </PortalShell>
  );
}
