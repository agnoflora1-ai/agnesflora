"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, Search } from "lucide-react";
import type { GlossaryEntry } from "@agnesflora/shared-types";

export function GlossaryClient({ entries }: { entries: GlossaryEntry[] }) {
  const [query, setQuery] = useState("");
  const [letter, setLetter] = useState<string>("ALL");

  const letters = useMemo(() => {
    const set = new Set(entries.map((e) => e.term.charAt(0).toUpperCase()));
    return ["ALL", ...Array.from(set).sort()];
  }, [entries]);

  const filtered = useMemo(() => {
    const ql = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (letter !== "ALL" && e.term.charAt(0).toUpperCase() !== letter) return false;
      if (!ql) return true;
      return (
        e.term.toLowerCase().includes(ql) ||
        e.definition.toLowerCase().includes(ql) ||
        e.category.toLowerCase().includes(ql)
      );
    });
  }, [entries, letter, query]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
          Botanical Learning
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          Botanical Glossary
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          Beginner-friendly reference definitions for plant morphology, leaf arrangements, taxonomy,
          and campus ecology terms used across AgnesFlora.
        </p>
      </div>

      <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search botanical terms (e.g., pinnate, native, evergreen)..."
            aria-label="Search botanical glossary"
            className="glass-panel w-full rounded-full py-3 pl-11 pr-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-emeraldBrand"
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Alphabetical filter">
        {letters.map((l) => {
          const active = letter === l;
          return (
            <button
              key={l}
              type="button"
              onClick={() => setLetter(l)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                active
                  ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                  : "border border-[var(--border)] bg-[var(--surface-glass)] text-[var(--text-secondary)] hover:border-emeraldBrand/40"
              }`}
            >
              {l}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="glass-panel mt-10 rounded-3xl p-12 text-center">
          <BookOpen className="mx-auto h-10 w-10 text-sage" />
          <h2 className="mt-3 font-display text-2xl font-semibold text-[var(--text-primary)]">
            No Matching Glossary Terms
          </h2>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Try clearing your search filter or browsing another letter.
          </p>
        </div>
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((entry) => (
            <Link
              key={entry.slug}
              href={`/glossary/${encodeURIComponent(entry.slug)}`}
              className="glass-panel group rounded-3xl p-6 transition-all hover:-translate-y-0.5 hover:border-emeraldBrand/40"
            >
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-emeraldBrand dark:text-emeraldBrand-dark">
                {entry.category}
              </span>
              <h2 className="mt-1 font-display text-2xl font-semibold text-[var(--text-primary)] group-hover:text-emeraldBrand dark:group-hover:text-emeraldBrand-dark">
                {entry.term}
              </h2>
              <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                {entry.definition}
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
