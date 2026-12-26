"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, Compass, ExternalLink, MapPin, Navigation } from "lucide-react";
import type { CampusZoneOverview, MapPlantMarker } from "@agnesflora/shared-types";

function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

function buildOsmEmbedUrl(lat: number, lng: number, span = 0.0028): string {
  const minLng = (lng - span).toFixed(6);
  const minLat = (lat - span * 0.72).toFixed(6);
  const maxLng = (lng + span).toFixed(6);
  const maxLat = (lat + span * 0.72).toFixed(6);
  return `https://www.openstreetmap.org/export/embed.html?bbox=${minLng}%2C${minLat}%2C${maxLng}%2C${maxLat}&layer=mapnik&marker=${lat.toFixed(6)}%2C${lng.toFixed(6)}`;
}

export function CampusMapClient({
  zones,
  mapPlants = [],
  errorMessage,
  initialZoneCode = null,
  initialLat = null,
  initialLng = null,
}: {
  zones: CampusZoneOverview[] | null;
  mapPlants?: MapPlantMarker[];
  errorMessage?: string;
  initialZoneCode?: string | null;
  initialLat?: number | null;
  initialLng?: number | null;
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

  const initialMatchedZone = initialZoneCode
    ? safeZones.find((z) => z.zone_code.toLowerCase() === initialZoneCode.toLowerCase())
    : undefined;
  const [selectedId, setSelectedId] = useState<string | null>(
    initialMatchedZone?.id ?? safeZones[0]?.id ?? null
  );
  const selected = safeZones.find((z) => z.id === selectedId) ?? safeZones[0] ?? null;

  // Pick the active real GPS anchor strictly from stored PostgreSQL coordinates (never fabricated).
  const activeCoord = useMemo(() => {
    if (
      selected &&
      selected.latitude !== null &&
      selected.latitude !== undefined &&
      selected.longitude !== null &&
      selected.longitude !== undefined
    ) {
      return {
        lat: selected.latitude,
        lng: selected.longitude,
        label: selected.zone_name,
      };
    }
    if (initialLat !== null && initialLng !== null) {
      return {
        lat: initialLat,
        lng: initialLng,
        label: selected?.zone_name ?? initialZoneCode ?? "Campus Specimen",
      };
    }
    const firstZone = geoZones[0];
    if (firstZone) {
      return {
        lat: firstZone.latitude as number,
        lng: firstZone.longitude as number,
        label: firstZone.zone_name,
      };
    }
    const firstPlant = mapPlants[0];
    if (firstPlant) {
      return {
        lat: firstPlant.latitude,
        lng: firstPlant.longitude,
        label: firstPlant.common_name,
      };
    }
    return null;
  }, [geoZones, initialLat, initialLng, initialZoneCode, mapPlants, selected]);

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
            Once campus zones and verified GPS anchors are added in{" "}
            <code className="font-mono text-xs">public.plant_locations</code>, they will appear
            here automatically.
          </p>
        </div>
      ) : (
        <div className="mt-10 grid gap-8 lg:grid-cols-12">
          {/* Free Real Interactive Map (OpenStreetMap, zero API key) */}
          <div className="lg:col-span-7">
            <div className="glass-panel relative aspect-[16/11] w-full overflow-hidden rounded-[28px]">
              {activeCoord ? (
                <>
                  <iframe
                    key={`${activeCoord.lat},${activeCoord.lng}`}
                    title={`OpenStreetMap view of ${activeCoord.label}`}
                    src={buildOsmEmbedUrl(activeCoord.lat, activeCoord.lng)}
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                    className="h-full w-full border-0"
                  />
                  <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)]/95 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--text-primary)] shadow-sm">
                      <Navigation className="h-3 w-3 text-emeraldBrand" />
                      {activeCoord.label}
                    </span>
                    <a
                      href={buildGoogleMapsUrl(activeCoord.lat, activeCoord.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-forest px-3.5 py-1.5 text-[11px] font-semibold text-ivory shadow-sm hover:bg-emeraldBrand"
                    >
                      Open in Google Maps <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </>
              ) : (
                <div className="botanical-grid-bg flex h-full flex-col items-center justify-center p-6 text-center">
                  <MapPin className="h-9 w-9 text-sage" />
                  <h2 className="mt-3 font-display text-2xl font-semibold text-[var(--text-primary)]">
                    GPS Survey Pending
                  </h2>
                  <p className="mt-2 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
                    Zones exist in the database, but latitude and longitude coordinates have not yet
                    been recorded. Add coordinates in the portal under{" "}
                    <strong>Garden Zones &amp; GPS</strong> to display the live OpenStreetMap view.
                  </p>
                </div>
              )}
            </div>
            {activeCoord && (
              <p className="mt-2 text-right font-mono text-[10px] text-[var(--text-muted)]">
                Map data © OpenStreetMap contributors · Free, no API key required
              </p>
            )}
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
                  {selected.latitude !== null && selected.latitude !== undefined && selected.longitude !== null && selected.longitude !== undefined ? (
                    <a
                      href={buildGoogleMapsUrl(selected.latitude, selected.longitude)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                    >
                      {selected.latitude.toFixed(5)}, {selected.longitude.toFixed(5)}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="font-mono text-[var(--text-muted)]">
                      Coordinates awaiting survey
                    </span>
                  )}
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
              <div
                key={mp.id}
                className="glass-panel flex flex-col justify-between rounded-2xl p-4 transition-colors hover:border-emeraldBrand/40"
              >
                <Link href={`/p/${encodeURIComponent(mp.code)}`}>
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">{mp.code}</p>
                  <p className="mt-1 font-display text-xl font-semibold text-[var(--text-primary)] hover:underline">
                    {mp.common_name}
                  </p>
                  <p className="text-xs italic text-emeraldBrand dark:text-emeraldBrand-dark">
                    {mp.scientific_name}
                  </p>
                </Link>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 text-[10px]">
                  <span className="font-mono text-[var(--text-secondary)]">
                    {mp.zone_name ? `${mp.zone_name} · ` : ""}
                    {mp.latitude.toFixed(5)}, {mp.longitude.toFixed(5)}
                  </span>
                  <a
                    href={buildGoogleMapsUrl(mp.latitude, mp.longitude)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                  >
                    Google Maps <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
