import React from "react";
import type { Metadata } from "next";
import { fetchCampusLocations, fetchPublicMapPlants } from "@/lib/api";
import { CampusMapClient } from "@/components/CampusMapClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Campus Garden Map",
  description:
    "Interactive directory of verified public garden zones and geocoded plants across St. Agnes College (Autonomous), Mangaluru.",
  alternates: { canonical: "/campus-map" },
};

export default async function CampusMapPage({
  searchParams,
}: {
  searchParams: Promise<{ zone?: string; lat?: string; lng?: string }>;
}) {
  const sp = await searchParams;
  const [{ data, errorMessage }, mapPlants] = await Promise.all([
    fetchCampusLocations(),
    fetchPublicMapPlants(),
  ]);
  const initialLat = sp.lat ? Number(sp.lat) : null;
  const initialLng = sp.lng ? Number(sp.lng) : null;
  return (
    <CampusMapClient
      zones={data}
      mapPlants={mapPlants}
      errorMessage={errorMessage}
      initialZoneCode={sp.zone ?? null}
      initialLat={initialLat !== null && Number.isFinite(initialLat) ? initialLat : null}
      initialLng={initialLng !== null && Number.isFinite(initialLng) ? initialLng : null}
    />
  );
}
