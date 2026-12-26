import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { GitBranch } from "lucide-react";
import { fetchPublicFamilies } from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Botanical Families & Taxonomy Explorer",
  description: "Explore approved campus plants organized by scientific botanical family and genus.",
  alternates: { canonical: "/families" },
};

export default async function FamiliesPage() {
  const families = await fetchPublicFamilies();

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
          Interactive Taxonomy Explorer
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          Botanical Families
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          Browse verified plant records grouped by botanical family and genus across St. Agnes
          College.
        </p>
      </div>

      {families.length === 0 ? (
        <div className="glass-panel mt-10 rounded-3xl p-12 text-center">
          <GitBranch className="mx-auto h-10 w-10 text-sage" />
          <h2 className="mt-3 font-display text-2xl font-semibold text-[var(--text-primary)]">
            No Public Families Recorded Yet
          </h2>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Once approved plants are linked to verified taxonomy records, families appear here
            automatically.
          </p>
        </div>
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {families.map((fam) => (
            <Link
              key={fam.slug}
              href={`/families/${encodeURIComponent(fam.slug)}`}
              className="glass-panel group rounded-3xl p-6 transition-all hover:-translate-y-0.5 hover:border-emeraldBrand/40"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)] group-hover:text-emeraldBrand dark:group-hover:text-emeraldBrand-dark">
                  {fam.family}
                </h2>
                <span className="rounded-full bg-emeraldBrand/10 px-2.5 py-0.5 text-xs font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
                  {fam.plant_count}
                </span>
              </div>
              {fam.genera.length > 0 && (
                <p className="mt-2 text-xs italic text-[var(--text-secondary)]">
                  Genera: {fam.genera.slice(0, 5).join(", ")}
                  {fam.genera.length > 5 ? "…" : ""}
                </p>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
