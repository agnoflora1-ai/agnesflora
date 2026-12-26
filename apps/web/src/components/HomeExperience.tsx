"use client";

import React, { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  Compass,
  Flower2,
  Leaf,
  MapPin,
  QrCode,
  Search,
  ShieldCheck,
  Sparkles,
  Sprout,
  Trees,
} from "lucide-react";
import {
  PLANT_CATEGORIES,
  PLANT_CATEGORY_LABELS,
  PLANT_CATEGORY_SLUGS,
  PLATFORM_IDENTITY,
} from "@agnesflora/constants";
import type { HomepagePayload } from "@agnesflora/shared-types";
import { BotanicalHeroCanvas } from "@/components/BotanicalHeroCanvas";
import { ScrollReveal } from "@/components/ScrollReveal";
import { AnimatedCounter } from "@/components/AnimatedCounter";
import { PlantCard } from "@/components/PlantCard";

export function HomeExperience({
  homepage,
  backendStatus,
}: {
  homepage: HomepagePayload | null;
  backendStatus: {
    reachable: boolean;
    overall: string;
    supabase: string;
    redis: string;
  };
}) {
  const [activeZoneId, setActiveZoneId] = useState<string | null>(
    homepage?.campus_zones?.[0]?.id ?? null
  );

  const statusDot =
    backendStatus.overall === "ready"
      ? "bg-emerald-500"
      : backendStatus.reachable
        ? "bg-amber-500"
        : "bg-slate-400";

  const stats = homepage?.stats;
  const categories = homepage?.categories?.slice(0, 8) ?? [];
  const featured = homepage?.featured_plants ?? [];
  const daily = homepage?.plant_of_the_day ?? null;
  const zones = homepage?.campus_zones ?? [];
  const activeZone = zones.find((z) => z.id === activeZoneId) ?? zones[0] ?? null;

  return (
    <div>
      {/* 1. Cinematic Botanical Hero */}
      <section className="botanical-grid-bg relative -mt-20 overflow-hidden border-b border-[var(--border)] pt-28">
        <div className="pointer-events-none absolute -right-28 top-6 h-[28rem] w-[28rem] rounded-full bg-emeraldBrand/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-sage/20 blur-3xl" />

        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-6 sm:px-6 lg:grid-cols-12 lg:px-8 lg:pb-24">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-7"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] backdrop-blur-md">
              <Sprout className="h-3.5 w-3.5 text-emeraldBrand dark:text-emeraldBrand-dark" />
              <span>{PLATFORM_IDENTITY.institution} · Mangaluru</span>
            </div>

            <h1 className="mt-6 font-display text-5xl font-semibold leading-[1.03] tracking-tight text-[var(--text-primary)] sm:text-6xl lg:text-7xl">
              Discover the{" "}
              <span className="italic text-emeraldBrand dark:text-emeraldBrand-dark">
                Living World
              </span>{" "}
              Around You.
            </h1>

            <p className="mt-6 max-w-xl text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
              Explore the remarkable diversity of plants growing across the St. Agnes College
              campus. Discover their scientific identities, unique characteristics and ecological
              importance.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/explore"
                className="inline-flex items-center gap-2 rounded-full bg-forest px-6 py-3.5 text-sm font-semibold text-ivory shadow-glass transition-all hover:-translate-y-0.5 hover:bg-emeraldBrand dark:bg-emeraldBrand-dark dark:text-forest-deep dark:hover:bg-sage-soft"
              >
                <Compass className="h-4 w-4" />
                Explore the Garden
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/categories"
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-6 py-3.5 text-sm font-semibold text-[var(--text-primary)] backdrop-blur-md transition-colors hover:border-emeraldBrand/40 hover:bg-[var(--surface-elevated)]"
              >
                <Search className="h-4 w-4 text-emeraldBrand dark:text-emeraldBrand-dark" />
                Discover Plant Species
              </Link>
            </div>

            <div className="mt-10 inline-flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-glass)] px-4 py-2.5 text-xs text-[var(--text-secondary)] backdrop-blur-md">
              <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
                <span className={`h-2 w-2 rounded-full ${statusDot}`} />
                API: {backendStatus.reachable ? backendStatus.overall : "offline"}
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                DB: {backendStatus.supabase}
              </span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Cache: {backendStatus.redis}
              </span>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.85, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-5"
          >
            <div className="glass-panel rounded-[32px] p-4 shadow-glass dark:shadow-glassDark">
              <BotanicalHeroCanvas />
              <div className="mt-1 flex items-center justify-between px-3 pb-2 text-[11px] text-[var(--text-muted)]">
                <span className="font-mono uppercase tracking-[0.16em]">Interactive Herbarium</span>
                <span>WebGL · Reduced-Motion Safe</span>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 2. Animated Introduction */}
      <section className="mx-auto max-w-4xl px-4 py-20 text-center sm:px-6 lg:px-8">
        <ScrollReveal>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emeraldBrand dark:text-emeraldBrand-dark">
            Living Digital Herbarium
          </p>
          <h2 className="mt-4 font-display text-3xl font-medium leading-snug text-[var(--text-primary)] sm:text-5xl">
            Every tree, fern, and flowering border carries a{" "}
            <span className="italic">botanical story</span> worth knowing.
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            Curated by faculty and student contributors through the private AgnesFlora workflow,
            this open archive connects physical campus flora with verified taxonomic knowledge,
            conservation insights, and instant QR plaques.
          </p>
        </ScrollReveal>
      </section>

      {/* 3. Live Biodiversity Statistics */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 lg:px-8">
        <ScrollReveal>
          <div className="glass-panel rounded-[28px] p-6 shadow-glass dark:shadow-glassDark sm:p-10">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emeraldBrand dark:text-emeraldBrand-dark">
                  Live Archive Snapshot
                </p>
                <h2 className="mt-1.5 font-display text-3xl font-semibold text-[var(--text-primary)]">
                  Campus Biodiversity Figures
                </h2>
              </div>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {stats ? "Live from FastAPI + PostgreSQL" : "Awaiting database connection"}
              </span>
            </div>

            {stats ? (
              <div className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-4">
                {[
                  { label: "Approved Plants", value: stats.total_plants, icon: Trees },
                  { label: "Botanical Families", value: stats.total_families, icon: Leaf },
                  { label: "Native Species", value: stats.native_species, icon: Sprout },
                  { label: "Campus Zones", value: stats.campus_zones, icon: MapPin },
                ].map((metric) => {
                  const Icon = metric.icon;
                  return (
                    <div key={metric.label} className="space-y-1.5">
                      <Icon className="h-5 w-5 text-emeraldBrand dark:text-emeraldBrand-dark" />
                      <p className="font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
                        <AnimatedCounter value={metric.value} />
                      </p>
                      <p className="text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">
                        {metric.label}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="mt-6 text-sm text-[var(--text-secondary)]">
                Live biodiversity counts will populate automatically once the FastAPI backend is
                connected to Supabase PostgreSQL and approved plant records are published.
              </p>
            )}
          </div>
        </ScrollReveal>
      </section>

      {/* 4. Plant Category Explorer */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 lg:px-8">
        <ScrollReveal>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emeraldBrand dark:text-emeraldBrand-dark">
                Taxonomy &amp; Form
              </p>
              <h2 className="mt-1.5 font-display text-3xl font-semibold text-[var(--text-primary)] sm:text-4xl">
                Explore by Category
              </h2>
            </div>
            <Link
              href="/categories"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
            >
              All 14 categories <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </ScrollReveal>

        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {(categories.length > 0
            ? categories
            : PLANT_CATEGORIES.slice(0, 8).map((cat) => ({
                category: cat,
                slug: PLANT_CATEGORY_SLUGS[cat],
                label: PLANT_CATEGORY_LABELS[cat],
                plant_count: null as number | null,
              }))
          ).map((cat, idx) => (
            <ScrollReveal key={cat.category} delay={idx * 0.04}>
              <Link
                href={`/categories/${cat.slug}`}
                className="glass-panel group flex h-full flex-col justify-between rounded-2xl p-5 transition-all hover:-translate-y-0.5 hover:border-emeraldBrand/45 hover:shadow-glass dark:hover:shadow-glassDark"
              >
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                  {cat.plant_count !== null ? `${cat.plant_count} documented` : cat.category}
                </span>
                <div className="mt-7 flex items-center justify-between">
                  <span className="font-display text-2xl font-medium text-[var(--text-primary)]">
                    {cat.label}
                  </span>
                  <ArrowRight className="h-4 w-4 text-emeraldBrand transition-transform group-hover:translate-x-1 dark:text-emeraldBrand-dark" />
                </div>
              </Link>
            </ScrollReveal>
          ))}
        </div>
      </section>

      {/* 5. Featured Plant Collection */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 lg:px-8">
        <ScrollReveal>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emeraldBrand dark:text-emeraldBrand-dark">
                Curated Specimens
              </p>
              <h2 className="mt-1.5 font-display text-3xl font-semibold text-[var(--text-primary)] sm:text-4xl">
                Featured Plant Collection
              </h2>
            </div>
            <Link
              href="/explore?sort=featured"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
            >
              Browse collection <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </ScrollReveal>

        {featured.length > 0 ? (
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {featured.map((plant, idx) => (
              <ScrollReveal key={plant.id} delay={idx * 0.05}>
                <PlantCard plant={plant} />
              </ScrollReveal>
            ))}
          </div>
        ) : (
          <div className="glass-panel mt-8 rounded-3xl p-10 text-center">
            <Sparkles className="mx-auto h-8 w-8 text-sage" />
            <h3 className="mt-3 font-display text-2xl font-semibold text-[var(--text-primary)]">
              Collection Awaiting Published Specimens
            </h3>
            <p className="mx-auto mt-2 max-w-lg text-sm text-[var(--text-secondary)]">
              No placeholder specimens are shown here. Once faculty publish approved plants in
              Supabase PostgreSQL, featured botanical records will appear automatically.
            </p>
          </div>
        )}
      </section>

      {/* 6. Plant of the Day */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 lg:px-8">
        <ScrollReveal>
          <div className="overflow-hidden rounded-[32px] border border-[var(--border)] bg-gradient-to-br from-forest to-forest-deep p-8 text-ivory shadow-glass sm:p-12">
            <div className="grid items-center gap-8 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <p className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-sage-soft">
                  <Flower2 className="h-3.5 w-3.5" />
                  Plant of the Day
                </p>
                {daily ? (
                  <>
                    <h2 className="mt-4 font-display text-4xl font-semibold sm:text-5xl">
                      {daily.common_name}
                    </h2>
                    <p className="mt-1 text-lg italic text-sage-soft">{daily.scientific_name}</p>
                    {daily.summary && (
                      <p className="mt-4 max-w-xl text-sm leading-relaxed text-ivory/80 sm:text-base">
                        {daily.summary}
                      </p>
                    )}
                    <Link
                      href={`/plants/${daily.slug}`}
                      className="mt-7 inline-flex items-center gap-2 rounded-full bg-ivory px-6 py-3 text-sm font-semibold text-forest transition-transform hover:-translate-y-0.5"
                    >
                      Read Full Botanical Profile <ArrowRight className="h-4 w-4" />
                    </Link>
                  </>
                ) : (
                  <>
                    <h2 className="mt-4 font-display text-3xl font-semibold sm:text-4xl">
                      Daily Botanical Spotlight
                    </h2>
                    <p className="mt-3 max-w-xl text-sm leading-relaxed text-ivory/75">
                      Each day, AgnesFlora deterministically highlights one faculty-approved plant
                      growing on campus so visitors can discover a new species with every visit.
                    </p>
                    <Link
                      href="/explore"
                      className="mt-6 inline-flex items-center gap-2 rounded-full border border-sage-soft/40 px-5 py-2.5 text-sm font-medium text-ivory hover:bg-ivory/10"
                    >
                      Explore Catalog <ArrowRight className="h-4 w-4" />
                    </Link>
                  </>
                )}
              </div>

              <div className="lg:col-span-5">
                <div className="aspect-[4/3] overflow-hidden rounded-3xl border border-ivory/15 bg-ivory/5">
                  {daily?.primary_image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={daily.primary_image_url}
                      alt={daily.common_name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center p-6 text-center text-sage-soft/80">
                      <Leaf className="h-12 w-12" strokeWidth={1.2} />
                      <span className="mt-3 font-mono text-[11px] uppercase tracking-[0.18em]">
                        Spotlight Activates on Publish
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </ScrollReveal>
      </section>

      {/* 7. Campus Biodiversity & Interactive Garden Preview */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12">
          <ScrollReveal className="lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emeraldBrand dark:text-emeraldBrand-dark">
              Coastal Karnataka Ecology
            </p>
            <h2 className="mt-2 font-display text-3xl font-semibold text-[var(--text-primary)] sm:text-4xl">
              Biodiversity Across St. Agnes College
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
              Situated in Bendore, Mangaluru, the campus hosts shaded canopy trees, coastal palms,
              medicinal borders, and teaching gardens shaped by the humid tropical climate of the
              Western Ghats foothills.
            </p>
            <Link
              href="/campus-map"
              className="mt-6 inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:border-emeraldBrand/40"
            >
              <MapPin className="h-4 w-4 text-emeraldBrand dark:text-emeraldBrand-dark" />
              Open Campus Garden Map
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={0.08} className="lg:col-span-7">
            <div className="glass-panel rounded-[28px] p-6">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                  Interactive Zone Preview
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  {zones.length} public zone{zones.length === 1 ? "" : "s"}
                </span>
              </div>

              {zones.length > 0 ? (
                <div className="mt-5 space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {zones.map((zone) => {
                      const active = activeZone?.id === zone.id;
                      return (
                        <button
                          key={zone.id}
                          type="button"
                          onClick={() => setActiveZoneId(zone.id)}
                          className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                              : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-emeraldBrand/40"
                          }`}
                        >
                          {zone.zone_name} ({zone.plant_count})
                        </button>
                      );
                    })}
                  </div>

                  {activeZone && (
                    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]/80 p-5">
                      <p className="font-mono text-[11px] text-emeraldBrand dark:text-emeraldBrand-dark">
                        {activeZone.zone_code}
                      </p>
                      <h3 className="mt-1 font-display text-2xl font-semibold text-[var(--text-primary)]">
                        {activeZone.zone_name}
                      </h3>
                      {activeZone.description && (
                        <p className="mt-2 text-sm text-[var(--text-secondary)]">
                          {activeZone.description}
                        </p>
                      )}
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
                        <span>
                          {activeZone.latitude != null && activeZone.longitude != null
                            ? `Stored GPS: ${activeZone.latitude.toFixed(5)}, ${activeZone.longitude.toFixed(5)}`
                            : "GPS coordinates not yet surveyed"}
                        </span>
                        <Link
                          href={`/explore?location_code=${encodeURIComponent(activeZone.zone_code)}`}
                          className="font-semibold text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                        >
                          View zone flora →
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
                  No campus zones have been published yet. Actual coordinates and zone records are
                  loaded directly from PostgreSQL—never fabricated.
                </div>
              )}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* 8. Educational Botanical Section */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 lg:px-8">
        <ScrollReveal>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emeraldBrand dark:text-emeraldBrand-dark">
            Botanical Literacy
          </p>
          <h2 className="mt-1.5 font-display text-3xl font-semibold text-[var(--text-primary)] sm:text-4xl">
            How to Read the Garden
          </h2>
        </ScrollReveal>

        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {[
            {
              icon: BookOpen,
              title: "Binomial Nomenclature",
              body: "Every specimen pairs a genus and species in Latin italics alongside common and regional names (Kannada, Tulu, or Konkani) when recorded.",
            },
            {
              icon: QrCode,
              title: "Permanent QR Plaques",
              body: "Scanning a garden plaque opens /p/[plantCode] in any Android or iOS browser with zero login required, showing verified botanical details.",
            },
            {
              icon: ShieldCheck,
              title: "Faculty Verification",
              body: "Drafts submitted privately through the Android app are never exposed publicly until reviewed, approved, and published by faculty.",
            },
          ].map((item, idx) => {
            const Icon = item.icon;
            return (
              <ScrollReveal key={item.title} delay={idx * 0.06}>
                <div className="glass-panel h-full rounded-3xl p-6">
                  <Icon className="h-6 w-6 text-emeraldBrand dark:text-emeraldBrand-dark" />
                  <h3 className="mt-4 font-display text-2xl font-semibold text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                    {item.body}
                  </p>
                </div>
              </ScrollReveal>
            );
          })}
        </div>
      </section>

      {/* 9. About AgnesFlora Band */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <ScrollReveal>
          <div className="glass-panel flex flex-col items-start justify-between gap-6 rounded-[32px] p-8 sm:flex-row sm:items-center sm:p-12">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emeraldBrand dark:text-emeraldBrand-dark">
                Institutional Initiative
              </p>
              <h2 className="mt-2 font-display text-3xl font-semibold text-[var(--text-primary)] sm:text-4xl">
                Built for Open Discovery &amp; Careful Stewardship
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                AgnesFlora unites a fast, accessible public botanical website with a private Android
                research app—protecting draft records while sharing verified plant science openly.
              </p>
            </div>
            <Link
              href="/about"
              className="shrink-0 inline-flex items-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-ivory transition-colors hover:bg-emeraldBrand dark:bg-emeraldBrand-dark dark:text-forest-deep"
            >
              Learn More <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </ScrollReveal>
      </section>
    </div>
  );
}
