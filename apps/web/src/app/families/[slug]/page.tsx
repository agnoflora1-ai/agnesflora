import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { fetchPublicFamilyDetail } from "@/lib/api";
import { PlantCard } from "@/components/PlantCard";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const fam = await fetchPublicFamilyDetail(slug);
  if (!fam) return { title: "Botanical Family Not Found" };
  return {
    title: `${fam.family} Family`,
    description: `Explore ${fam.plant_count} verified campus plant records in the ${fam.family} family.`,
    alternates: { canonical: `/families/${fam.slug}` },
  };
}

export default async function FamilyDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const fam = await fetchPublicFamilyDetail(slug);
  if (!fam) notFound();

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <Link
        href="/families"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
      >
        <ArrowLeft className="h-4 w-4" /> All Botanical Families
      </Link>

      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
          Plantae → Family
        </p>
        <h1 className="mt-1 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          {fam.family}
        </h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          {fam.plant_count} published record{fam.plant_count === 1 ? "" : "s"}
          {fam.genera.length > 0 ? ` · Genera: ${fam.genera.join(", ")}` : ""}
        </p>
      </div>

      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {fam.plants.map((plant) => (
          <PlantCard key={plant.id} plant={plant} />
        ))}
      </div>
    </div>
  );
}
