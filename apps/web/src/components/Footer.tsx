import React from "react";
import Link from "next/link";
import { Leaf, MapPin, ShieldCheck } from "lucide-react";
import { PLATFORM_IDENTITY } from "@agnesflora/constants";

export function Footer() {
  return (
    <footer className="mt-24 border-t border-[var(--border)] bg-[var(--surface-elevated)]/65">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:grid-cols-2 lg:grid-cols-4 sm:px-6 lg:px-8">
        <div className="lg:col-span-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep">
              <Leaf className="h-4 w-4" />
            </span>
            <span className="font-display text-2xl font-semibold text-[var(--text-primary)]">
              {PLATFORM_IDENTITY.name}
            </span>
          </div>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-[var(--text-secondary)]">
            {PLATFORM_IDENTITY.tagline} of {PLATFORM_IDENTITY.institution},{" "}
            {PLATFORM_IDENTITY.location}. Documenting, preserving, and sharing verified campus
            plant biodiversity for visitors, learners, and researchers.
          </p>
          <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <MapPin className="h-3.5 w-3.5 text-emeraldBrand dark:text-emeraldBrand-dark" />
            Bendore, Mangaluru, Karnataka 575002
          </p>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
            Explore
          </h3>
          <ul className="mt-4 space-y-2.5 text-sm text-[var(--text-secondary)]">
            <li>
              <Link href="/explore" className="hover:text-emeraldBrand dark:hover:text-emeraldBrand-dark">
                Plant Discovery
              </Link>
            </li>
            <li>
              <Link href="/categories" className="hover:text-emeraldBrand dark:hover:text-emeraldBrand-dark">
                Botanical Categories
              </Link>
            </li>
            <li>
              <Link href="/campus-map" className="hover:text-emeraldBrand dark:hover:text-emeraldBrand-dark">
                Campus Garden Map
              </Link>
            </li>
            <li>
              <Link href="/search" className="hover:text-emeraldBrand dark:hover:text-emeraldBrand-dark">
                Instant Search
              </Link>
            </li>
            <li>
              <Link href="/quiz" className="hover:text-emeraldBrand dark:hover:text-emeraldBrand-dark">
                Botanical Quiz
              </Link>
            </li>
            <li>
              <Link href="/compare" className="hover:text-emeraldBrand dark:hover:text-emeraldBrand-dark">
                Compare Plants
              </Link>
            </li>
            <li>
              <Link href="/notebook" className="hover:text-emeraldBrand dark:hover:text-emeraldBrand-dark">
                Field Notebook
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
            Governance
          </h3>
          <ul className="mt-4 space-y-2.5 text-sm text-[var(--text-secondary)]">
            <li>
              <Link href="/about" className="hover:text-emeraldBrand dark:hover:text-emeraldBrand-dark">
                About AgnesFlora
              </Link>
            </li>
            <li>
              <Link href="/privacy" className="hover:text-emeraldBrand dark:hover:text-emeraldBrand-dark">
                Privacy Policy
              </Link>
            </li>
          </ul>
          <p className="mt-4 inline-flex items-start gap-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emeraldBrand dark:text-emeraldBrand-dark" />
            Public access displays only faculty-approved records. Private management lives solely
            in the AgnesFlora Android app.
          </p>
        </div>
      </div>

      <div className="border-t border-[var(--border)] px-4 py-5 text-center text-xs text-[var(--text-muted)]">
        © {new Date().getFullYear()} {PLATFORM_IDENTITY.institution}. All rights reserved.
      </div>
    </footer>
  );
}
