import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { APIRequestError, fetchPublicPlantBySlug, SITE_URL } from "@/lib/api";
import { PlantDetailView } from "@/components/PlantDetailView";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  try {
    const { data: plant } = await fetchPublicPlantBySlug(slug);
    return {
      title: `${plant.common_name} (${plant.scientific_name})`,
      description:
        plant.summary ||
        plant.description?.slice(0, 160) ||
        `Botanical profile of ${plant.common_name} at St. Agnes College, Mangaluru.`,
      alternates: { canonical: `/plants/${plant.slug}` },
      openGraph: {
        title: `${plant.common_name} — ${plant.scientific_name}`,
        description: plant.summary || undefined,
        url: `${SITE_URL}/plants/${plant.slug}`,
        images: plant.primary_image_url ? [plant.primary_image_url] : undefined,
      },
    };
  } catch {
    return { title: "Plant Profile" };
  }
}

export default async function PlantDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  try {
    const { data: plant } = await fetchPublicPlantBySlug(slug);
    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "Taxon",
      name: plant.scientific_name,
      alternateName: [plant.common_name, plant.local_name].filter(Boolean),
      description: plant.summary || plant.description || undefined,
      image: plant.primary_image_url || undefined,
      url: `${SITE_URL}/plants/${plant.slug}`,
    };
    return (
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <PlantDetailView plant={plant} />
      </>
    );
  } catch (err) {
    const message =
      err instanceof APIRequestError
        ? err.message
        : "Unable to load this botanical record right now.";
    const code = err instanceof APIRequestError ? err.code : "LOAD_ERROR";
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <div className="glass-panel rounded-3xl p-10">
          <AlertCircle className="mx-auto h-9 w-9 text-amber-600 dark:text-amber-400" />
          <h1 className="mt-4 font-display text-3xl font-semibold text-[var(--text-primary)]">
            Plant Record Unavailable
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">{message}</p>
          <p className="mt-2 font-mono text-xs text-[var(--text-muted)]">{code}</p>
          <Link
            href="/explore"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-sm font-medium text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
          >
            <ArrowLeft className="h-4 w-4" /> Return to Explore
          </Link>
        </div>
      </div>
    );
  }
}
