import React from "react";
import type { Metadata } from "next";
import { fetchPublicPlants } from "@/lib/api";
import { QuizClient } from "@/components/QuizClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Botanical Quiz",
  description:
    "Test your knowledge of St. Agnes College campus flora with quizzes auto-generated from real approved plants and photographs.",
  alternates: { canonical: "/quiz" },
};

export default async function QuizPage() {
  let plants: Awaited<ReturnType<typeof fetchPublicPlants>>["data"] = [];
  try {
    const res = await fetchPublicPlants({ page: 1, page_size: 50 });
    plants = res.data ?? [];
  } catch {
    plants = [];
  }

  return <QuizClient plants={plants} />;
}
