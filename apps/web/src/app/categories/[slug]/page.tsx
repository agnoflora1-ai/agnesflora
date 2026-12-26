import React, { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import {
  categoryFromSlug,
  PLANT_CATEGORY_DESCRIPTIONS,
  PLANT_CATEGORY_LABELS,
  PLANT_CATEGORY_SLUGS,
} from "@agnesflora/constants";
import { ExploreClient } from "@/components/ExploreClient";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const category = categoryFromSlug(slug);
  if (!category) return { title: "Category Not Found" };
  return {
    title: PLANT_CATEGORY_LABELS[category],
    description: PLANT_CATEGORY_DESCRIPTIONS[category],
    alternates: { canonical: `/categories/${PLANT_CATEGORY_SLUGS[category]}` },
  };
}

export default async function CategoryDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const category = categoryFromSlug(slug);
  if (!category) notFound();

  return (
    <div>
      <section className="mx-auto max-w-6xl px-4 pt-12 sm:px-6 lg:px-8">
        <Link
          href="/categories"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
        >
          <ArrowLeft className="h-4 w-4" /> All Botanical Categories
        </Link>
        <p className="mt-5 font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--text-muted)]">
          Category · {category}
        </p>
        <h1 className="mt-1 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          {PLANT_CATEGORY_LABELS[category]}
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          {PLANT_CATEGORY_DESCRIPTIONS[category]}
        </p>
      </section>

      <Suspense
        fallback={
          <div className="mx-auto max-w-6xl px-4 py-10 text-sm text-[var(--text-muted)]">
            Loading category specimens...
          </div>
        }
      >
        <ExploreClient fixedCategory={category} />
      </Suspense>
    </div>
  );
}
