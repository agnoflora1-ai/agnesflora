"use client";

import React from "react";
import Link from "next/link";
import { Bookmark, Leaf, RefreshCw } from "lucide-react";

export default function OfflinePage() {
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center px-4 py-16 text-center">
      <div className="glass-panel rounded-[32px] p-10 shadow-glass dark:shadow-glassDark">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emeraldBrand/15 text-emeraldBrand dark:text-emeraldBrand-dark">
          <Leaf className="h-8 w-8" strokeWidth={1.5} />
        </span>
        <p className="mt-5 font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
          Weak Campus Signal
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)]">
          You&apos;re Currently Offline
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
          This page hasn&apos;t been cached on your device yet. Any plant profiles
          you visited earlier remain available for offline reading, and your
          saved Field Notebook is always stored locally.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-ivory hover:opacity-90 dark:bg-emeraldBrand-dark dark:text-forest-deep"
          >
            <RefreshCw className="h-4 w-4" /> Try Again
          </button>
          <Link
            href="/notebook"
            className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:border-emeraldBrand/40"
          >
            <Bookmark className="h-4 w-4 text-emeraldBrand dark:text-emeraldBrand-dark" /> Open Notebook
          </Link>
        </div>
        <Link
          href="/"
          className="mt-5 inline-block text-xs font-medium text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
        >
          Return to Homepage
        </Link>
      </div>
    </div>
  );
}
