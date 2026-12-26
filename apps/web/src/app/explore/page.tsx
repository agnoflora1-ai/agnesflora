import React, { Suspense } from "react";
import type { Metadata } from "next";
import { ExploreClient } from "@/components/ExploreClient";

export const metadata: Metadata = {
  title: "Explore Flora",
};

export default function ExplorePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-12 text-sm text-[var(--text-muted)]">
          Loading catalog...
        </div>
      }
    >
      <ExploreClient />
    </Suspense>
  );
}
