import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ROLE_LABELS } from "@agnesflora/constants";
import type { AppRole } from "@agnesflora/shared-types";
import { useAppTheme } from "@/theme/ThemeContext";

export function RoleBadge({ role }: { role: AppRole }) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.badge, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
      <Ionicons
        name={
          role === "SUPER_ADMIN"
            ? "shield-checkmark"
            : role === "TEACHER"
              ? "school"
              : "leaf"
        }
        size={13}
        color={colors.accent}
      />
      <Text style={[styles.label, { color: colors.accent }]}>{ROLE_LABELS[role]}</Text>
    </View>
  );
}

export function EmptyState({
  icon = "leaf-outline",
  title,
  description,
  action,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIconWrap, { backgroundColor: colors.surfaceElevated }]}>
        <Ionicons name={icon} size={28} color={colors.accent} />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.emptyDesc, { color: colors.textSecondary }]}>{description}</Text>
      {action ? <View style={{ marginTop: 16, width: "100%" }}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  label: { fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6 },
  empty: { alignItems: "center", paddingVertical: 28, paddingHorizontal: 16 },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  emptyTitle: { fontSize: 18, fontWeight: "700", textAlign: "center" },
  emptyDesc: { fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 6 },
});
