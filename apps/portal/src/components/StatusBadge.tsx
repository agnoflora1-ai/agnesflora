import React from "react";

const STYLES: Record<string, string> = {
  APPROVED: "bg-emeraldBrand/15 text-emeraldBrand dark:text-emeraldBrand-dark",
  PUBLISHED: "bg-emeraldBrand/15 text-emeraldBrand dark:text-emeraldBrand-dark",
  ACTIVE: "bg-emeraldBrand/15 text-emeraldBrand dark:text-emeraldBrand-dark",
  HEALTHY: "bg-emeraldBrand/15 text-emeraldBrand dark:text-emeraldBrand-dark",
  PENDING_REVIEW: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  REVISION_REQUESTED: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  DEGRADED: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  REJECTED: "bg-red-500/15 text-red-700 dark:text-red-300",
  REVOKED: "bg-red-500/15 text-red-700 dark:text-red-300",
  SUSPENDED: "bg-red-500/15 text-red-700 dark:text-red-300",
  UNAVAILABLE: "bg-red-500/15 text-red-700 dark:text-red-300",
  ARCHIVED: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  DRAFT: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
};

export function StatusBadge({ status }: { status: string }) {
  const cls = STYLES[status] ?? "bg-slate-500/15 text-slate-700 dark:text-slate-300";
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${cls}`}>
      {status.replaceAll("_", " ")}
    </span>
  );
}
