"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MapPin, Navigation, Save, Trash2 } from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import {
  type AdminLocationRecord,
  PortalAPIError,
  createAdminLocation,
  deleteAdminLocation,
  fetchAdminLocations,
  updateAdminLocation,
} from "@/lib/api";

function slugifyCode(val: string): string {
  return val
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}

export default function AdminLocationsPage() {
  const { accessToken } = useAuth();
  const [zones, setZones] = useState<AdminLocationRecord[]>([]);
  const [edits, setEdits] = useState<Record<string, { lat: string; lng: string; block: string; desc: string }>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form
  const [newName, setNewName] = useState("");
  const [newCode, setNewCode] = useState("");
  const [newBlock, setNewBlock] = useState("");
  const [newLat, setNewLat] = useState("");
  const [newLng, setNewLng] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);
  const [nearbyWarning, setNearbyWarning] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminLocations(accessToken);
      setZones(res.data);
      const nextEdits: Record<string, { lat: string; lng: string; block: string; desc: string }> = {};
      for (const z of res.data) {
        nextEdits[z.id] = {
          lat: z.latitude != null ? String(z.latitude) : "",
          lng: z.longitude != null ? String(z.longitude) : "",
          block: z.building_or_block ?? "",
          desc: z.description ?? "",
        };
      }
      setEdits(nextEdits);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load campus garden zones.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const captureGps = (onResult: (lat: string, lng: string) => void) => {
    setError(null);
    if (!navigator.geolocation) {
      setError("Geolocation is not supported by this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onResult(pos.coords.latitude.toFixed(6), pos.coords.longitude.toFixed(6));
      },
      (geoErr) => {
        setError(`GPS error: ${geoErr.message}. Enter coordinates manually from Google Maps.`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const submitCreate = async (allowNearby: boolean) => {
    if (!accessToken) return;
    const code = (newCode.trim() || slugifyCode(newName)).toUpperCase();
    if (code.length < 2) {
      setError("Zone code must be at least 2 characters (A-Z, 0-9, _).");
      return;
    }
    setCreating(true);
    setError(null);
    setNotice(null);
    setNearbyWarning(null);
    try {
      await createAdminLocation(accessToken, {
        zone_code: code,
        zone_name: newName.trim(),
        building_or_block: newBlock.trim() || null,
        description: newDesc.trim() || null,
        latitude: newLat.trim() ? Number(newLat) : null,
        longitude: newLng.trim() ? Number(newLng) : null,
        is_public: true,
        allow_nearby_coordinates: allowNearby,
      });
      setNewName("");
      setNewCode("");
      setNewBlock("");
      setNewLat("");
      setNewLng("");
      setNewDesc("");
      setNotice(`Added garden zone "${code}". Public campus map updated immediately.`);
      await load();
    } catch (err) {
      if (err instanceof PortalAPIError && err.code === "DUPLICATE_LOCATION_COORDINATES") {
        setNearbyWarning(err.message);
      } else {
        setError(err instanceof Error ? err.message : "Failed to create garden zone.");
      }
    } finally {
      setCreating(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitCreate(false);
  };

  const handleSaveZone = async (z: AdminLocationRecord) => {
    if (!accessToken) return;
    const draft = edits[z.id];
    if (!draft) return;
    const lat = draft.lat.trim() ? Number(draft.lat) : null;
    const lng = draft.lng.trim() ? Number(draft.lng) : null;
    if ((lat != null && (Number.isNaN(lat) || lat < -90 || lat > 90)) || (lng != null && (Number.isNaN(lng) || lng < -180 || lng > 180))) {
      setError("Latitude must be between -90 and 90; longitude between -180 and 180.");
      return;
    }
    setBusyId(z.id);
    setError(null);
    setNotice(null);
    try {
      await updateAdminLocation(accessToken, z.id, {
        building_or_block: draft.block.trim() || null,
        description: draft.desc.trim() || null,
        latitude: lat,
        longitude: lng,
        clear_coordinates: lat === null && lng === null,
      });
      setNotice(`Saved GPS coordinates for "${z.zone_name}". /campus-map refreshed.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update zone.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (z: AdminLocationRecord) => {
    if (!accessToken) return;
    if (!window.confirm(`Delete garden zone "${z.zone_name}"? Plants linked to it will keep their records with location cleared.`)) return;
    setBusyId(z.id);
    setError(null);
    try {
      await deleteAdminLocation(accessToken, z.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete zone.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <h1 className="font-display text-4xl font-semibold">Garden Zones &amp; GPS</h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Record real verified campus GPS coordinates so pins plot automatically on the public{" "}
        <strong>/campus-map</strong>. Tip: right-click any spot in Google Maps to copy latitude &amp;
        longitude, or tap <strong>Use Current GPS</strong> while standing on campus.
      </p>

      {error && (
        <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-4 rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs text-emeraldBrand dark:text-emeraldBrand-dark">
          {notice}
        </div>
      )}

      {/* Add new zone */}
      <form onSubmit={(e) => void handleCreate(e)} className="portal-card mt-6 space-y-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-semibold">Add Campus Garden Zone</h2>
          <button
            type="button"
            onClick={() => captureGps((lat, lng) => { setNewLat(lat); setNewLng(lng); })}
            className="inline-flex items-center gap-1.5 rounded-full border border-emeraldBrand/40 px-3.5 py-1.5 text-xs font-semibold text-emeraldBrand hover:bg-emeraldBrand/10 dark:text-emeraldBrand-dark"
          >
            <Navigation className="h-3.5 w-3.5" /> Use Current GPS
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <input
            required
            minLength={2}
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              if (!newCode) setNewCode(slugifyCode(e.target.value));
            }}
            placeholder="Zone Name (e.g. Main Quad Garden)"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          />
          <input
            value={newCode}
            onChange={(e) => setNewCode(slugifyCode(e.target.value))}
            placeholder="Zone Code (e.g. MAIN_QUAD)"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
          />
          <input
            value={newBlock}
            onChange={(e) => setNewBlock(e.target.value)}
            placeholder="College Block (e.g. Main Block)"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          />
          <input
            value={newLat}
            onChange={(e) => setNewLat(e.target.value)}
            placeholder="Latitude (e.g. 12.873600)"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
          />
          <input
            value={newLng}
            onChange={(e) => setNewLng(e.target.value)}
            placeholder="Longitude (e.g. 74.842100)"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
          />
          <input
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Short description (optional)"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={creating}
            className="rounded-full bg-forest px-5 py-2 text-xs font-semibold text-ivory disabled:opacity-50"
          >
            {creating ? "Adding Zone…" : "Add Garden Zone"}
          </button>
        </div>
        {nearbyWarning && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
            <span>{nearbyWarning}</span>
            <button
              type="button"
              disabled={creating}
              onClick={() => void submitCreate(true)}
              className="shrink-0 rounded-full border border-amber-600/50 bg-amber-600 px-3.5 py-1.5 font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              Create Separate Zone Anyway
            </button>
          </div>
        )}
      </form>

      {/* Existing zones */}
      <div className="mt-6 space-y-3">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading zones…</p>
        ) : zones.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            No garden zones yet. Add one above or click Sync Approved Photos on /admin/plants.
          </div>
        ) : (
          zones.map((z) => {
            const draft = edits[z.id] ?? { lat: "", lng: "", block: "", desc: "" };
            const hasGps = z.latitude != null && z.longitude != null;
            return (
              <div key={z.id} className="portal-card space-y-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MapPin className={`h-4 w-4 ${hasGps ? "text-emeraldBrand" : "text-amber-600"}`} />
                    <div>
                      <p className="font-semibold">{z.zone_name}</p>
                      <p className="font-mono text-[10px] text-[var(--text-muted)]">{z.zone_code}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        hasGps
                          ? "bg-emeraldBrand/15 text-emeraldBrand dark:text-emeraldBrand-dark"
                          : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                      }`}
                    >
                      {hasGps ? "GPS Mapped" : "GPS Pending"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        captureGps((lat, lng) =>
                          setEdits((prev) => ({
                            ...prev,
                            [z.id]: { ...draft, lat, lng },
                          }))
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1 text-[11px] font-semibold hover:bg-[var(--surface-elevated)]"
                    >
                      <Navigation className="h-3 w-3" /> Current GPS
                    </button>
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-4">
                  <input
                    value={draft.lat}
                    onChange={(e) =>
                      setEdits((prev) => ({ ...prev, [z.id]: { ...draft, lat: e.target.value } }))
                    }
                    placeholder="Latitude"
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-xs"
                  />
                  <input
                    value={draft.lng}
                    onChange={(e) =>
                      setEdits((prev) => ({ ...prev, [z.id]: { ...draft, lng: e.target.value } }))
                    }
                    placeholder="Longitude"
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-xs"
                  />
                  <input
                    value={draft.block}
                    onChange={(e) =>
                      setEdits((prev) => ({ ...prev, [z.id]: { ...draft, block: e.target.value } }))
                    }
                    placeholder="College Block"
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === z.id}
                      onClick={() => void handleSaveZone(z)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-full bg-forest px-3 py-2 text-xs font-semibold text-ivory disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" /> Save
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${z.zone_name}`}
                      disabled={busyId === z.id}
                      onClick={() => void handleDelete(z)}
                      className="rounded-full border border-red-500/30 px-2.5 text-red-700 hover:bg-red-500/10 dark:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </PortalShell>
  );
}
