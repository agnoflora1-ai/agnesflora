"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { fetchStudentDashboard } from "@/lib/api";

export default function StudentDashboardPage() {
  const { accessToken, profile } = useAuth();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!accessToken) return;
    fetchStudentDashboard(accessToken)
      .then((res) => setData(res.data))
      .finally(() => setLoading(false));
  }, [accessToken]);

  const recent = Array.isArray(data?.recent_activity)
    ? (data.recent_activity as Array<Record<string, unknown>>)
    : [];

  return (
    <PortalShell allowedRoles={["STUDENT"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">
            Welcome, {profile?.full_name ?? "Student"}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Submit campus plant records, respond to faculty feedback, and download permanent QR labels.
          </p>
        </div>
        <Link
          href="/student/add-plant"
          className="rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory"
        >
          + Add Plant Record
        </Link>
      </div>

      {loading ? (
        <p className="mt-8 text-sm text-[var(--text-muted)]">Loading dashboard…</p>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-5">
            {[
              { label: "Total", value: data?.total_contributed ?? 0 },
              { label: "Drafts", value: data?.draft_count ?? 0 },
              { label: "Pending", value: data?.pending_review_count ?? 0 },
              { label: "Approved", value: data?.approved_count ?? 0 },
              { label: "Rejected", value: data?.rejected_count ?? 0 },
            ].map((stat) => (
              <div key={stat.label} className="portal-card p-5 text-center">
                <p className="font-display text-3xl font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
                  {String(stat.value)}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">{stat.label}</p>
              </div>
            ))}
          </div>

          <h2 className="mt-8 font-display text-2xl font-semibold">Recent Activity</h2>
          <div className="mt-3 space-y-3">
            {recent.length === 0 ? (
              <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
                No plant submissions yet. Click <strong>+ Add Plant Record</strong> to start.
              </div>
            ) : (
              recent.map((item) => (
                <div key={String(item.id)} className="portal-card flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <p className="font-mono text-[10px] text-[var(--text-muted)]">
                      {String(item.submission_code ?? "")}
                    </p>
                    <p className="text-base font-semibold">{String(item.common_name ?? "")}</p>
                    <p className="text-xs italic text-[var(--text-secondary)]">
                      {String(item.scientific_name ?? "")}
                    </p>
                  </div>
                  <StatusBadge status={String(item.status ?? "DRAFT")} />
                </div>
              ))
            )}
          </div>
        </>
      )}
    </PortalShell>
  );
}
