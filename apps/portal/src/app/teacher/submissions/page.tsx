"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Eye, Search, X } from "lucide-react";
import { CONSERVATION_STATUS_LABELS } from "@agnesflora/constants";
import type { ConservationStatus } from "@agnesflora/shared-types";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import {
  fetchTeacherSubmissionDetail,
  fetchTeacherSubmissions,
  teacherApproveSubmission,
  teacherRejectSubmission,
  teacherRequestCorrections,
} from "@/lib/api";

interface SubmissionDetail {
  id: string;
  submission_code?: string;
  status?: string;
  lock_version?: number;
  student_name?: string;
  submitted_at?: string;
  reviewer_notes?: string;
  rejection_reason?: string;
  payload?: Record<string, unknown>;
  images?: Array<{ id?: string; url?: string; image_type?: string; caption?: string }>;
}

function DetailRow({ label, value }: { label: string; value: unknown }) {
  const txt = value ? String(value).trim() : "";
  if (!txt) return null;
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
        {label}
      </p>
      <p className="mt-0.5 text-sm text-[var(--text-primary)]">{txt}</p>
    </div>
  );
}

export default function TeacherSubmissionsPage() {
  const { accessToken } = useAuth();
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [statusFilter, setStatusFilter] = useState("PENDING_REVIEW");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Detail modal
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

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

  const openDetail = async (id: string) => {
    if (!accessToken) return;
    setDetailLoading(true);
    setError(null);
    try {
      const res = await fetchTeacherSubmissionDetail(accessToken, id);
      setDetail(res.data as unknown as SubmissionDetail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load submission details.");
    } finally {
      setDetailLoading(false);
    }
  };

  const act = async (id: string, action: "approve" | "reject" | "correct", lockVersion?: number) => {
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    setBusyId(id);
    try {
      if (action === "approve") {
        await teacherApproveSubmission(accessToken, id, {
          verification_notes: notes.trim() || "Verified by faculty via web portal.",
          expected_lock_version: lockVersion,
        });
        setNotice("Plant approved and published to the public botanical garden.");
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
        setNotice("Submission rejected with feedback sent to the student.");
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
        setNotice("Correction request sent back to the student.");
      }
      setNotes("");
      setDetail(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusyId(null);
    }
  };

  const q = search.trim().toLowerCase();
  const visible = q
    ? items.filter(
        (item) =>
          String(item.common_name ?? "").toLowerCase().includes(q) ||
          String(item.scientific_name ?? "").toLowerCase().includes(q) ||
          String(item.submission_code ?? "").toLowerCase().includes(q) ||
          String(item.student_name ?? "").toLowerCase().includes(q)
      )
    : items;

  const p = (detail?.payload ?? {}) as Record<string, unknown>;
  const detailImages = Array.isArray(detail?.images) ? detail.images : [];

  return (
    <PortalShell allowedRoles={["TEACHER", "SUPER_ADMIN"]}>
      <h1 className="font-display text-4xl font-semibold">Submissions Review</h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Inspect full botanical details and photos before approving student submissions for public
        display and permanent QR generation.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {["PENDING_REVIEW", "ALL", "APPROVED", "REVISION_REQUESTED", "REJECTED"].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              statusFilter === st
                ? "bg-forest text-ivory"
                : "border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-elevated)]"
            }`}
          >
            {st.replaceAll("_", " ")}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[var(--text-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search plant, code, or student..."
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 pl-10 pr-4 text-sm"
          />
        </div>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Review notes / correction feedback / rejection reason..."
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm"
        />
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
        ) : visible.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            No submissions in this queue. (Students must click{" "}
            <strong>Submit for Verification</strong> — drafts do not appear here.)
          </div>
        ) : (
          visible.map((item) => {
            const id = String(item.id);
            const st = String(item.status ?? "");
            const lock = typeof item.lock_version === "number" ? item.lock_version : undefined;
            const isBusy = busyId === id;
            return (
              <div
                key={id}
                className="portal-card flex flex-wrap items-center justify-between gap-4 p-5"
              >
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
                  <button
                    type="button"
                    onClick={() => void openDetail(id)}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
                  >
                    <Eye className="h-3.5 w-3.5" /> Inspect
                  </button>
                  {st === "PENDING_REVIEW" && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void act(id, "approve", lock)}
                        className="rounded-full bg-emeraldBrand px-3.5 py-1.5 text-xs font-semibold text-ivory disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void act(id, "correct", lock)}
                        className="rounded-full border border-amber-500/40 px-3.5 py-1.5 text-xs font-semibold text-amber-800 disabled:opacity-50 dark:text-amber-300"
                      >
                        Request Fix
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void act(id, "reject", lock)}
                        className="rounded-full border border-red-500/30 px-3.5 py-1.5 text-xs font-semibold text-red-700 disabled:opacity-50 dark:text-red-300"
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

      {/* Submission Inspection Modal */}
      {(detail || detailLoading) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="portal-card max-h-[88vh] w-full max-w-2xl overflow-y-auto p-6">
            {detailLoading && !detail ? (
              <p className="py-8 text-center text-sm text-[var(--text-muted)]">
                Loading full submission details…
              </p>
            ) : detail ? (
              <>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {detail.submission_code}
                      </span>
                      <StatusBadge status={String(detail.status ?? "")} />
                    </div>
                    <h2 className="mt-1 font-display text-3xl font-semibold">
                      {String(p.common_name ?? "")}
                    </h2>
                    <p className="text-sm italic text-emeraldBrand dark:text-emeraldBrand-dark">
                      {String(p.scientific_name ?? "")}
                    </p>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      Submitted by {detail.student_name ?? "Student"}
                      {detail.submitted_at
                        ? ` on ${new Date(detail.submitted_at).toLocaleString()}`
                        : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetail(null)}
                    className="rounded-lg border border-[var(--border)] p-1.5"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {detailImages.length > 0 && (
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {detailImages.map((img, i) =>
                      img.url ? (
                        <a
                          key={img.id ?? i}
                          href={img.url}
                          target="_blank"
                          rel="noreferrer"
                          className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={img.url}
                            alt={img.caption || img.image_type || "Submitted plant"}
                            className="h-32 w-full object-cover"
                          />
                          <p className="px-2 py-1 font-mono text-[9px] uppercase text-[var(--text-muted)]">
                            {(img.image_type ?? "PHOTO").replaceAll("_", " ")}
                          </p>
                        </a>
                      ) : null
                    )}
                  </div>
                )}

                <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                  <DetailRow label="Category" value={p.category} />
                  <DetailRow label="Origin" value={p.origin_type} />
                  <DetailRow
                    label="Conservation Status"
                    value={
                      CONSERVATION_STATUS_LABELS[
                        (String(p.conservation_status || "UNKNOWN") as ConservationStatus)
                      ] ?? String(p.conservation_status || "Not Assessed")
                    }
                  />
                  <DetailRow label="Kannada Name" value={p.kannada_name} />
                  <DetailRow label="Malayalam / Hindi" value={[p.malayalam_name, p.hindi_name].filter(Boolean).join(" / ")} />
                  <DetailRow label="Family" value={p.family} />
                  <DetailRow label="Genus / Species" value={[p.genus, p.species].filter(Boolean).join(" ")} />
                  <DetailRow label="Habitat" value={p.habitat} />
                  <DetailRow label="Location" value={[p.college_block, p.garden_area].filter(Boolean).join(" · ")} />
                </div>

                <div className="mt-2.5 space-y-2.5">
                  <DetailRow label="Description" value={p.general_description} />
                  <DetailRow label="Medicinal Uses (Educational)" value={p.medicinal_uses} />
                  <DetailRow label="Ecological Importance" value={p.ecological_importance} />
                  <DetailRow label="Previous Feedback" value={detail.rejection_reason || detail.reviewer_notes} />
                </div>

                {detail.status === "PENDING_REVIEW" && (
                  <div className="mt-5 space-y-3 border-t border-[var(--border)] pt-4">
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional approval note, or required explanation (min 5 chars) for Request Fix / Reject..."
                      className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-sm"
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={busyId === detail.id}
                        onClick={() => void act(detail.id, "reject", detail.lock_version)}
                        className="rounded-full border border-red-500/40 px-4 py-2 text-xs font-semibold text-red-700 disabled:opacity-50 dark:text-red-300"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={busyId === detail.id}
                        onClick={() => void act(detail.id, "correct", detail.lock_version)}
                        className="rounded-full border border-amber-500/40 px-4 py-2 text-xs font-semibold text-amber-800 disabled:opacity-50 dark:text-amber-300"
                      >
                        Request Fix
                      </button>
                      <button
                        type="button"
                        disabled={busyId === detail.id}
                        onClick={() => void act(detail.id, "approve", detail.lock_version)}
                        className="rounded-full bg-emeraldBrand px-5 py-2 text-xs font-semibold text-ivory disabled:opacity-50"
                      >
                        Approve &amp; Publish
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}
    </PortalShell>
  );
}
