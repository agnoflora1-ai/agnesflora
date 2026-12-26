"use client";

import React, { useEffect, useState } from "react";
import { API_ENDPOINTS } from "@agnesflora/constants";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { downloadBlob, fetchTeacherPlants, triggerBrowserDownload } from "@/lib/api";

export default function TeacherCollectionPage() {
  const { accessToken } = useAuth();
  const [plants, setPlants] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!accessToken) return;
    fetchTeacherPlants(accessToken)
      .then((res) => setPlants(res.data))
      .finally(() => setLoading(false));
  }, [accessToken]);

  const dl = async (plantId: string, format: "png" | "pdf") => {
    if (!accessToken) return;
    const ep =
      format === "png"
        ? `${API_ENDPOINTS.QR_PLANT_DOWNLOAD(plantId)}?format=png`
        : `${API_ENDPOINTS.QR_PLANT_LABEL(plantId)}?template=STANDARD`;
    const blob = await downloadBlob(ep, accessToken);
    triggerBrowserDownload(blob, `agnesflora_${plantId}.${format}`);
  };

  return (
    <PortalShell allowedRoles={["TEACHER", "SUPER_ADMIN"]}>
      <h1 className="font-display text-4xl font-semibold">Campus Plant Collection</h1>
      <div className="mt-6 space-y-3">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading…</p>
        ) : plants.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            No approved plants yet.
          </div>
        ) : (
          plants.map((p) => {
            const id = String(p.id);
            return (
              <div key={id} className="portal-card flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">
                    {String(p.accession_code ?? "")}
                  </p>
                  <p className="text-lg font-semibold">{String(p.common_name ?? "")}</p>
                  <p className="text-xs italic text-[var(--text-secondary)]">
                    {String(p.scientific_name ?? "")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={String(p.approval_status ?? "")} />
                  {p.approval_status === "APPROVED" && (
                    <>
                      <button
                        type="button"
                        onClick={() => void dl(id, "png")}
                        className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold"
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
                </div>
              </div>
            );
          })
        )}
      </div>
    </PortalShell>
  );
}
