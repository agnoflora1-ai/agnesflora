import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Database, Globe, Lock, Smartphone } from "lucide-react";
import { PLATFORM_IDENTITY } from "@agnesflora/constants";

export const metadata: Metadata = {
  title: "About",
  description: `Learn about ${PLATFORM_IDENTITY.name}, the digital botanical garden platform for ${PLATFORM_IDENTITY.institution}.`,
  alternates: { canonical: "/about" },
};

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
        Institutional Initiative
      </p>
      <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
        About {PLATFORM_IDENTITY.name}
      </h1>
      <p className="mt-4 text-base leading-relaxed text-[var(--text-secondary)]">
        {PLATFORM_IDENTITY.name} is the digital botanical garden and living herbarium of{" "}
        {PLATFORM_IDENTITY.institution}, {PLATFORM_IDENTITY.location}. It brings together two
        distinct applications connected to one authoritative backend so campus flora can be
        carefully curated internally and shared openly with the public.
      </p>

      <div className="mt-10 grid gap-6 sm:grid-cols-2">
        <div className="glass-panel rounded-3xl p-6">
          <Globe className="h-6 w-6 text-emeraldBrand dark:text-emeraldBrand-dark" />
          <h2 className="mt-4 font-display text-2xl font-semibold text-[var(--text-primary)]">
            Public Website (This Site)
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
            Accessible to everyone without authentication. Features typo-tolerant plant search,
            category browsing, verified botanical profiles, campus garden zones, and permanent QR
            landing pages.
          </p>
        </div>

        <div className="glass-panel rounded-3xl p-6">
          <Smartphone className="h-6 w-6 text-emeraldBrand dark:text-emeraldBrand-dark" />
          <h2 className="mt-4 font-display text-2xl font-semibold text-[var(--text-primary)]">
            Private Android App
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
            Distributed as a single private APK (<code className="font-mono text-xs">{PLATFORM_IDENTITY.androidApplicationId}</code>) for authorized students, faculty reviewers, and super administrators with role-based access control.
          </p>
        </div>

        <div className="glass-panel rounded-3xl p-6">
          <Database className="h-6 w-6 text-emeraldBrand dark:text-emeraldBrand-dark" />
          <h2 className="mt-4 font-display text-2xl font-semibold text-[var(--text-primary)]">
            Reliable Data &amp; Caching
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
            Supabase PostgreSQL stores authoritative botanical records, Supabase Storage hosts
            photographs, and Upstash Redis accelerates public discovery while falling back cleanly
            to PostgreSQL whenever unavailable.
          </p>
        </div>

        <div className="glass-panel rounded-3xl p-6">
          <Lock className="h-6 w-6 text-emeraldBrand dark:text-emeraldBrand-dark" />
          <h2 className="mt-4 font-display text-2xl font-semibold text-[var(--text-primary)]">
            Strict Publication Gate
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
            Public queries enforce <code className="font-mono text-xs">APPROVED</code> and{" "}
            <code className="font-mono text-xs">is_published = true</code> at both FastAPI and
            PostgreSQL RLS layers. Unpublished submissions are never exposed.
          </p>
        </div>
      </div>

      <div className="mt-10 flex flex-wrap gap-3">
        <Link
          href="/explore"
          className="inline-flex items-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-ivory hover:bg-emeraldBrand dark:bg-emeraldBrand-dark dark:text-forest-deep"
        >
          Explore the Garden <ArrowRight className="h-4 w-4" />
        </Link>
        <Link
          href="/campus-map"
          className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] px-6 py-3 text-sm font-semibold text-[var(--text-primary)]"
        >
          Campus Garden Map
        </Link>
      </div>
    </div>
  );
}
