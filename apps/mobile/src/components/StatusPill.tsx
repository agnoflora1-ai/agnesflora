import React from "react";
import { StyleSheet, Text, View } from "react-native";
import type { PlantApprovalStatus } from "@agnesflora/shared-types";

const STATUS_STYLES: Record<string, { label: string; bg: string; fg: string }> = {
  DRAFT: { label: "Draft", bg: "rgba(127,161,140,0.22)", fg: "#3B594D" },
  LOCAL_ONLY: { label: "Local Only", bg: "rgba(156,110,25,0.16)", fg: "#9C6E19" },
  PENDING_REVIEW: { label: "Pending Review", bg: "rgba(183,155,91,0.22)", fg: "#8A6818" },
  REVISION_REQUESTED: { label: "Needs Revision", bg: "rgba(183,155,91,0.25)", fg: "#8A6818" },
  APPROVED: { label: "Approved", bg: "rgba(27,107,79,0.16)", fg: "#1B6B4F" },
  REJECTED: { label: "Rejected", bg: "rgba(166,58,58,0.15)", fg: "#A63A3A" },
  ARCHIVED: { label: "Archived", bg: "rgba(120,120,120,0.18)", fg: "#555555" },
};

export function StatusPill({ status }: { status: PlantApprovalStatus | "LOCAL_ONLY" }) {
  const cfg = STATUS_STYLES[status] ?? {
    label: status,
    bg: "rgba(127,161,140,0.2)",
    fg: "#3B594D",
  };
  return (
    <View style={[styles.pill, { backgroundColor: cfg.bg }]}>
      <Text style={[styles.text, { color: cfg.fg }]}>{cfg.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  text: { fontSize: 10, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5 },
});
