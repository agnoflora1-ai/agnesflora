"use client";

import React, { useEffect, useState } from "react";
import { Download, FileSpreadsheet, Leaf, QrCode } from "lucide-react";
import { API_ENDPOINTS, PLANT_CATEGORIES } from "@agnesflora/constants";
import { useAuth } from "@/components/AuthContext";
import { downloadBlob, fetchQRAnalyticsOverview, triggerBrowserDownload } from "@/lib/api";

type LabelTpl = "STANDARD" | "COMPACT" | "DETAILED" | "QR_ONLY";

export function QRBulkConsole() {
  const { accessToken } = useAuth();
  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [category, setCategory] = useState("ALL");
  const [format, setFormat] = useState("PDF_A4");
  const [template, setTemplate] = useState<LabelTpl>("STANDARD");
  const [labelsPerPage, setLabelsPerPage] = useState(6);
  const [useCustomGrid, setUseCustomGrid] = useState(false);
  const [customCols, setCustomCols] = useState(2);
  const [customRows, setCustomRows] = useState(3);
  const [includePhoto, setIncludePhoto] = useState(true);
  const [includeLocation, setIncludeLocation] = useState(true);
  const [includeDescription, setIncludeDescription] = useState(true);
  const [includeBranding, setIncludeBranding] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
    setNotice(null);
    try {
      const layout = useCustomGrid
        ? { columns: customCols, rows: customRows }
        : { labels_per_page: labelsPerPage };
      const payload = {
        all_approved: category === "ALL",
        category: category === "ALL" ? undefined : category,
        export_format: format,
        template,
        include_photo: includePhoto,
        include_location: includeLocation,
        include_description: includeDescription,
        include_college_branding: includeBranding,
        layout,
      };
      const blob = await downloadBlob(API_ENDPOINTS.QR_BULK_EXPORT, accessToken, {
        method: "POST",
        body: payload,
      });
      const ext = format === "PDF_A4" ? "pdf" : "zip";
      const fname = `agnesflora_qr_${template.toLowerCase()}_${format.toLowerCase()}.${ext}`;
      triggerBrowserDownload(blob, fname);
      setNotice(`Generated ${fname} with vector-crisp QR codes.`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleCsv = async () => {
    if (!accessToken) return;
    setErr(null);
    try {
      const blob = await downloadBlob(API_ENDPOINTS.QR_ANALYTICS_HISTORY_CSV, accessToken);
      triggerBrowserDownload(blob, "agnesflora_qr_scans.csv");
      setNotice("Downloaded QR scan history CSV.");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "CSV export failed.");
    }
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

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Controls */}
        <div className="portal-card p-6 lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-semibold">Bulk QR Label Generator</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Exports razor-sharp vector QR codes inside print-ready botanical labels with cut guides.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCsv()}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-1.5 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" /> Scan CSV
            </button>
          </div>

          {err && (
            <p className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
              {err}
            </p>
          )}
          {notice && (
            <p className="mt-3 rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs text-emeraldBrand dark:text-emeraldBrand-dark">
              {notice}
            </p>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Plant Scope
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
              >
                <option value="ALL">All Approved Plants</option>
                {PLANT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Output Format
              </label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
              >
                <option value="PDF_A4">A4 Printable PDF Sheet</option>
                <option value="PDF_INDIVIDUAL">ZIP of Individual Label PDFs</option>
                <option value="SVG">ZIP of Vector SVGs</option>
                <option value="PNG">ZIP of High-Res PNGs</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Label Template
              </label>
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value as LabelTpl)}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
              >
                <option value="STANDARD">Standard Botanical Card</option>
                <option value="DETAILED">Detailed (with Description)</option>
                <option value="COMPACT">Compact Garden Plaque</option>
                <option value="QR_ONLY">QR-Only Museum Tag</option>
              </select>
            </div>
            <div>
              <label className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                <span>A4 Grid</span>
                <label className="inline-flex cursor-pointer items-center gap-1 font-normal normal-case">
                  <input
                    type="checkbox"
                    checked={useCustomGrid}
                    disabled={format !== "PDF_A4"}
                    onChange={(e) => setUseCustomGrid(e.target.checked)}
                    className="accent-forest"
                  />
                  Custom
                </label>
              </label>
              {useCustomGrid && format === "PDF_A4" ? (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={customCols}
                    onChange={(e) => setCustomCols(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                    aria-label="Columns"
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                  />
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={customRows}
                    onChange={(e) => setCustomRows(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                    aria-label="Rows"
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                  />
                </div>
              ) : (
                <select
                  value={labelsPerPage}
                  onChange={(e) => setLabelsPerPage(Number(e.target.value))}
                  disabled={format !== "PDF_A4"}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm disabled:opacity-40"
                >
                  {[2, 4, 6, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} labels / A4 page
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {template !== "QR_ONLY" && (
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-[var(--text-secondary)]">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeBranding}
                  onChange={(e) => setIncludeBranding(e.target.checked)}
                  className="accent-forest"
                />
                College Branding
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeLocation}
                  onChange={(e) => setIncludeLocation(e.target.checked)}
                  className="accent-forest"
                />
                Campus Location
              </label>
              {(template === "STANDARD" || template === "DETAILED") && (
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includePhoto}
                    onChange={(e) => setIncludePhoto(e.target.checked)}
                    className="accent-forest"
                  />
                  Plant Photo
                </label>
              )}
              {template === "DETAILED" && (
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeDescription}
                    onChange={(e) => setIncludeDescription(e.target.checked)}
                    className="accent-forest"
                  />
                  Description
                </label>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleBulkExport()}
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-forest px-6 py-2.5 text-sm font-semibold text-ivory hover:bg-emeraldBrand disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {busy ? "Generating Export…" : "Generate & Download Bulk Export"}
          </button>
        </div>

        {/* Live Botanical Label Preview */}
        <div className="portal-card flex flex-col justify-center p-5 lg:col-span-2">
          <p className="mb-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
            Live Label Preview · {template.replace("_", " ")}
          </p>

          {template === "QR_ONLY" ? (
            <div className="mx-auto flex w-full max-w-[230px] flex-col items-center rounded-2xl border border-[#8FAA98] bg-[#FCFBF7] p-4 shadow-sm ring-1 ring-inset ring-[#D8C597]">
              <div className="flex h-36 w-36 items-center justify-center rounded-xl border border-[#C7D7CC] bg-white p-2">
                <QrCode className="h-28 w-28 text-black" strokeWidth={1.6} />
              </div>
              <span className="mt-3 rounded-full bg-[#0D3B2E] px-3 py-0.5 font-mono text-[11px] font-bold text-[#FCFBF7]">
                AGF-0001
              </span>
              <span className="mt-1 text-[9px] text-[#4E685D]">agnesflora.in/p/AGF-0001</span>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[#8FAA98] bg-[#FCFBF7] text-[#0D241C] shadow-sm">
              <div className="flex items-center justify-between gap-2 border-b-2 border-[#B8974E] bg-[#0D3B2E] px-3.5 py-2.5 text-[#FCFBF7]">
                <div className="flex min-w-0 items-center gap-2">
                  {includeBranding && (
                    <>
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#B8974E]/20 text-[#B8974E]">
                        <Leaf className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-display text-sm font-bold leading-none">
                          AgnesFlora
                        </p>
                        <p className="truncate text-[8px] text-[#CFE0D5]">
                          St. Agnes College, Mangaluru
                        </p>
                      </div>
                    </>
                  )}
                </div>
                <span className="shrink-0 rounded-full border border-[#B8974E] bg-[#0D3B2E] px-2.5 py-0.5 font-mono text-[9px] font-bold">
                  AGF-0001
                </span>
              </div>

              <div className="flex items-center gap-3 p-3.5">
                <div className="min-w-0 flex-1">
                  {template !== "COMPACT" && (
                    <p className="text-[8px] font-bold uppercase tracking-widest text-[#B8974E]">
                      Family Anacardiaceae
                    </p>
                  )}
                  <p className="font-display text-xl font-bold leading-tight text-[#0D241C]">
                    Mango Tree
                  </p>
                  <p className="font-display text-xs italic text-[#1B6B4F]">Mangifera indica</p>
                  <div className="my-1.5 h-px w-8 bg-[#D8C597]" />
                  {template === "DETAILED" && includeDescription && (
                    <p className="line-clamp-2 text-[9px] leading-relaxed text-[#0D241C]/80">
                      Evergreen canopy tree valued for shade, seasonal blossoms, and native
                      biodiversity support across campus.
                    </p>
                  )}
                  {includePhoto && (template === "STANDARD" || template === "DETAILED") && (
                    <div className="mt-1.5 flex h-9 w-9 items-center justify-center rounded-md border border-[#C7D7CC] bg-[#EBF2ED] text-[#1B6B4F]">
                      <Leaf className="h-4 w-4" />
                    </div>
                  )}
                  {includeLocation && (
                    <p className="mt-1.5 flex items-center gap-1 text-[8px] text-[#4E685D]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#1B6B4F]" />
                      Main Garden · North Block
                    </p>
                  )}
                </div>

                <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl border border-[#C7D7CC] bg-white p-1.5">
                  <QrCode className="h-20 w-20 text-[#0D3B2E]" strokeWidth={1.6} />
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[#C7D7CC] px-3.5 py-1.5 text-[8px]">
                <span className="text-[#4E685D]">agnesflora.in/p/AGF-0001</span>
                <span className="font-bold tracking-wider text-[#1B6B4F]">SCAN TO DISCOVER</span>
              </div>
            </div>
          )}
          <p className="mt-3 text-center text-[11px] text-[var(--text-muted)]">
            Actual PDF renders pure vector QR modules with crisp trim guides.
          </p>
        </div>
      </div>
    </div>
  );
}
