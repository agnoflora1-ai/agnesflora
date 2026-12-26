import React from "react";
import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { PLATFORM_IDENTITY } from "@agnesflora/constants";

export const metadata: Metadata = {
  title: "Privacy Policy",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-3.5 py-1 text-xs font-medium text-emeraldBrand dark:text-emeraldBrand-dark">
        <ShieldCheck className="h-3.5 w-3.5" /> Public Website Privacy
      </div>
      <h1 className="mt-4 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
        Privacy Policy
      </h1>
      <p className="mt-3 text-sm text-[var(--text-muted)]">
        Effective for the {PLATFORM_IDENTITY.name} public website ({PLATFORM_IDENTITY.institution}).
      </p>

      <div className="mt-8 space-y-6 text-sm leading-relaxed text-[var(--text-secondary)]">
        <section className="glass-panel rounded-2xl p-6">
          <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            No Public Accounts or Tracking Profiles
          </h2>
          <p className="mt-2">
            This public website does not require sign-in, does not offer public registration, and
            does not store personal user profiles or advertising cookies.
          </p>
        </section>

        <section className="glass-panel rounded-2xl p-6">
          <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            QR Scan Telemetry
          </h2>
          <p className="mt-2">
            When a visitor scans a campus plant plaque leading to <code className="font-mono text-xs">/p/[plantCode]</code>, the backend may record an anonymous scan event (timestamp, source channel, truncated browser family, and a salted one-way SHA-256 hash—never raw IP addresses).
          </p>
        </section>

        <section className="glass-panel rounded-2xl p-6">
          <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
            Local Browser Storage
          </h2>
          <p className="mt-2">
            The website stores only your theme preference (`light`/`dark`), recent search terms
            (`localStorage`), and cached public plant records (`IndexedDB`) strictly inside your
            own browser for offline resilience and convenience.
          </p>
        </section>
      </div>
    </div>
  );
}
