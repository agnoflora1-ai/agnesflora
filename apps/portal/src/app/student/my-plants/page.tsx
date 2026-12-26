"use client";

import React, { useCallback, useEffect, useState } from "react";
import { API_ENDPOINTS } from "@agnesflora/constants";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import {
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
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await fetchStudentPlants(accessToken, { status: statusFilter });
      setItems(res.data);
    } finally {
      setLoading(false);
    }
  }, [accessToken, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleQrDownload = async (plantId: string, format: "png" | "pdf") => {
    if (!accessToken) return;
    const path =
      format === "png"
        ? `${API_ENDPOINTS.QR_PLANT_DOWNLOAD(plantId)}?format=png`
        : `${API_ENDPOINTS.QR_PLANT_LABEL(plantId)}?template=STANDARD`;
    const blob = await downloadBlob(path, accessToken);
    triggerBrowserDownload(blob, `agnesflora_qr_${plantId}.${format}`);
  };

  return (
    <PortalShell allowedRoles={["STUDENT"]}>
      <h1 className="font-display text-4xl font-semibold">My Plants</h1>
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

      <div className="mt-6 space-y-3">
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
            return (
              <div key={id} className="portal-card flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">
                    {String(item.submission_code ?? "")}
                  </p>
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
                  {st === "DRAFT" && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!accessToken) return;
                          await submitStudentPlant(accessToken, id);
                          await load();
                        }}
                        className="rounded-full bg-forest px-3.5 py-1.5 text-xs font-semibold text-ivory"
                      >
                        Submit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!accessToken) return;
                          await deleteStudentDraft(accessToken, id);
                          await load();
                        }}
                        className="rounded-full border border-red-500/30 px-3.5 py-1.5 text-xs font-semibold text-red-700"
                      >
                        Delete
                      </button>
                    </>
                  )}
                  {st === "APPROVED" && publicPlantId && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleQrDownload(publicPlantId, "png")}
                        className="rounded-full border border-[var(--border)] px-3.5 py-1.5 text-xs font-semibold"
                      >
                        QR PNG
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
