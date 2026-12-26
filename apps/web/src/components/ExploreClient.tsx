"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Clock,
  Filter,
  Leaf,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { PLANT_CATEGORIES, PLANT_CATEGORY_LABELS } from "@agnesflora/constants";
import type {
  PaginationMeta,
  PlantCategory,
  PlantFilterOptions,
  PlantSortOption,
  PlantSuggestion,
  PublicPlantSummary,
} from "@agnesflora/shared-types";
import {
  APIRequestError,
  fetchFilterOptions,
  fetchPublicPlants,
  fetchSearchSuggestions,
} from "@/lib/api";
import { cachePlantSummaries, readCachedPlantSummaries } from "@/lib/indexeddb";
import { PlantCard } from "@/components/PlantCard";

const HISTORY_KEY = "agnesflora-search-history";

function readHistory(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveHistory(term: string): string[] {
  const clean = term.trim();
  if (!clean || typeof window === "undefined") return readHistory();
  const next = [clean, ...readHistory().filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(
    0,
    6
  );
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues.
  }
  return next;
}

export function ExploreClient({
  fixedCategory,
}: {
  fixedCategory?: PlantCategory;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [query, setQuery] = useState(searchParams.get("search") ?? "");
  const [category, setCategory] = useState<PlantCategory | "">(
    fixedCategory ?? ((searchParams.get("category") ?? "") as PlantCategory | "")
  );
  const [family, setFamily] = useState(searchParams.get("family") ?? "");
  const [nativeFilter, setNativeFilter] = useState(searchParams.get("is_native") ?? "");
  const [floweringFilter, setFloweringFilter] = useState(searchParams.get("is_flowering") ?? "");
  const [habitat, setHabitat] = useState(searchParams.get("habitat") ?? "");
  const [useTag, setUseTag] = useState(searchParams.get("use") ?? "");
  const [locationCode, setLocationCode] = useState(searchParams.get("location_code") ?? "");
  const [sort, setSort] = useState<PlantSortOption>(
    (searchParams.get("sort") as PlantSortOption) || "name_asc"
  );
  const [page, setPage] = useState(Number(searchParams.get("page") ?? 1) || 1);

  const [facets, setFacets] = useState<PlantFilterOptions | null>(null);
  const [suggestions, setSuggestions] = useState<PlantSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [items, setItems] = useState<PublicPlantSummary[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [fromCache, setFromCache] = useState(false);
  const [errorState, setErrorState] = useState<{ code: string; message: string } | null>(null);

  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHistory(readHistory());
    fetchFilterOptions().then(setFacets).catch(() => undefined);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const syncUrl = useCallback(
    (next: {
      search: string;
      category: string;
      family: string;
      is_native: string;
      is_flowering: string;
      habitat: string;
      use: string;
      location_code: string;
      sort: PlantSortOption;
      page: number;
    }) => {
      if (fixedCategory) return;
      const params = new URLSearchParams();
      if (next.search.trim()) params.set("search", next.search.trim());
      if (next.category) params.set("category", next.category);
      if (next.family) params.set("family", next.family);
      if (next.is_native) params.set("is_native", next.is_native);
      if (next.is_flowering) params.set("is_flowering", next.is_flowering);
      if (next.habitat) params.set("habitat", next.habitat);
      if (next.use) params.set("use", next.use);
      if (next.location_code) params.set("location_code", next.location_code);
      if (next.sort !== "name_asc") params.set("sort", next.sort);
      if (next.page > 1) params.set("page", String(next.page));
      const qs = params.toString();
      router.replace(`/explore${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [fixedCategory, router]
  );

  // Instant suggestions debounce
  useEffect(() => {
    if (!query.trim()) {
      setSuggestions([]);
      return;
    }
    let active = true;
    const t = window.setTimeout(() => {
      fetchSearchSuggestions(query.trim(), 6)
        .then((res) => {
          if (active) setSuggestions(res);
        })
        .catch(() => {
          if (active) setSuggestions([]);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [query]);

  // Main catalog load
  useEffect(() => {
    let active = true;
    const state = {
      search: query,
      category,
      family,
      is_native: nativeFilter,
      is_flowering: floweringFilter,
      habitat,
      use: useTag,
      location_code: locationCode,
      sort,
      page,
    };
    const cacheKey = JSON.stringify(state);

    async function load() {
      setLoading(true);
      setErrorState(null);
      setFromCache(false);
      syncUrl(state);
      try {
        const res = await fetchPublicPlants({
          search: query.trim() || undefined,
          category: (category || undefined) as PlantCategory | undefined,
          family: family || undefined,
          is_native:
            nativeFilter === "true" ? true : nativeFilter === "false" ? false : undefined,
          is_flowering:
            floweringFilter === "true" ? true : floweringFilter === "false" ? false : undefined,
          habitat: habitat || undefined,
          use: useTag || undefined,
          location_code: locationCode || undefined,
          sort,
          page,
          page_size: 12,
        });
        if (!active) return;
        setItems(res.data);
        setPagination(res.pagination);
        await cachePlantSummaries(cacheKey, res.data);
        if (query.trim().length >= 2) {
          setHistory(saveHistory(query.trim()));
        }
      } catch (err) {
        if (!active) return;
        const cached = await readCachedPlantSummaries(cacheKey);
        if (cached && cached.length > 0) {
          setItems(cached);
          setPagination(null);
          setFromCache(true);
        } else {
          setItems([]);
          setPagination(null);
          if (err instanceof APIRequestError) {
            setErrorState({ code: err.code, message: err.message });
          } else {
            setErrorState({
              code: "API_UNREACHABLE",
              message:
                "Could not reach the AgnesFlora backend API. Ensure FastAPI is running and configured.",
            });
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    const timer = window.setTimeout(load, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    query,
    category,
    family,
    nativeFilter,
    floweringFilter,
    habitat,
    useTag,
    locationCode,
    sort,
    page,
    syncUrl,
  ]);

  const activeFilterCount = [
    !fixedCategory && category,
    family,
    nativeFilter,
    floweringFilter,
    habitat,
    useTag,
    locationCode,
  ].filter(Boolean).length;

  const clearAllFilters = () => {
    setQuery("");
    if (!fixedCategory) setCategory("");
    setFamily("");
    setNativeFilter("");
    setFloweringFilter("");
    setHabitat("");
    setUseTag("");
    setLocationCode("");
    setSort("name_asc");
    setPage(1);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      {!fixedCategory && (
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
            Public Botanical Catalog
          </p>
          <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
            Explore the Garden
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            Search common, scientific, family, or regional names with typo-tolerant matching and
            combine botanical filters to discover approved campus species.
          </p>
        </div>
      )}

      {/* Search & Controls */}
      <div className="glass-panel mt-8 rounded-3xl p-4 shadow-glass dark:shadow-glassDark">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div ref={searchBoxRef} className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={query}
              onFocus={() => setShowSuggestions(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
                setShowSuggestions(true);
              }}
              placeholder="Search common, scientific, family, or local name..."
              aria-label="Search approved campus plants"
              className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-3 pl-11 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emeraldBrand focus:outline-none focus:ring-2 focus:ring-emeraldBrand/20"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery("");
                  setPage(1);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--surface-elevated)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {showSuggestions && (suggestions.length > 0 || (!query && history.length > 0)) && (
              <div className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-glass dark:shadow-glassDark">
                {suggestions.length > 0 ? (
                  <ul className="divide-y divide-[var(--border)]">
                    {suggestions.map((s) => (
                      <li key={s.slug}>
                        <Link
                          href={`/plants/${s.slug}`}
                          onClick={() => setShowSuggestions(false)}
                          className="flex items-center justify-between px-4 py-2.5 text-sm hover:bg-[var(--surface-elevated)]"
                        >
                          <div>
                            <p className="font-medium text-[var(--text-primary)]">
                              {s.common_name}
                            </p>
                            <p className="text-xs italic text-emeraldBrand dark:text-emeraldBrand-dark">
                              {s.scientific_name}
                              {s.family ? ` · ${s.family}` : ""}
                            </p>
                          </div>
                          <span className="rounded-full border border-[var(--border)] px-2 py-0.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                            {s.match_type === "fuzzy" ? "close match" : PLANT_CATEGORY_LABELS[s.category]}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="p-3">
                    <p className="px-2 pb-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Recent Searches
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {history.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => {
                            setQuery(term);
                            setShowSuggestions(false);
                            setPage(1);
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1 text-xs text-[var(--text-secondary)] hover:border-emeraldBrand/40"
                        >
                          <Clock className="h-3 w-3" /> {term}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sort}
              aria-label="Sort plants"
              onChange={(e) => {
                setSort(e.target.value as PlantSortOption);
                setPage(1);
              }}
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--text-primary)] focus:border-emeraldBrand focus:outline-none"
            >
              <option value="name_asc">Name (A → Z)</option>
              <option value="name_desc">Name (Z → A)</option>
              <option value="scientific_asc">Scientific Name</option>
              <option value="featured">Featured First</option>
              <option value="newest">Recently Added</option>
            </select>

            <button
              type="button"
              onClick={() => setFiltersOpen((prev) => !prev)}
              aria-expanded={filtersOpen}
              className="inline-flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm font-medium text-[var(--text-primary)] hover:border-emeraldBrand/40"
            >
              <SlidersHorizontal className="h-4 w-4 text-emeraldBrand dark:text-emeraldBrand-dark" />
              Filters
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-forest px-2 py-0.5 text-[10px] font-bold text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Advanced Multi-Filter Drawer */}
        {filtersOpen && (
          <div className="mt-4 grid gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-2 lg:grid-cols-3">
            {!fixedCategory && (
              <label className="text-xs text-[var(--text-muted)]">
                Category
                <select
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value as PlantCategory | "");
                    setPage(1);
                  }}
                  className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="">All Categories</option>
                  {PLANT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {PLANT_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="text-xs text-[var(--text-muted)]">
              Botanical Family
              <select
                value={family}
                onChange={(e) => {
                  setFamily(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="">All Families</option>
                {(facets?.families ?? []).map((fam) => (
                  <option key={fam} value={fam}>
                    {fam}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs text-[var(--text-muted)]">
              Origin
              <select
                value={nativeFilter}
                onChange={(e) => {
                  setNativeFilter(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="">Native &amp; Exotic</option>
                <option value="true">Native Only</option>
                <option value="false">Exotic Only</option>
              </select>
            </label>

            <label className="text-xs text-[var(--text-muted)]">
              Flowering Habit
              <select
                value={floweringFilter}
                onChange={(e) => {
                  setFloweringFilter(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="">All Plants</option>
                <option value="true">Flowering</option>
                <option value="false">Non-Flowering</option>
              </select>
            </label>

            <label className="text-xs text-[var(--text-muted)]">
              Habitat
              <select
                value={habitat}
                onChange={(e) => {
                  setHabitat(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="">All Habitats</option>
                {(facets?.habitats ?? []).map((hab) => (
                  <option key={hab} value={hab}>
                    {hab}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs text-[var(--text-muted)]">
              Uses
              <select
                value={useTag}
                onChange={(e) => {
                  setUseTag(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="">All Uses</option>
                {(facets?.uses ?? []).map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs text-[var(--text-muted)]">
              Campus Location
              <select
                value={locationCode}
                onChange={(e) => {
                  setLocationCode(e.target.value);
                  setPage(1);
                }}
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="">All Campus Zones</option>
                {(facets?.locations ?? []).map((loc) => (
                  <option key={loc.zone_code} value={loc.zone_code}>
                    {loc.zone_name}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-end">
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
              >
                <Filter className="h-3.5 w-3.5" /> Reset All Filters
              </button>
            </div>
          </div>
        )}
      </div>

      {fromCache && (
        <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
          Showing cached botanical records from IndexedDB while the live API is unavailable.
        </div>
      )}

      {/* Results */}
      <div className="mt-8">
        {loading ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-80 animate-pulse rounded-3xl border border-[var(--border)] bg-[var(--surface-elevated)]/60"
              />
            ))}
          </div>
        ) : errorState ? (
          <div className="glass-panel rounded-3xl p-10 text-center">
            <AlertCircle className="mx-auto h-9 w-9 text-amber-600 dark:text-amber-400" />
            <h2 className="mt-3 font-display text-2xl font-semibold text-[var(--text-primary)]">
              Catalog Connection Required
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm text-[var(--text-secondary)]">
              {errorState.message}
            </p>
            <p className="mt-3 font-mono text-xs text-[var(--text-muted)]">
              Error code: {errorState.code}
            </p>
          </div>
        ) : items.length === 0 ? (
          <div className="glass-panel rounded-3xl p-12 text-center">
            <Leaf className="mx-auto h-9 w-9 text-emeraldBrand/70" />
            <h2 className="mt-3 font-display text-2xl font-semibold text-[var(--text-primary)]">
              No Approved Plants Found
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
              No faculty-approved specimens match your current search or filters.
            </p>
            {(activeFilterCount > 0 || query) && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-5 rounded-full bg-forest px-5 py-2 text-xs font-semibold text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
              <span>
                Showing {items.length}
                {pagination ? ` of ${pagination.total_items}` : ""} approved plant
                {items.length === 1 ? "" : "s"}
              </span>
              <div className="flex items-center gap-3">
                {pagination && pagination.total_pages > 1 && (
                  <span>
                    Page {pagination.page} of {pagination.total_pages}
                  </span>
                )}
                <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("grid")}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      viewMode === "grid"
                        ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    Grid
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("list")}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      viewMode === "list"
                        ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    List
                  </button>
                </div>
              </div>
            </div>

            {viewMode === "grid" ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((plant) => (
                  <PlantCard key={plant.id} plant={plant} />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {items.map((plant) => (
                  <Link
                    key={plant.id}
                    href={`/plants/${encodeURIComponent(plant.slug)}`}
                    className="glass-panel flex items-center gap-4 rounded-2xl p-4 transition-colors hover:border-emeraldBrand/40"
                  >
                    <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[var(--surface-elevated)]">
                      {plant.primary_image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={plant.primary_image_url}
                          alt={plant.common_name}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-sage">
                          <Leaf className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[10px] text-[var(--text-muted)]">
                        {plant.accession_code}
                      </p>
                      <p className="truncate font-display text-xl font-semibold text-[var(--text-primary)]">
                        {plant.common_name}
                      </p>
                      <p className="truncate text-xs italic text-emeraldBrand dark:text-emeraldBrand-dark">
                        {plant.scientific_name}
                        {plant.family ? ` · ${plant.family}` : ""}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {pagination && pagination.total_pages > 1 && (
              <div className="mt-10 flex items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={!pagination.has_previous}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-2 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="font-mono text-xs text-[var(--text-muted)]">
                  {pagination.page} / {pagination.total_pages}
                </span>
                <button
                  type="button"
                  disabled={!pagination.has_next}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-2 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
