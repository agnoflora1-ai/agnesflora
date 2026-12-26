import React from "react";
import type { Metadata } from "next";
import { BotanicalAssistantClient } from "@/components/BotanicalAssistantClient";

export const metadata: Metadata = {
  title: "Botanical Assistant",
  description:
    "Ask grounded botanical questions answered strictly from verified AgnesFlora campus records and glossary definitions.",
  alternates: { canonical: "/botanical-assistant" },
};

export default function BotanicalAssistantPage() {
  return <BotanicalAssistantClient />;
}
