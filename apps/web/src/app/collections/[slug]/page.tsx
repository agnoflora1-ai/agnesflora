import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Leaf } from "lucide-react";
import { fetchPublicCollectionDetail } from "@/lib/api";
import { PlantCard } from "@/components/PlantCard";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const col = await fetchPublicCollectionDetail(slug);
  if (!col) return { title: "Collection Not Found" };
  return {
    title: col.title,
    description: col.description,
    alternates: { canonical: `/collections/${col.slug}` },
  };
}

export default async function CollectionDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const col = await fetchPublicCollectionDetail(slug);
  if (!col) notFound();

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <Link
        href="/collections"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
      >
        <ArrowLeft className="h-4 w-4" /> All Collections
      </Link>

      <div className="mt-4">
        <h1 className="font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          {col.title}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--text-secondary)]">{col.description}</p>
        <p className="mt-1 font-mono text-xs text-[var(--text-muted)]">
          {col.plant_count} published specimen{col.plant_count === 1 ? "" : "s"}
        </p>
      </div>

      {col.plants.length === 0 ? (
        <div className="glass-panel mt-10 rounded-3xl p-12 text-center">
          <Leaf className="mx-auto h-10 w-10 text-sage" />
          <p className="mt-3 text-sm text-[var(--text-secondary)]">
            No published plants match this collection yet.
          </p>
        </div>
      ) : (
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {col.plants.map((plant) => (
            <PlantCard key={plant.id} plant={plant} />
          ))}
        </div>
      )}
    </div>
  );
}
