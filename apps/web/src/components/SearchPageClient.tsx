"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock, Search } from "lucide-react";
import { PLANT_CATEGORIES, PLANT_CATEGORY_LABELS, PLANT_CATEGORY_SLUGS } from "@agnesflora/constants";
import type { PlantSuggestion } from "@agnesflora/shared-types";
import { fetchSearchSuggestions } from "@/lib/api";

const HISTORY_KEY = "agnesflora-search-history";

export function SearchPageClient() {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlantSuggestion[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      if (raw) setHistory(JSON.parse(raw));
    } catch {
      setHistory([]);
    }
  }, []);

  useEffect(() => {
    if (!query.trim()) {
      setSuggestions([]);
      return;
    }
    let active = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      fetchSearchSuggestions(query.trim(), 12)
        .then((res) => {
          if (active) setSuggestions(res);
        })
        .catch(() => {
          if (active) setSuggestions([]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [query]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
          Instant Discovery
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          Search Campus Flora
        </h1>
        <p className="mt-3 text-sm text-[var(--text-secondary)]">
          Find approved plants by common name, scientific binomial, botanical family, or local
          name. Typo-tolerant matching is enabled automatically.
        </p>
      </div>

      <form
        action="/explore"
        method="GET"
        className="glass-panel mt-8 flex items-center gap-2 rounded-full p-2 shadow-glass dark:shadow-glassDark"
      >
        <Search className="ml-4 h-5 w-5 text-[var(--text-muted)]" />
        <input
          type="search"
          name="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Try 'Neem', 'Azadirachta', 'Meliaceae', or 'hibscus'..."
          className="w-full bg-transparent py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none sm:text-base"
        />
        <button
          type="submit"
          className="shrink-0 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory hover:bg-emeraldBrand dark:bg-emeraldBrand-dark dark:text-forest-deep"
        >
          Search
        </button>
      </form>

      {query.trim() && (
        <div className="glass-panel mt-6 overflow-hidden rounded-3xl">
          {loading ? (
            <p className="p-6 text-center text-sm text-[var(--text-muted)]">Searching archive...</p>
          ) : suggestions.length === 0 ? (
            <p className="p-6 text-center text-sm text-[var(--text-secondary)]">
              No close matches found yet. Ensure approved flora records are published in the backend.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {suggestions.map((item) => (
                <li key={item.slug}>
                  <Link
                    href={`/plants/${item.slug}`}
                    className="flex items-center justify-between px-6 py-4 hover:bg-[var(--surface-elevated)]/60"
                  >
                    <div>
                      <p className="font-display text-2xl font-semibold text-[var(--text-primary)]">
                        {item.common_name}
                      </p>
                      <p className="text-sm italic text-emeraldBrand dark:text-emeraldBrand-dark">
                        {item.scientific_name}
                        {item.family ? ` · ${item.family}` : ""}
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-[var(--text-muted)]" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!query.trim() && history.length > 0 && (
        <div className="mt-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
            Recent Searches
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {history.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQuery(term)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-4 py-1.5 text-xs text-[var(--text-secondary)] hover:border-emeraldBrand/40"
              >
                <Clock className="h-3.5 w-3.5" /> {term}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Link
          href="/identify"
          className="glass-panel rounded-3xl p-5 transition-colors hover:border-emeraldBrand/40"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emeraldBrand dark:text-emeraldBrand-dark">
            Photo Identification
          </p>
          <p className="mt-1 font-display text-2xl font-semibold text-[var(--text-primary)]">
            Identify a Plant →
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Upload a leaf, flower, or bark photo for quality checks and species matching.
          </p>
        </Link>
        <Link
          href="/botanical-assistant"
          className="glass-panel rounded-3xl p-5 transition-colors hover:border-emeraldBrand/40"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emeraldBrand dark:text-emeraldBrand-dark">
            Grounded Q&amp;A
          </p>
          <p className="mt-1 font-display text-2xl font-semibold text-[var(--text-primary)]">
            Botanical Assistant →
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Ask questions answered strictly from approved records and our glossary.
          </p>
        </Link>
      </div>

      <div className="mt-10">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
          Quick Category Jumps
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {PLANT_CATEGORIES.map((cat) => (
            <Link
              key={cat}
              href={`/categories/${PLANT_CATEGORY_SLUGS[cat]}`}
              className="rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-4 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-emeraldBrand/45 hover:text-[var(--text-primary)]"
            >
              {PLANT_CATEGORY_LABELS[cat]}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
