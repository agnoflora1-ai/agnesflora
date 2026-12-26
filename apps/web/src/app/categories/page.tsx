import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Leaf } from "lucide-react";
import {
  PLANT_CATEGORIES,
  PLANT_CATEGORY_DESCRIPTIONS,
  PLANT_CATEGORY_LABELS,
  PLANT_CATEGORY_SLUGS,
} from "@agnesflora/constants";
import { fetchCategoriesOverview } from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Botanical Categories",
  description:
    "Browse all 14 botanical plant categories documented across St. Agnes College (Autonomous), Mangaluru.",
  alternates: { canonical: "/categories" },
};

export default async function CategoriesPage() {
  const { data } = await fetchCategoriesOverview();
  const byCategory = new Map((data ?? []).map((item) => [item.category, item]));

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
          Taxonomy Directory
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          Botanical Categories
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          Explore campus plants grouped by growth form, ecology, and documented use. Counts reflect
          only live approved and published records.
        </p>
      </div>

      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {PLANT_CATEGORIES.map((category) => {
          const stats = byCategory.get(category);
          const slug = PLANT_CATEGORY_SLUGS[category];
          return (
            <Link
              key={category}
              href={`/categories/${slug}`}
              className="glass-panel group flex h-full flex-col overflow-hidden rounded-3xl transition-all hover:-translate-y-0.5 hover:border-emeraldBrand/45 hover:shadow-glass dark:hover:shadow-glassDark"
            >
              <div className="relative h-36 w-full bg-[var(--surface-elevated)]">
                {stats?.sample_image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={stats.sample_image_url}
                    alt={PLANT_CATEGORY_LABELS[category]}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center bg-gradient-to-br from-emeraldBrand/10 via-sage-soft/20 to-[var(--surface-elevated)]">
                    <Leaf className="h-9 w-9 text-sage/80" strokeWidth={1.25} />
                  </div>
                )}
              </div>

              <div className="flex flex-1 flex-col p-6">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                    {stats ? `${stats.plant_count} approved` : category}
                  </span>
                  <ArrowRight className="h-4 w-4 text-emeraldBrand transition-transform group-hover:translate-x-1 dark:text-emeraldBrand-dark" />
                </div>
                <h2 className="mt-2 font-display text-3xl font-semibold text-[var(--text-primary)]">
                  {PLANT_CATEGORY_LABELS[category]}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {PLANT_CATEGORY_DESCRIPTIONS[category]}
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
