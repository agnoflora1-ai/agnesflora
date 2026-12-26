import React from "react";
import Link from "next/link";
import { ArrowUpRight, Leaf, MapPin } from "lucide-react";
import { PLANT_CATEGORY_LABELS } from "@agnesflora/constants";
import type { PublicPlantSummary } from "@agnesflora/shared-types";

export function PlantCard({ plant }: { plant: PublicPlantSummary }) {
  return (
    <Link
      href={`/plants/${plant.slug}`}
      className="glass-panel group flex h-full flex-col overflow-hidden rounded-3xl transition-all duration-300 hover:-translate-y-1 hover:border-emeraldBrand/45 hover:shadow-glass dark:hover:shadow-glassDark"
    >
      <div className="relative h-52 w-full overflow-hidden bg-[var(--surface-elevated)]">
        {plant.primary_image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={plant.primary_image_url}
            alt={plant.common_name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full items-center justify-center bg-gradient-to-br from-emeraldBrand/10 via-sage-soft/20 to-[var(--surface-elevated)]">
            <Leaf className="h-11 w-11 text-sage/80" strokeWidth={1.25} />
          </div>
        )}
        <div className="absolute left-3.5 top-3.5 flex flex-wrap gap-1.5">
          <span className="rounded-full bg-forest/85 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-ivory backdrop-blur-sm">
            {PLANT_CATEGORY_LABELS[plant.category]}
          </span>
          {plant.is_native === true && (
            <span className="rounded-full bg-emeraldBrand/90 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-ivory backdrop-blur-sm">
              Native
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-2">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
            {plant.accession_code}
          </p>
          <ArrowUpRight className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-emeraldBrand dark:group-hover:text-emeraldBrand-dark" />
        </div>

        <h3 className="mt-1.5 font-display text-2xl font-semibold leading-snug text-[var(--text-primary)]">
          {plant.common_name}
        </h3>
        <p className="text-sm italic text-emeraldBrand dark:text-emeraldBrand-dark">
          {plant.scientific_name}
        </p>

        {plant.local_name && (
          <p className="mt-1 text-xs text-[var(--text-muted)]">{plant.local_name}</p>
        )}

        {plant.summary && (
          <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
            {plant.summary}
          </p>
        )}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4 text-xs text-[var(--text-muted)]">
          {plant.family ? (
            <span className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-[11px]">
              {plant.family}
            </span>
          ) : (
            <span />
          )}
          {plant.location_name && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3 w-3 text-emeraldBrand dark:text-emeraldBrand-dark" />
              {plant.location_name}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
