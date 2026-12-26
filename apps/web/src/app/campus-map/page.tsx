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

export default async function CampusMapPage() {
  const [{ data, errorMessage }, mapPlants] = await Promise.all([
    fetchCampusLocations(),
    fetchPublicMapPlants(),
  ]);
  return <CampusMapClient zones={data} mapPlants={mapPlants} errorMessage={errorMessage} />;
}
