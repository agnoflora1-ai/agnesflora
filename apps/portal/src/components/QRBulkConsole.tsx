"use client";

import React, { useEffect, useState } from "react";
import { API_ENDPOINTS, PLANT_CATEGORIES } from "@agnesflora/constants";
import { useAuth } from "@/components/AuthContext";
import { downloadBlob, fetchQRAnalyticsOverview, triggerBrowserDownload } from "@/lib/api";

export function QRBulkConsole() {
  const { accessToken } = useAuth();
  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [category, setCategory] = useState("ALL");
  const [format, setFormat] = useState("PDF_A4");
  const [template, setTemplate] = useState("STANDARD");
  const [labelsPerPage, setLabelsPerPage] = useState(6);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    fetchQRAnalyticsOverview(accessToken, 30)
      .then((res) => setOverview(res.data))
      .catch(() => undefined);
  }, [accessToken]);

  const handleBulkExport = async () => {
    if (!accessToken) return;
    setBusy(true);
    setErr(null);
    try {
      const payload = {
        all_approved: category === "ALL",
        category: category === "ALL" ? undefined : category,
        export_format: format,
        template,
        layout: { labels_per_page: labelsPerPage },
      };
      const blob = await downloadBlob(API_ENDPOINTS.QR_BULK_EXPORT, accessToken, {
        method: "POST",
        body: payload,
      });
      const ext = format === "PDF_A4" ? "pdf" : "zip";
      triggerBrowserDownload(blob, `agnesflora_qr_${format.toLowerCase()}.${ext}`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleCsv = async () => {
    if (!accessToken) return;
    const blob = await downloadBlob(API_ENDPOINTS.QR_ANALYTICS_HISTORY_CSV, accessToken);
    triggerBrowserDownload(blob, "agnesflora_qr_scans.csv");
  };

  return (
    <div className="space-y-6">
      {overview && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            { label: "Total Scans (30d)", value: overview.total_scans ?? 0 },
            { label: "Today", value: overview.scans_today ?? 0 },
            { label: "Unique Visits", value: overview.approximate_unique_visits ?? 0 },
            { label: "Page Views", value: overview.page_views ?? 0 },
          ].map((s) => (
            <div key={s.label} className="portal-card p-5 text-center">
              <p className="font-display text-3xl font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
                {String(s.value)}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">{s.label}</p>
            </div>
          ))}
        </div>
      )}

      <div className="portal-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-semibold">Bulk QR Label Generator</h2>
          <button
            type="button"
            onClick={() => void handleCsv()}
            className="rounded-full border border-[var(--border)] px-4 py-1.5 text-xs font-semibold"
          >
            Download Scan CSV
          </button>
        </div>

        {err && (
          <p className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700">
            {err}
          </p>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          >
            <option value="ALL">All Approved Plants</option>
            {PLANT_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          >
            <option value="PDF_A4">A4 Printable PDF</option>
            <option value="PNG">ZIP of PNGs</option>
            <option value="SVG">ZIP of SVGs</option>
            <option value="PDF_INDIVIDUAL">ZIP of Single PDFs</option>
          </select>
          <select
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          >
            <option value="STANDARD">Standard Template</option>
            <option value="COMPACT">Compact Template</option>
            <option value="DETAILED">Detailed Template</option>
            <option value="QR_ONLY">QR Only</option>
          </select>
          <select
            value={labelsPerPage}
            onChange={(e) => setLabelsPerPage(Number(e.target.value))}
            disabled={format !== "PDF_A4"}
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm disabled:opacity-40"
          >
            {[2, 4, 6, 8, 10].map((n) => (
              <option key={n} value={n}>{n} labels / page</option>
            ))}
          </select>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleBulkExport()}
          className="mt-5 rounded-full bg-forest px-6 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50"
        >
          {busy ? "Generating Export…" : "Generate & Download Bulk Export"}
        </button>
      </div>
    </div>
  );
}
