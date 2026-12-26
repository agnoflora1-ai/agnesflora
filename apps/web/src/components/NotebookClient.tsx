"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, CheckCircle2, Download, Leaf, Trash2 } from "lucide-react";
import {
  type NotebookPlantItem,
  getFavorites,
  getVisited,
  subscribeNotebook,
  toggleFavorite,
  toggleVisited,
} from "@/lib/notebook";

export function NotebookClient() {
  const [favorites, setFavorites] = useState<NotebookPlantItem[]>([]);
  const [visited, setVisited] = useState<NotebookPlantItem[]>([]);
  const [tab, setTab] = useState<"favorites" | "visited">("favorites");
  const [mounted, setMounted] = useState(false);

  const sync = () => {
    setFavorites(getFavorites());
    setVisited(getVisited());
  };

  useEffect(() => {
    setMounted(true);
    sync();
    return subscribeNotebook(sync);
  }, []);

  const handleExport = () => {
    const lines = [
      "AgnesFlora — Personal Campus Field Notebook",
      `Exported: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
      "",
      `=== SAVED FAVORITES (${favorites.length}) ===`,
      ...favorites.map(
        (p) => `- ${p.common_name} (${p.scientific_name}) [${p.code}]${p.location_name ? ` · ${p.location_name}` : ""}`
      ),
      "",
      `=== PLANTS VISITED (${visited.length}) ===`,
      ...visited.map(
        (p) => `- ${p.common_name} (${p.scientific_name}) [${p.code}]${p.location_name ? ` · ${p.location_name}` : ""}`
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "agnesflora_field_notebook.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const activeList = tab === "favorites" ? favorites : visited;

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
            Stored on This Device · No Login Required
          </p>
          <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
            Field Notebook
          </h1>
          <p className="mt-2 max-w-xl text-sm text-[var(--text-secondary)]">
            Bookmark favorite campus plants and check off species as you scan QR plaques around St.
            Agnes College. Everything stays privately in your browser.
          </p>
        </div>
        {(favorites.length > 0 || visited.length > 0) && (
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-4 py-2 text-xs font-semibold hover:border-emeraldBrand/40"
          >
            <Download className="h-3.5 w-3.5 text-emeraldBrand dark:text-emeraldBrand-dark" />
            Export .txt
          </button>
        )}
      </div>

      {/* Summary Stats */}
      <div className="mt-8 grid grid-cols-2 gap-4 sm:max-w-md">
        <div className="glass-panel rounded-2xl p-5 text-center">
          <p className="font-display text-3xl font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
            {mounted ? favorites.length : 0}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Saved Favorites</p>
        </div>
        <div className="glass-panel rounded-2xl p-5 text-center">
          <p className="font-display text-3xl font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
            {mounted ? visited.length : 0}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Plants Visited</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-8 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab("favorites")}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold ${
            tab === "favorites"
              ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
              : "border border-[var(--border)] bg-[var(--surface-glass)] text-[var(--text-secondary)]"
          }`}
        >
          <Bookmark className="h-3.5 w-3.5" />
          Favorites ({favorites.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("visited")}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold ${
            tab === "visited"
              ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
              : "border border-[var(--border)] bg-[var(--surface-glass)] text-[var(--text-secondary)]"
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Visited Checklist ({visited.length})
        </button>
      </div>

      {/* List */}
      <div className="mt-6 space-y-3">
        {!mounted ? (
          <p className="text-sm text-[var(--text-muted)]">Loading your notebook…</p>
        ) : activeList.length === 0 ? (
          <div className="glass-panel rounded-3xl p-10 text-center">
            <Leaf className="mx-auto h-9 w-9 text-sage" />
            <h2 className="mt-3 font-display text-2xl font-semibold">
              {tab === "favorites" ? "No Saved Favorites Yet" : "No Plants Checked Off Yet"}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
              Open any plant profile or scan a campus QR plaque, then tap{" "}
              <strong>{tab === "favorites" ? "Save" : "Mark Visited"}</strong>.
            </p>
            <Link
              href="/explore"
              className="mt-5 inline-flex rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
            >
              Explore Campus Plants
            </Link>
          </div>
        ) : (
          activeList.map((plant) => (
            <div
              key={plant.id}
              className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4"
            >
              <Link
                href={plant.code ? `/p/${encodeURIComponent(plant.code)}` : `/plants/${plant.slug}`}
                className="flex min-w-0 flex-1 items-center gap-3.5"
              >
                {plant.primary_image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={plant.primary_image_url}
                    alt={plant.common_name}
                    className="h-14 w-14 shrink-0 rounded-xl object-cover"
                  />
                ) : (
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-sage-soft/40 text-emeraldBrand">
                    <Leaf className="h-6 w-6" />
                  </span>
                )}
                <div className="min-w-0">
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">
                    {plant.code}
                    {plant.location_name ? ` · ${plant.location_name}` : ""}
                  </p>
                  <p className="truncate font-display text-xl font-semibold text-[var(--text-primary)] hover:underline">
                    {plant.common_name}
                  </p>
                  <p className="truncate text-xs italic text-emeraldBrand dark:text-emeraldBrand-dark">
                    {plant.scientific_name}
                  </p>
                </div>
              </Link>
              <button
                type="button"
                aria-label={`Remove ${plant.common_name}`}
                onClick={() =>
                  tab === "favorites" ? toggleFavorite(plant) : toggleVisited(plant)
                }
                className="rounded-full border border-red-500/30 p-2 text-red-700 hover:bg-red-500/10 dark:text-red-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
