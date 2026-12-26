"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Leaf, Plus, Search, Trash2, X } from "lucide-react";
import { CONSERVATION_STATUS_LABELS, PLANT_CATEGORY_LABELS } from "@agnesflora/constants";
import type { PublicPlantDetail, PublicPlantSummary } from "@agnesflora/shared-types";
import { fetchPublicPlantBySlug, fetchPublicPlants } from "@/lib/api";
import {
  clearCompare,
  getCompareList,
  removeFromCompare,
  subscribeNotebook,
  toggleCompare,
} from "@/lib/notebook";

export function CompareClient() {
  const [slugs, setSlugs] = useState<string[]>([]);
  const [details, setDetails] = useState<PublicPlantDetail[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // Picker
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicPlantSummary[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const sync = () => {
      setSlugs(getCompareList().map((p) => p.slug));
    };
    sync();
    return subscribeNotebook(sync);
  }, []);

  useEffect(() => {
    if (slugs.length === 0) {
      setDetails([]);
      return;
    }
    let active = true;
    setLoadingDetails(true);
    Promise.all(slugs.map((s) => fetchPublicPlantBySlug(s).then((r) => r.data).catch(() => null)))
      .then((list) => {
        if (active) setDetails(list.filter((x): x is PublicPlantDetail => x !== null));
      })
      .finally(() => {
        if (active) setLoadingDetails(false);
      });
    return () => {
      active = false;
    };
  }, [slugs]);

  useEffect(() => {
    let active = true;
    const t = window.setTimeout(() => {
      setSearching(true);
      fetchPublicPlants({ search: query.trim() || undefined, page_size: 8 })
        .then((res) => {
          if (active) setResults(res.data);
        })
        .catch(() => {
          if (active) setResults([]);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [query]);

  const rows: Array<{ label: string; render: (p: PublicPlantDetail) => string }> = [
    { label: "Scientific Name", render: (p) => p.scientific_name },
    { label: "Category", render: (p) => PLANT_CATEGORY_LABELS[p.category] ?? p.category },
    { label: "Local Name", render: (p) => p.local_name || "—" },
    { label: "Family", render: (p) => p.taxonomy?.family || p.family || "—" },
    { label: "Genus", render: (p) => p.taxonomy?.genus || "—" },
    { label: "Species", render: (p) => p.taxonomy?.species || "—" },
    {
      label: "Origin",
      render: (p) => (p.is_native === true ? "Native" : p.is_native === false ? "Exotic" : "—"),
    },
    {
      label: "Conservation",
      render: (p) => CONSERVATION_STATUS_LABELS[p.conservation_status] ?? "Not Assessed",
    },
    { label: "Habitat", render: (p) => p.habitat || "—" },
    { label: "Blooming Season", render: (p) => p.blooming_season || "—" },
    {
      label: "Campus Location",
      render: (p) =>
        p.location
          ? `${p.location.zone_name}${p.location.building_or_block ? ` (${p.location.building_or_block})` : ""}`
          : "—",
    },
    { label: "Documented Uses", render: (p) => p.medicinal_uses || "—" },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
            Side-by-Side Botanical Analysis
          </p>
          <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
            Compare Plants
          </h1>
          <p className="mt-2 max-w-xl text-sm text-[var(--text-secondary)]">
            Select up to 3 approved campus plants to compare taxonomy, conservation status, habitat,
            blooming season, and documented uses side by side.
          </p>
        </div>
        {details.length > 0 && (
          <button
            type="button"
            onClick={clearCompare}
            className="inline-flex items-center gap-1.5 rounded-full border border-red-500/30 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-500/10 dark:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear All
          </button>
        )}
      </div>

      {/* Add Plant Search */}
      {slugs.length < 3 && (
        <div className="glass-panel mt-8 rounded-3xl p-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[var(--text-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search plants to compare (${slugs.length}/3 selected)...`}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-emeraldBrand"
            />
          </div>
          {searching ? (
            <p className="mt-3 text-xs text-[var(--text-muted)]">Searching…</p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {results
                .filter((r) => !slugs.includes(r.slug))
                .slice(0, 6)
                .map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() =>
                      toggleCompare({
                        id: r.id,
                        slug: r.slug,
                        code: r.accession_code,
                        common_name: r.common_name,
                        scientific_name: r.scientific_name,
                        category: r.category,
                        primary_image_url: r.primary_image_url,
                        location_name: r.location_name,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-medium hover:border-emeraldBrand/50 hover:bg-emeraldBrand/5"
                  >
                    <Plus className="h-3.5 w-3.5 text-emeraldBrand" />
                    {r.common_name}{" "}
                    <span className="italic text-[var(--text-muted)]">({r.scientific_name})</span>
                  </button>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Comparison Table */}
      <div className="mt-8">
        {loadingDetails && details.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">Loading plant comparison…</p>
        ) : details.length === 0 ? (
          <div className="glass-panel rounded-3xl p-12 text-center">
            <Leaf className="mx-auto h-10 w-10 text-sage" />
            <h2 className="mt-3 font-display text-2xl font-semibold">Pick 2 or 3 Plants Above</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
              You can also tap <strong>Compare</strong> on any plant profile while browsing.
            </p>
          </div>
        ) : (
          <div className="glass-panel overflow-x-auto rounded-3xl">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <th className="w-44 p-4 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Attribute
                  </th>
                  {details.map((p) => (
                    <th key={p.id} className="min-w-[180px] p-4 align-top">
                      <div className="flex items-start justify-between gap-2">
                        <Link href={`/plants/${p.slug}`} className="group flex items-center gap-2.5">
                          {p.primary_image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={p.primary_image_url}
                              alt={p.common_name}
                              className="h-12 w-12 shrink-0 rounded-xl object-cover"
                            />
                          ) : (
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sage-soft/40 text-emeraldBrand">
                              <Leaf className="h-5 w-5" />
                            </span>
                          )}
                          <span className="font-display text-xl font-semibold leading-tight group-hover:underline">
                            {p.common_name}
                          </span>
                        </Link>
                        <button
                          type="button"
                          aria-label={`Remove ${p.common_name}`}
                          onClick={() => removeFromCompare(p.id)}
                          className="rounded-full border border-[var(--border)] p-1 text-[var(--text-muted)] hover:text-red-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((row) => (
                  <tr key={row.label}>
                    <td className="p-4 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      {row.label}
                    </td>
                    {details.map((p) => (
                      <td
                        key={`${row.label}-${p.id}`}
                        className={`p-4 text-sm text-[var(--text-primary)] ${
                          row.label === "Scientific Name" || row.label === "Genus" || row.label === "Species"
                            ? "italic"
                            : ""
                        }`}
                      >
                        {row.render(p)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
