"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, Compass, MapPin, Navigation } from "lucide-react";
import type { CampusZoneOverview, MapPlantMarker } from "@agnesflora/shared-types";

export function CampusMapClient({
  zones,
  mapPlants = [],
  errorMessage,
}: {
  zones: CampusZoneOverview[] | null;
  mapPlants?: MapPlantMarker[];
  errorMessage?: string;
}) {
  const [areaFilter, setAreaFilter] = useState("");
  const safeZones = useMemo(() => {
    const base = zones ?? [];
    const ql = areaFilter.trim().toLowerCase();
    if (!ql) return base;
    return base.filter(
      (z) =>
        z.zone_name.toLowerCase().includes(ql) ||
        z.zone_code.toLowerCase().includes(ql) ||
        (z.building_or_block ?? "").toLowerCase().includes(ql)
    );
  }, [areaFilter, zones]);
  const geoZones = useMemo(
    () => safeZones.filter((z) => z.latitude !== null && z.latitude !== undefined && z.longitude !== null && z.longitude !== undefined),
    [safeZones]
  );

  const [selectedId, setSelectedId] = useState<string | null>(safeZones[0]?.id ?? null);
  const selected = safeZones.find((z) => z.id === selectedId) ?? safeZones[0] ?? null;

  // Compute bounding box STRICTLY from real stored coordinates (never fabricated).
  const plottedPins = useMemo(() => {
    if (geoZones.length === 0) return [];
    const lats = geoZones.map((z) => z.latitude as number);
    const lons = geoZones.map((z) => z.longitude as number);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);
    const latSpan = maxLat - minLat || 0.001;
    const lonSpan = maxLon - minLon || 0.001;

    return geoZones.map((z) => ({
      zone: z,
      leftPct: geoZones.length === 1 ? 50 : 12 + (((z.longitude as number) - minLon) / lonSpan) * 76,
      topPct: geoZones.length === 1 ? 50 : 88 - (((z.latitude as number) - minLat) / latSpan) * 76,
    }));
  }, [geoZones]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
          Spatial Botanical Guide
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          Campus Garden Map
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          Explore public garden zones recorded across St. Agnes College (Autonomous), Mangaluru.
          Plotted pins render strictly from verified GPS coordinates stored in PostgreSQL—no
          locations are fabricated.
        </p>
      </div>

      {!zones ? (
        <div className="glass-panel mt-10 rounded-3xl p-10 text-center">
          <AlertCircle className="mx-auto h-9 w-9 text-amber-600 dark:text-amber-400" />
          <h2 className="mt-3 font-display text-2xl font-semibold text-[var(--text-primary)]">
            Campus Location Service Unavailable
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-[var(--text-secondary)]">
            {errorMessage ?? "Connect the FastAPI backend to Supabase PostgreSQL to display campus zones."}
          </p>
        </div>
      ) : safeZones.length === 0 ? (
        <div className="glass-panel mt-10 rounded-3xl p-12 text-center">
          <Compass className="mx-auto h-10 w-10 text-sage" />
          <h2 className="mt-3 font-display text-2xl font-semibold text-[var(--text-primary)]">
            No Public Garden Zones Recorded Yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
            Once campus zones and verified GPS anchors are added in `public.plant_locations`, they
            will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="mt-10 grid gap-8 lg:grid-cols-12">
          {/* Interactive Coordinate Canvas */}
          <div className="lg:col-span-7">
            <div className="glass-panel relative aspect-[16/11] w-full overflow-hidden rounded-[28px] p-6">
              <div className="botanical-grid-bg absolute inset-0 opacity-70" />
              {plottedPins.length > 0 ? (
                <>
                  <span className="relative z-10 inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)]/85 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    <Navigation className="h-3 w-3 text-emeraldBrand" />
                    {plottedPins.length} geocoded zone{plottedPins.length === 1 ? "" : "s"}
                  </span>

                  {plottedPins.map(({ zone, leftPct, topPct }) => {
                    const active = selected?.id === zone.id;
                    return (
                      <button
                        key={zone.id}
                        type="button"
                        onClick={() => setSelectedId(zone.id)}
                        style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                        aria-label={`Select zone ${zone.zone_name}`}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center transition-transform ${
                          active ? "z-20 scale-110" : "z-10 hover:scale-105"
                        }`}
                      >
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-full shadow-glass ${
                            active
                              ? "bg-forest text-ivory ring-4 ring-emeraldBrand/25 dark:bg-emeraldBrand-dark dark:text-forest-deep"
                              : "border border-emeraldBrand/40 bg-[var(--surface)] text-emeraldBrand"
                          }`}
                        >
                          <MapPin className="h-4 w-4" />
                        </span>
                        <span className="mt-1 whitespace-nowrap rounded-full bg-[var(--surface)]/90 px-2.5 py-0.5 text-[10px] font-semibold text-[var(--text-primary)] shadow-sm">
                          {zone.zone_name}
                        </span>
                      </button>
                    );
                  })}
                </>
              ) : (
                <div className="relative z-10 flex h-full flex-col items-center justify-center text-center">
                  <MapPin className="h-9 w-9 text-sage" />
                  <h2 className="mt-3 font-display text-2xl font-semibold text-[var(--text-primary)]">
                    GPS Survey Pending
                  </h2>
                  <p className="mt-2 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
                    Zones exist in the database, but latitude and longitude coordinates have not yet
                    been recorded. Browse the zone directory on the right.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Zone List & Inspector */}
          <div className="space-y-4 lg:col-span-5">
            {selected && (
              <div className="glass-panel rounded-3xl p-6">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-emeraldBrand dark:text-emeraldBrand-dark">
                  {selected.zone_code}
                </p>
                <h2 className="mt-1 font-display text-3xl font-semibold text-[var(--text-primary)]">
                  {selected.zone_name}
                </h2>
                {selected.building_or_block && (
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Near: {selected.building_or_block}
                  </p>
                )}
                {selected.description && (
                  <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                    {selected.description}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-4 text-xs">
                  <span className="font-mono text-[var(--text-muted)]">
                    {selected.latitude !== null && selected.latitude !== undefined && selected.longitude !== null && selected.longitude !== undefined
                      ? `${selected.latitude.toFixed(5)}, ${selected.longitude.toFixed(5)}`
                      : "Coordinates awaiting survey"}
                  </span>
                  <Link
                    href={`/explore?location_code=${encodeURIComponent(selected.zone_code)}`}
                    className="font-semibold text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                  >
                    {selected.plant_count} plant{selected.plant_count === 1 ? "" : "s"} →
                  </Link>
                </div>
              </div>
            )}

            <div className="glass-panel max-h-80 overflow-y-auto rounded-3xl p-3">
              <input
                type="search"
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
                placeholder="Filter zones by block or name..."
                aria-label="Filter campus zones"
                className="mb-2 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-emeraldBrand"
              />
              <ul className="space-y-1.5">
                {safeZones.map((zone) => {
                  const active = selected?.id === zone.id;
                  return (
                    <li key={zone.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(zone.id)}
                        className={`flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left transition-colors ${
                          active
                            ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                            : "hover:bg-[var(--surface-elevated)]"
                        }`}
                      >
                        <div>
                          <p className="text-sm font-semibold">{zone.zone_name}</p>
                          <p
                            className={`font-mono text-[10px] ${
                              active ? "opacity-80" : "text-[var(--text-muted)]"
                            }`}
                          >
                            {zone.zone_code}
                          </p>
                        </div>
                        <span className="text-xs font-medium">{zone.plant_count}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      )}

      {mapPlants.length > 0 && (
        <section className="mt-12 border-t border-[var(--border)] pt-10">
          <h2 className="font-display text-3xl font-semibold text-[var(--text-primary)]">
            Verified Geocoded Specimens ({mapPlants.length})
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Showing only approved plants with stored latitude and longitude coordinates.
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {mapPlants.map((mp) => (
              <Link
                key={mp.id}
                href={`/p/${encodeURIComponent(mp.code)}`}
                className="glass-panel rounded-2xl p-4 transition-colors hover:border-emeraldBrand/40"
              >
                <p className="font-mono text-[10px] text-[var(--text-muted)]">{mp.code}</p>
                <p className="mt-1 font-display text-xl font-semibold text-[var(--text-primary)]">
                  {mp.common_name}
                </p>
                <p className="text-xs italic text-emeraldBrand dark:text-emeraldBrand-dark">
                  {mp.scientific_name}
                </p>
                <p className="mt-2 font-mono text-[10px] text-[var(--text-secondary)]">
                  {mp.zone_name ? `${mp.zone_name} · ` : ""}
                  {mp.latitude.toFixed(5)}, {mp.longitude.toFixed(5)}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
