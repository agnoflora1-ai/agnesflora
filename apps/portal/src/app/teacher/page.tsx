"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { fetchTeacherDashboard } from "@/lib/api";

export default function TeacherDashboardPage() {
  const { accessToken, profile } = useAuth();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!accessToken) return;
    fetchTeacherDashboard(accessToken)
      .then((res) => setData(res.data))
      .finally(() => setLoading(false));
  }, [accessToken]);

  return (
    <PortalShell allowedRoles={["TEACHER", "SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">
            Faculty Dashboard
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Welcome, {profile?.full_name}. Review student submissions and manage campus flora.
          </p>
        </div>
        <Link
          href="/teacher/submissions"
          className="rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory"
        >
          Open Review Queue
        </Link>
      </div>

      {loading ? (
        <p className="mt-8 text-sm text-[var(--text-muted)]">Loading…</p>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: "Total", value: data?.total_submissions ?? 0 },
            { label: "Pending", value: data?.pending_verification ?? 0 },
            { label: "Approved", value: data?.approved_plants ?? 0 },
            { label: "Rejected", value: data?.rejected_submissions ?? 0 },
            { label: "Corrections", value: data?.correction_requests ?? 0 },
            { label: "Contributors", value: data?.active_student_contributors ?? 0 },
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
    </PortalShell>
  );
}
