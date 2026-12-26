import React from "react";
import type { Metadata } from "next";
import { IdentifyClient } from "@/components/IdentifyClient";

export const metadata: Metadata = {
  title: "AI-Assisted Plant Identification",
  description:
    "Upload a plant photograph for real image quality checks and campus species matching on AgnesFlora.",
  alternates: { canonical: "/identify" },
};

export default function IdentifyPage() {
  return <IdentifyClient />;
}
