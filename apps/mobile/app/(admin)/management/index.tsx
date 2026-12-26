import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";

const MODULES: Array<{
  slug: string;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { slug: "ai-intelligence", title: "Botanical Intelligence & AI", subtitle: "Collection insights, AI status & data-quality issues", icon: "sparkles-outline" },
  { slug: "qr-analytics", title: "QR Bulk Export & Analytics", subtitle: "Permanent AGF QR sheets, ZIP export & scan metrics", icon: "qr-code-outline" },
  { slug: "locations", title: "Garden Zones & GPS", subtitle: "Add/edit campus zones & verified map coordinates", icon: "location-outline" },
  { slug: "glossary", title: "Botanical Glossary", subtitle: "Edit public educational terminology & definitions", icon: "book-outline" },
  { slug: "categories", title: "Plant Categories", subtitle: "Create, toggle, and inspect botanical categories", icon: "pricetags-outline" },
  { slug: "taxonomy", title: "Taxonomy Reference", subtitle: "Manage Kingdom–Species reference records", icon: "git-branch-outline" },
  { slug: "website-config", title: "Website Configuration", subtitle: "Public title, announcements & maintenance mode", icon: "globe-outline" },
  { slug: "settings", title: "System Settings", subtitle: "Edit platform configuration keys", icon: "settings-outline" },
  { slug: "audit-logs", title: "Audit Logs", subtitle: "Append-only governance trail & filters", icon: "document-text-outline" },
  { slug: "system-health", title: "System Health", subtitle: "Live FastAPI, DB, Redis, Auth & Storage status", icon: "pulse-outline" },
  { slug: "notifications", title: "Admin Notifications", subtitle: "System & security notification inbox", icon: "notifications-outline" },
  { slug: "releases", title: "APK Releases", subtitle: "Draft, validate, publish, rollout & withdraw signed APKs", icon: "cloud-upload-outline" },
  { slug: "security", title: "Security Audit Centre", subtitle: "Append-only security events & system alerts", icon: "shield-checkmark-outline" },
  { slug: "maintenance", title: "Maintenance & Backups", subtitle: "Maintenance toggles & backup history", icon: "construct-outline" },
];

export default function AdminManagementHubScreen() {
  const { colors } = useAppTheme();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      {MODULES.map((mod, idx) => (
        <Pressable
          key={mod.slug}
          onPress={() => router.push(`/(admin)/management/${mod.slug}` as never)}
          style={{ marginBottom: 12 }}
        >
          <BotanicalCard delay={idx * 30}>
            <View style={styles.row}>
              <View style={[styles.iconWrap, { backgroundColor: colors.surfaceElevated }]}>
                <Ionicons name={mod.icon} size={20} color={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: colors.textPrimary }]}>{mod.title}</Text>
                <Text style={[styles.sub, { color: colors.textSecondary }]}>{mod.subtitle}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </View>
          </BotanicalCard>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  iconWrap: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 16, fontWeight: "700" },
  sub: { fontSize: 12, marginTop: 2 },
});
