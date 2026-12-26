import React from "react";
import type { Metadata } from "next";
import { CompareClient } from "@/components/CompareClient";

export const metadata: Metadata = {
  title: "Compare Plants",
  description:
    "Compare 2 to 3 approved campus plants side by side across taxonomy, habitat, conservation status, and uses.",
  alternates: { canonical: "/compare" },
};

export default function ComparePage() {
  return <CompareClient />;
}
