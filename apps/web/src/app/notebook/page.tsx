import React from "react";
import type { Metadata } from "next";
import { NotebookClient } from "@/components/NotebookClient";

export const metadata: Metadata = {
  title: "Field Notebook",
  description:
    "Your private browser-saved favorites and campus biodiversity walk checklist on AgnesFlora.",
  alternates: { canonical: "/notebook" },
};

export default function NotebookPage() {
  return <NotebookClient />;
}
