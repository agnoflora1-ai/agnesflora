import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Layers } from "lucide-react";
import { fetchPublicCollections } from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Curated Botanical Collections",
  description: "Dynamic campus collections built live from approved AgnesFlora botanical records.",
  alternates: { canonical: "/collections" },
};

export default async function CollectionsPage() {
  const collections = await fetchPublicCollections();

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
          Dynamic Collections
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          Campus Flora Collections
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          Live groupings computed directly from approved records—counts reflect the real published
          catalog with zero placeholders.
        </p>
      </div>

      {collections.length === 0 ? (
        <div className="glass-panel mt-10 rounded-3xl p-12 text-center">
          <Layers className="mx-auto h-10 w-10 text-sage" />
          <p className="mt-3 text-sm text-[var(--text-secondary)]">
            Connect the FastAPI backend to view live collection counts.
          </p>
        </div>
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {collections.map((col) => (
            <Link
              key={col.slug}
              href={`/collections/${encodeURIComponent(col.slug)}`}
              className="glass-panel group rounded-3xl p-6 transition-all hover:-translate-y-0.5 hover:border-emeraldBrand/40"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)] group-hover:text-emeraldBrand dark:group-hover:text-emeraldBrand-dark">
                  {col.title}
                </h2>
                <span className="rounded-full bg-forest px-2.5 py-0.5 text-xs font-semibold text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep">
                  {col.plant_count}
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                {col.description}
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
