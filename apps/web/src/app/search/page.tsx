import React from "react";
import type { Metadata } from "next";
import { SearchPageClient } from "@/components/SearchPageClient";

export const metadata: Metadata = {
  title: "Search Flora",
  alternates: { canonical: "/search" },
};

export default function SearchPage() {
  return <SearchPageClient />;
}
