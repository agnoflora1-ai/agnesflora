"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import {
  fetchTeacherSubmissions,
  teacherApproveSubmission,
  teacherRejectSubmission,
  teacherRequestCorrections,
} from "@/lib/api";

export default function TeacherSubmissionsPage() {
  const { accessToken } = useAuth();
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [statusFilter, setStatusFilter] = useState("PENDING_REVIEW");
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTeacherSubmissions(accessToken, statusFilter);
      setItems(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load student submissions.");
    } finally {
      setLoading(false);
    }
  }, [accessToken, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: string, action: "approve" | "reject" | "correct", lockVersion?: number) => {
    if (!accessToken) return;
    setError(null);
    try {
      if (action === "approve") {
        await teacherApproveSubmission(accessToken, id, {
          verification_notes: notes || "Verified by faculty via web portal.",
          expected_lock_version: lockVersion,
        });
      } else if (action === "reject") {
        if (notes.trim().length < 5) {
          setError("Enter a rejection reason (at least 5 characters) in the note box first.");
          return;
        }
        await teacherRejectSubmission(accessToken, id, {
          rejection_category: "INCOMPLETE_INFORMATION",
          written_explanation: notes.trim(),
          expected_lock_version: lockVersion,
        });
      } else {
        if (notes.trim().length < 5) {
          setError("Enter correction instructions (at least 5 characters) in the note box first.");
          return;
        }
        await teacherRequestCorrections(accessToken, id, {
          fields_requiring_correction: ["general_description"],
          overall_explanation: notes.trim(),
          expected_lock_version: lockVersion,
        });
      }
      setNotes("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    }
  };

  return (
    <PortalShell allowedRoles={["TEACHER", "SUPER_ADMIN"]}>
      <h1 className="font-display text-4xl font-semibold">Submissions Review</h1>
      <div className="mt-4 flex flex-wrap gap-2">
        {["PENDING_REVIEW", "ALL", "APPROVED", "REVISION_REQUESTED", "REJECTED"].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              statusFilter === st ? "bg-forest text-ivory" : "border border-[var(--border)] bg-[var(--surface)]"
            }`}
          >
            {st.replaceAll("_", " ")}
          </button>
        ))}
      </div>

      <input
        type="text"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Review notes / correction feedback / rejection reason..."
        className="mt-4 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm"
      />
      {error && (
        <p className="mt-2 text-xs text-red-700 dark:text-red-300">{error}</p>
      )}

      <div className="mt-5 space-y-3">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading…</p>
        ) : items.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            No submissions in this queue. (Students must click{" "}
            <strong>Submit for Verification</strong> — drafts do not appear here.)
          </div>
        ) : (
          items.map((item) => {
            const id = String(item.id);
            const st = String(item.status ?? "");
            const lock = typeof item.lock_version === "number" ? item.lock_version : undefined;
            return (
              <div key={id} className="portal-card flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">
                    {String(item.submission_code ?? "")} · by {String(item.student_name ?? "Student")}
                  </p>
                  <p className="text-lg font-semibold">{String(item.common_name ?? "")}</p>
                  <p className="text-xs italic text-[var(--text-secondary)]">
                    {String(item.scientific_name ?? "")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={st} />
                  {st === "PENDING_REVIEW" && (
                    <>
                      <button
                        type="button"
                        onClick={() => void act(id, "approve", lock)}
                        className="rounded-full bg-emeraldBrand px-3.5 py-1.5 text-xs font-semibold text-ivory"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void act(id, "correct", lock)}
                        className="rounded-full border border-amber-500/40 px-3.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300"
                      >
                        Request Fix
                      </button>
                      <button
                        type="button"
                        onClick={() => void act(id, "reject", lock)}
                        className="rounded-full border border-red-500/30 px-3.5 py-1.5 text-xs font-semibold text-red-700"
                      >
                        Reject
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
