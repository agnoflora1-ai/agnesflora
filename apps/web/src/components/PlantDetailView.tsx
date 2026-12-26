"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Leaf,
  MapPin,
  Maximize2,
  Printer,
  QrCode,
  Share2,
  X,
} from "lucide-react";
import {
  CONSERVATION_STATUS_LABELS,
  MEDICINAL_DISCLAIMER,
  PLANT_CATEGORY_LABELS,
  PLANT_CATEGORY_SLUGS,
} from "@agnesflora/constants";
import type { PublicPlantDetail } from "@agnesflora/shared-types";
import { PlantCard } from "@/components/PlantCard";

function slugifyTaxonomy(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function PlantDetailView({
  plant,
  qrBadgeCode,
}: {
  plant: PublicPlantDetail;
  qrBadgeCode?: string;
}) {
  const images = plant.images ?? [];
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const activeImage = images[selectedIdx] ?? null;
  const activeUrl = activeImage?.public_url ?? plant.primary_image_url ?? null;

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false);
      if (e.key === "ArrowRight" && images.length > 1) {
        setSelectedIdx((i) => (i + 1) % images.length);
      }
      if (e.key === "ArrowLeft" && images.length > 1) {
        setSelectedIdx((i) => (i - 1 + images.length) % images.length);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [images.length, lightboxOpen]);

  const effectiveQr = qrBadgeCode ?? plant.qr_code ?? null;
  const permanentPath = effectiveQr ? `/p/${effectiveQr}` : `/plants/${plant.slug}`;

  const handleCopyPermanent = async () => {
    const fullUrl =
      typeof window !== "undefined" ? `${window.location.origin}${permanentPath}` : permanentPath;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard permission errors.
    }
  };

  const handleShare = async () => {
    const shareUrl =
      typeof window !== "undefined" ? `${window.location.origin}${permanentPath}` : "";
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `${plant.common_name} (${plant.scientific_name}) — AgnesFlora`,
          text: plant.summary ?? `Explore ${plant.common_name} at St. Agnes College.`,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to clipboard copy.
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors.
    }
  };

  const hasCoords =
    plant.latitude !== null &&
    plant.latitude !== undefined &&
    plant.longitude !== null &&
    plant.longitude !== undefined;

  const mapLat = hasCoords
    ? plant.latitude!
    : (plant.location?.latitude ?? null);
  const mapLng = hasCoords
    ? plant.longitude!
    : (plant.location?.longitude ?? null);
  const googleMapsUrl =
    mapLat !== null && mapLng !== null
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${mapLat},${mapLng}`)}`
      : null;

  const taxonomyBreadcrumbs = plant.taxonomy
    ? [
        { label: "Kingdom", value: plant.taxonomy.kingdom },
        { label: "Division", value: plant.taxonomy.phylum },
        { label: "Class", value: plant.taxonomy.class_name },
        { label: "Order", value: plant.taxonomy.order_name },
        {
          label: "Family",
          value: plant.taxonomy.family,
          href: `/families/${slugifyTaxonomy(plant.taxonomy.family)}`,
        },
        { label: "Genus", value: plant.taxonomy.genus },
        { label: "Species", value: plant.taxonomy.species },
      ].filter((item) => Boolean(item.value))
    : [];

  return (
    <article className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="print:hidden flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/explore"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Explore
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {effectiveQr && (
            <button
              type="button"
              onClick={handleCopyPermanent}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-3.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)] hover:border-emeraldBrand/40"
              title="Copy permanent QR link"
            >
              {copiedLink ? (
                <Check className="h-3.5 w-3.5 text-emeraldBrand" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-emeraldBrand dark:text-emeraldBrand-dark" />
              )}
              {copiedLink ? "Link Copied" : `/p/${effectiveQr}`}
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-emeraldBrand/40"
          >
            <Printer className="h-3.5 w-3.5 text-emeraldBrand dark:text-emeraldBrand-dark" /> Print
          </button>
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-emeraldBrand/40"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emeraldBrand" /> Copied
              </>
            ) : (
              <>
                <Share2 className="h-3.5 w-3.5 text-emeraldBrand dark:text-emeraldBrand-dark" /> Share
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Layout */}
      <div className="mt-6 grid gap-10 lg:grid-cols-12">
        {/* Image Gallery */}
        <div className="lg:col-span-5">
          <div className="glass-panel group relative overflow-hidden rounded-[28px] shadow-glass dark:shadow-glassDark">
            {activeUrl ? (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label="Open full-screen image viewer"
                className="block w-full focus:outline-none"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={activeUrl}
                  alt={activeImage?.alt_text || plant.common_name}
                  loading="eager"
                  className="aspect-[4/5] w-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                />
                <span className="print:hidden absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-forest/75 px-3 py-1.5 text-[11px] font-medium text-ivory backdrop-blur-md">
                  <Maximize2 className="h-3 w-3" /> Inspect
                </span>
              </button>
            ) : (
              <div className="flex aspect-[4/5] flex-col items-center justify-center bg-[var(--surface-elevated)] text-sage">
                <Leaf className="h-16 w-16" strokeWidth={1.15} />
                <span className="mt-3 font-mono text-[11px] uppercase tracking-[0.16em]">
                  No Photograph Uploaded
                </span>
              </div>
            )}

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous image"
                  onClick={() => setSelectedIdx((i) => (i - 1 + images.length) % images.length)}
                  className="print:hidden absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-forest/75 p-2 text-ivory backdrop-blur-md hover:bg-forest"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next image"
                  onClick={() => setSelectedIdx((i) => (i + 1) % images.length)}
                  className="print:hidden absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-forest/75 p-2 text-ivory backdrop-blur-md hover:bg-forest"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}
          </div>

          {activeImage?.caption && (
            <p className="mt-2.5 px-2 text-center text-xs italic text-[var(--text-muted)]">
              {activeImage.caption}
            </p>
          )}

          {images.length > 1 && (
            <div className="print:hidden mt-3 flex gap-2 overflow-x-auto pb-1">
              {images.map((img, i) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setSelectedIdx(i)}
                  className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 transition-colors ${
                    i === selectedIdx ? "border-emeraldBrand" : "border-transparent opacity-70"
                  }`}
                >
                  {img.public_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={img.public_url}
                      alt={img.alt_text || `${plant.common_name} view ${i + 1}`}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Identity & Botanical Details */}
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/categories/${PLANT_CATEGORY_SLUGS[plant.category]}`}
              className="rounded-full bg-forest px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
            >
              {PLANT_CATEGORY_LABELS[plant.category]}
            </Link>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1 font-mono text-[11px] text-[var(--text-muted)]">
              <QrCode className="h-3 w-3 text-emeraldBrand" />
              {effectiveQr ?? plant.accession_code}
            </span>
            {plant.is_native === true && (
              <Link
                href="/glossary/native"
                className="rounded-full bg-emeraldBrand/15 px-3 py-1 text-[11px] font-semibold text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
              >
                Native Species
              </Link>
            )}
            {plant.is_native === false && (
              <Link
                href="/glossary/exotic"
                className="rounded-full border border-[var(--border)] px-3 py-1 text-[11px] text-[var(--text-secondary)] hover:underline"
              >
                Exotic Species
              </Link>
            )}
            {plant.is_flowering === true && (
              <span className="rounded-full bg-sage-soft/40 px-3 py-1 text-[11px] text-[var(--text-primary)]">
                Flowering
              </span>
            )}
          </div>

          <h1 className="mt-4 font-display text-4xl font-semibold leading-tight text-[var(--text-primary)] sm:text-6xl">
            {plant.common_name}
          </h1>
          <p className="mt-1 font-display text-2xl italic text-emeraldBrand dark:text-emeraldBrand-dark">
            {plant.scientific_name}
            {plant.taxonomy?.author_citation ? (
              <span className="not-italic text-base text-[var(--text-muted)]">
                {" "}
                {plant.taxonomy.author_citation}
              </span>
            ) : null}
          </p>
          {plant.local_name && (
            <p className="mt-2 text-sm text-[var(--text-secondary)]">
              Regional / local name: <span className="font-medium">{plant.local_name}</span>
            </p>
          )}

          {plant.description && (
            <p className="mt-6 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
              {plant.description}
            </p>
          )}

          {/* Uses tags */}
          {plant.uses_tags && plant.uses_tags.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2">
              {plant.uses_tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-emeraldBrand/25 bg-emeraldBrand/5 px-3 py-1 text-xs font-medium capitalize text-[var(--text-secondary)]"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Clickable Taxonomy Hierarchy Breadcrumb */}
          {taxonomyBreadcrumbs.length > 0 && (
            <nav
              aria-label="Taxonomic classification"
              className="glass-panel mt-6 rounded-2xl p-4"
            >
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Taxonomic Hierarchy
              </p>
              <ol className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                {taxonomyBreadcrumbs.map((step, i) => (
                  <li key={step.label} className="inline-flex items-center gap-2">
                    {i > 0 && <span className="text-[var(--text-muted)]">→</span>}
                    <span className="text-[var(--text-muted)]">{step.label}:</span>
                    {step.href ? (
                      <Link
                        href={step.href}
                        className="font-semibold text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                      >
                        {step.value}
                      </Link>
                    ) : (
                      <span
                        className={`font-medium text-[var(--text-primary)] ${
                          step.label === "Genus" || step.label === "Species" ? "italic" : ""
                        }`}
                      >
                        {step.value}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </nav>
          )}

          {/* Structured Metadata */}
          <dl className="glass-panel mt-5 grid gap-4 rounded-3xl p-6 sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Conservation Status
              </dt>
              <dd className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                {CONSERVATION_STATUS_LABELS[plant.conservation_status]}
              </dd>
            </div>
            {plant.is_native !== null && plant.is_native !== undefined && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Origin
                </dt>
                <dd className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                  {plant.is_native ? "Native" : "Exotic"}
                </dd>
              </div>
            )}
            {plant.location && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Campus Location
                </dt>
                <dd className="mt-1 flex flex-col gap-0.5 text-sm font-semibold text-[var(--text-primary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-emeraldBrand dark:text-emeraldBrand-dark" />
                    {googleMapsUrl ? (
                      <a
                        href={googleMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                        title="Open exact coordinates in Google Maps"
                      >
                        {plant.location.zone_name} ↗
                      </a>
                    ) : (
                      <Link
                        href={`/explore?location_code=${encodeURIComponent(plant.location.zone_code)}`}
                        className="hover:underline"
                      >
                        {plant.location.zone_name}
                      </Link>
                    )}
                  </span>
                  {plant.location.building_or_block &&
                    plant.location.building_or_block !== plant.location.zone_name && (
                      <span className="pl-5 text-xs font-normal text-[var(--text-secondary)]">
                        Block: {plant.location.building_or_block}
                      </span>
                    )}
                  {googleMapsUrl && (
                    <a
                      href={googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="pl-5 text-[11px] font-medium text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                    >
                      Open in Google Maps →
                    </a>
                  )}
                </dd>
              </div>
            )}
            {plant.habitat && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Habitat
                </dt>
                <dd className="mt-1 text-sm text-[var(--text-primary)]">{plant.habitat}</dd>
              </div>
            )}
            {plant.native_region && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Native Region
                </dt>
                <dd className="mt-1 text-sm text-[var(--text-primary)]">{plant.native_region}</dd>
              </div>
            )}
            {plant.blooming_season && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Blooming Season
                </dt>
                <dd className="mt-1 text-sm text-[var(--text-primary)]">{plant.blooming_season}</dd>
              </div>
            )}
            {googleMapsUrl && mapLat !== null && mapLng !== null && (
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Verified Coordinates
                </dt>
                <dd className="mt-1 font-mono text-xs text-[var(--text-primary)]">
                  <a
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                  >
                    {mapLat.toFixed(5)}, {mapLng.toFixed(5)} ↗
                  </a>
                </dd>
              </div>
            )}
          </dl>

          {/* Rich Editorial Sections (only rendered when populated) */}
          <div className="mt-7 space-y-4">
            {plant.morphological_notes && (
              <section className="glass-panel rounded-2xl p-5">
                <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
                  Botanical Characteristics
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {plant.morphological_notes}
                </p>
              </section>
            )}
            {plant.distribution && (
              <section className="glass-panel rounded-2xl p-5">
                <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
                  Distribution
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {plant.distribution}
                </p>
              </section>
            )}
            {plant.ecological_notes && (
              <section className="glass-panel rounded-2xl p-5">
                <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
                  Ecological Importance
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {plant.ecological_notes}
                </p>
              </section>
            )}
            {plant.medicinal_uses && (
              <section className="glass-panel rounded-2xl p-5">
                <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
                  Documented Uses
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {plant.medicinal_uses}
                </p>
                <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                  {MEDICINAL_DISCLAIMER}
                </p>
              </section>
            )}
          </div>
        </div>
      </div>

      {/* Related Plants */}
      {plant.related_plants && plant.related_plants.length > 0 && (
        <section className="print:hidden mt-16 border-t border-[var(--border)] pt-12">
          <h2 className="font-display text-3xl font-semibold text-[var(--text-primary)]">
            Related Campus Flora
          </h2>
          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {plant.related_plants.map((rel) => (
              <PlantCard key={rel.id} plant={rel} />
            ))}
          </div>
        </section>
      )}

      {/* Full-Screen Accessible Lightbox */}
      {lightboxOpen && activeUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${plant.common_name} photograph lightbox`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            aria-label="Close lightbox"
            onClick={() => setLightboxOpen(false)}
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2.5 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>

          {images.length > 1 && (
            <button
              type="button"
              aria-label="Previous photograph"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedIdx((i) => (i - 1 + images.length) % images.length);
              }}
              className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-3 text-white hover:bg-white/25"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}

          <div
            className="max-h-[90vh] max-w-4xl text-center"
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeUrl}
              alt={activeImage?.alt_text || plant.common_name}
              className="mx-auto max-h-[80vh] rounded-2xl object-contain"
            />
            <p className="mt-3 text-sm text-white/85">
              {activeImage?.caption || activeImage?.alt_text || plant.common_name}
              {images.length > 1 ? ` (${selectedIdx + 1} / ${images.length})` : ""}
            </p>
          </div>

          {images.length > 1 && (
            <button
              type="button"
              aria-label="Next photograph"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedIdx((i) => (i + 1) % images.length);
              }}
              className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-3 text-white hover:bg-white/25"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          )}
        </div>
      )}
    </article>
  );
}
