"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CONSERVATION_STATUS_LABELS, MEDICINAL_DISCLAIMER, PLANT_CATEGORIES } from "@agnesflora/constants";
import type { ConservationStatus, PlantCategory } from "@agnesflora/shared-types";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import {
  type PublicLocationOption,
  createStudentDraft,
  fetchPublicFilterOptions,
  fetchPublicLocations,
  submitStudentPlant,
  uploadStudentImage,
} from "@/lib/api";

const NEW_LOCATION_OPTION = "__NEW_LOCATION__";
const DEFAULT_HABITATS = [
  "Tropical",
  "Coastal",
  "Garden",
  "Shade",
  "Full Sun",
  "Semi-shade",
  "Wetland",
  "Grassland",
  "Forest",
];

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

export default function StudentAddPlantPage() {
  const { accessToken } = useAuth();
  const router = useRouter();
  const [commonName, setCommonName] = useState("");
  const [scientificName, setScientificName] = useState("");
  const [kannadaName, setKannadaName] = useState("");
  const [category, setCategory] = useState<PlantCategory>("TREE");
  const [family, setFamily] = useState("");
  const [genus, setGenus] = useState("");
  const [species, setSpecies] = useState("");
  const [description, setDescription] = useState("");
  const [habitat, setHabitat] = useState("");
  const [origin, setOrigin] = useState<"NATIVE" | "EXOTIC" | "UNKNOWN">("UNKNOWN");
  const [conservationStatus, setConservationStatus] = useState<ConservationStatus>("UNKNOWN");
  const [medicinalUses, setMedicinalUses] = useState("");
  const [collegeBlock, setCollegeBlock] = useState("");
  const [gardenArea, setGardenArea] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [locations, setLocations] = useState<PublicLocationOption[]>([]);
  const [selectedLocation, setSelectedLocation] = useState<string>(NEW_LOCATION_OPTION);
  const [familySuggestions, setFamilySuggestions] = useState<string[]>([]);
  const [habitatSuggestions, setHabitatSuggestions] = useState<string[]>(DEFAULT_HABITATS);
  const [files, setFiles] = useState<File[]>([]);
  const [createdDraftId, setCreatedDraftId] = useState<string | null>(null);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchPublicLocations()
      .then((res) => {
        if (!active) return;
        setLocations(res.data ?? []);
        if ((res.data ?? []).length > 0) {
          setSelectedLocation("");
        }
      })
      .catch(() => {
        // Fallback to manual entry if unreachable
      });
    fetchPublicFilterOptions()
      .then((res) => {
        if (!active) return;
        if (res.data?.families) setFamilySuggestions(res.data.families);
        const mergedHabitats = Array.from(
          new Set([...(res.data?.habitats ?? []), ...DEFAULT_HABITATS])
        ).sort();
        setHabitatSuggestions(mergedHabitats);
      })
      .catch(() => {
        // Keep defaults
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSelectZone = (zoneCode: string) => {
    setSelectedLocation(zoneCode);
    if (zoneCode === NEW_LOCATION_OPTION) {
      setCollegeBlock("");
      setGardenArea("");
      return;
    }
    const found = locations.find((z) => z.zone_code === zoneCode);
    if (found) {
      setGardenArea(found.zone_name);
      setCollegeBlock(found.building_or_block ?? "");
      if (found.latitude != null && !latitude.trim()) setLatitude(String(found.latitude));
      if (found.longitude != null && !longitude.trim()) setLongitude(String(found.longitude));
    }
  };

  const nearbyExistingZone = useMemo(() => {
    if (selectedLocation !== NEW_LOCATION_OPTION) return null;
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!latitude.trim() || !longitude.trim() || Number.isNaN(lat) || Number.isNaN(lng)) {
      return null;
    }
    for (const z of locations) {
      if (z.latitude == null || z.longitude == null) continue;
      const dist = distanceMeters(lat, lng, z.latitude, z.longitude);
      if (dist <= 15) return { zone: z, dist: Math.round(dist) };
    }
    return null;
  }, [selectedLocation, latitude, longitude, locations]);

  const handleSave = async (submitNow: boolean) => {
    if (!accessToken) return;
    if (commonName.trim().length < 2 || scientificName.trim().length < 2) {
      setError("Common name and scientific name are required.");
      return;
    }
    setBusy(true);
    setError(null);
    setProgressMsg(null);
    try {
      let subId = createdDraftId;
      if (!subId) {
        setProgressMsg("Saving plant draft…");
        const created = await createStudentDraft(accessToken, {
          common_name: commonName.trim(),
          scientific_name: scientificName.trim(),
          kannada_name: kannadaName.trim() || undefined,
          category,
          family: family.trim() || undefined,
          genus: genus.trim() || undefined,
          species: species.trim() || undefined,
          general_description: description.trim() || undefined,
          habitat: habitat.trim() || undefined,
          origin_type: origin,
          conservation_status: conservationStatus,
          medicinal_uses: medicinalUses.trim() || undefined,
          college_block: collegeBlock.trim() || undefined,
          garden_area: gardenArea.trim() || undefined,
          latitude: latitude.trim() ? Number(latitude) : undefined,
          longitude: longitude.trim() ? Number(longitude) : undefined,
        });
        subId = created.data.id;
        setCreatedDraftId(subId);
      }
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        if (!f) continue;
        setProgressMsg(`Uploading photo ${i + 1} of ${files.length}…`);
        await uploadStudentImage(accessToken, subId, f, "WHOLE_PLANT");
      }
      if (submitNow) {
        setProgressMsg("Submitting for verification…");
        await submitStudentPlant(accessToken, subId);
      }
      router.push("/student/my-plants");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save plant record.");
      setProgressMsg(null);
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emeraldBrand";

  return (
    <PortalShell allowedRoles={["STUDENT"]}>
      <h1 className="font-display text-4xl font-semibold">Add Campus Plant</h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Save as a draft or submit directly for faculty verification.
      </p>

      {error && (
        <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {progressMsg && (
        <div className="mt-4 rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs text-emeraldBrand dark:text-emeraldBrand-dark">
          {progressMsg}
        </div>
      )}

      <div className="portal-card mt-6 grid gap-4 p-6 sm:grid-cols-2">
        <input className={inputCls} placeholder="Common Name *" value={commonName} onChange={(e) => setCommonName(e.target.value)} />
        <input className={inputCls} placeholder="Scientific Name *" value={scientificName} onChange={(e) => setScientificName(e.target.value)} />
        <input className={inputCls} placeholder="Local Kannada Name" value={kannadaName} onChange={(e) => setKannadaName(e.target.value)} />
        <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value as PlantCategory)}>
          {PLANT_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <input
          className={inputCls}
          list="af-family-options"
          placeholder="Family (pick existing or type new)"
          value={family}
          onChange={(e) => setFamily(e.target.value)}
        />
        <datalist id="af-family-options">
          {familySuggestions.map((fam) => (
            <option key={fam} value={fam} />
          ))}
        </datalist>
        <input className={inputCls} placeholder="Genus" value={genus} onChange={(e) => setGenus(e.target.value)} />
        <input className={inputCls} placeholder="Species" value={species} onChange={(e) => setSpecies(e.target.value)} />
        <select className={inputCls} value={origin} onChange={(e) => setOrigin(e.target.value as "NATIVE" | "EXOTIC" | "UNKNOWN")}>
          <option value="UNKNOWN">Origin: Unknown</option>
          <option value="NATIVE">Native</option>
          <option value="EXOTIC">Exotic</option>
        </select>
        <select
          aria-label="Conservation Status"
          className={inputCls}
          value={conservationStatus}
          onChange={(e) => setConservationStatus(e.target.value as ConservationStatus)}
        >
          {(Object.keys(CONSERVATION_STATUS_LABELS) as ConservationStatus[]).map((cs) => (
            <option key={cs} value={cs}>
              Conservation: {CONSERVATION_STATUS_LABELS[cs]}
            </option>
          ))}
        </select>
        <input
          className={inputCls}
          list="af-habitat-options"
          placeholder="Habitat (pick existing or type new)"
          value={habitat}
          onChange={(e) => setHabitat(e.target.value)}
        />
        <datalist id="af-habitat-options">
          {habitatSuggestions.map((h) => (
            <option key={h} value={h} />
          ))}
        </datalist>

        {locations.length > 0 && (
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Campus Garden Zone (select existing to avoid duplicates, or add new)
            </label>
            <select
              className={inputCls}
              value={selectedLocation}
              onChange={(e) => handleSelectZone(e.target.value)}
            >
              <option value="">— Select existing campus location —</option>
              {locations.map((z) => (
                <option key={z.zone_code} value={z.zone_code}>
                  {z.zone_name}
                  {z.building_or_block && z.building_or_block !== z.zone_name
                    ? ` (${z.building_or_block})`
                    : ""}
                </option>
              ))}
              <option value={NEW_LOCATION_OPTION}>+ Add new campus location…</option>
            </select>
          </div>
        )}

        {(locations.length === 0 || selectedLocation === NEW_LOCATION_OPTION) && (
          <>
            <input className={inputCls} placeholder="New College Block" value={collegeBlock} onChange={(e) => setCollegeBlock(e.target.value)} />
            <input className={inputCls} placeholder="New Garden Area" value={gardenArea} onChange={(e) => setGardenArea(e.target.value)} />
          </>
        )}

        {nearbyExistingZone && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 sm:col-span-2">
            <span>
              Heads up: existing zone <strong>{nearbyExistingZone.zone.zone_name}</strong> is only ~{nearbyExistingZone.dist} m away from these coordinates.
            </span>
            <button
              type="button"
              onClick={() => handleSelectZone(nearbyExistingZone.zone.zone_code)}
              className="shrink-0 rounded-full border border-amber-600/50 px-3 py-1 font-semibold hover:bg-amber-500/20"
            >
              Use &ldquo;{nearbyExistingZone.zone.zone_name}&rdquo;
            </button>
          </div>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <input className={inputCls} placeholder="Latitude (optional GPS, e.g. 12.8736)" value={latitude} onChange={(e) => setLatitude(e.target.value)} />
          <input className={inputCls} placeholder="Longitude (optional GPS, e.g. 74.8421)" value={longitude} onChange={(e) => setLongitude(e.target.value)} />
          <button
            type="button"
            onClick={() => {
              if (!navigator.geolocation) {
                setError("Geolocation is not supported in this browser.");
                return;
              }
              navigator.geolocation.getCurrentPosition(
                (pos) => {
                  setLatitude(pos.coords.latitude.toFixed(6));
                  setLongitude(pos.coords.longitude.toFixed(6));
                },
                (err) => setError(`GPS error: ${err.message}`),
                { enableHighAccuracy: true, timeout: 10000 }
              );
            }}
            className="shrink-0 rounded-xl border border-emeraldBrand/40 px-3.5 text-xs font-semibold text-emeraldBrand hover:bg-emeraldBrand/10 dark:text-emeraldBrand-dark"
          >
            Use GPS
          </button>
        </div>
        <textarea className={`${inputCls} sm:col-span-2`} rows={3} placeholder="General Botanical Description" value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="sm:col-span-2">
          <textarea className={inputCls} rows={2} placeholder="Medicinal Uses (educational only)" value={medicinalUses} onChange={(e) => setMedicinalUses(e.target.value)} />
          <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{MEDICINAL_DISCLAIMER}</p>
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
            Plant Photographs (JPEG/PNG/WebP, max 10 MB each)
          </label>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            className="text-xs"
          />
          {files.length > 0 && (
            <p className="mt-1 text-xs text-[var(--text-muted)]">{files.length} photo(s) selected.</p>
          )}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSave(false)}
          className="rounded-full border border-[var(--border)] px-6 py-2.5 text-sm font-semibold disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save as Draft"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSave(true)}
          className="rounded-full bg-forest px-6 py-2.5 text-sm font-semibold text-ivory disabled:opacity-50"
        >
          {busy ? "Submitting…" : "Submit for Verification"}
        </button>
      </div>
    </PortalShell>
  );
}
