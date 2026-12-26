"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { CONSERVATION_STATUS_LABELS, MEDICINAL_DISCLAIMER, PLANT_CATEGORIES } from "@agnesflora/constants";
import type { ConservationStatus, PlantCategory } from "@agnesflora/shared-types";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { createStudentDraft, submitStudentPlant, uploadStudentImage } from "@/lib/api";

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
  const [files, setFiles] = useState<File[]>([]);
  const [createdDraftId, setCreatedDraftId] = useState<string | null>(null);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        <input className={inputCls} placeholder="Family" value={family} onChange={(e) => setFamily(e.target.value)} />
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
        <input className={inputCls} placeholder="Habitat" value={habitat} onChange={(e) => setHabitat(e.target.value)} />
        <input className={inputCls} placeholder="College Block" value={collegeBlock} onChange={(e) => setCollegeBlock(e.target.value)} />
        <input className={inputCls} placeholder="Garden Area" value={gardenArea} onChange={(e) => setGardenArea(e.target.value)} />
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
