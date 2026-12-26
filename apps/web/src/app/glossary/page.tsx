import React from "react";
import type { Metadata } from "next";
import { fetchPublicGlossary } from "@/lib/api";
import { GlossaryClient } from "@/components/GlossaryClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Botanical Glossary",
  description:
    "Searchable botanical terminology reference for students and visitors of AgnesFlora.",
  alternates: { canonical: "/glossary" },
};

export default async function GlossaryPage() {
  const entries = await fetchPublicGlossary();
  return <GlossaryClient entries={entries} />;
}
