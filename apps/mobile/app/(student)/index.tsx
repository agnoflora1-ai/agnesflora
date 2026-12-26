import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import type { StudentDashboardData } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import { fetchStudentDashboard } from "@/lib/api";
import { listOfflineDraftsForOwner } from "@/lib/sqlite";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { StatusPill } from "@/components/StatusPill";
import { EmptyState, RoleBadge } from "@/components/UIElements";

export default function StudentDashboardScreen() {
  const { profile, session } = useAuth();
  const { colors } = useAppTheme();
  const [dashboard, setDashboard] = useState<StudentDashboardData | null>(null);
  const [localDraftCount, setLocalDraftCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (profile?.user_id) {
      const localDrafts = await listOfflineDraftsForOwner(profile.user_id).catch(() => []);
      setLocalDraftCount(localDrafts.length);
    }
    if (!session?.access_token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await fetchStudentDashboard(session.access_token);
      setDashboard(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load dashboard metrics.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [profile?.user_id, session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const initials = (profile?.full_name ?? "ST")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load();
          }}
        />
      }
    >
      {/* Header Profile Greeting */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.greeting, { color: colors.textSecondary }]}>Welcome back,</Text>
          <Text style={[styles.name, { color: colors.textPrimary }]}>{profile?.full_name}</Text>
          <View style={{ marginTop: 8 }}>{profile ? <RoleBadge role={profile.role} /> : null}</View>
        </View>
        {profile?.avatar_url ? (
          <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatarFallback, { backgroundColor: colors.accent }]}>
            <Text style={[styles.avatarText, { color: colors.accentForeground }]}>{initials}</Text>
          </View>
        )}
      </View>

      {/* Quick Actions */}
      <View style={styles.quickRow}>
        <AnimatedButton
          title="+ Add Plant"
          onPress={() => router.push("/(student)/add-plant")}
          style={{ flex: 1 }}
        />
        <AnimatedButton
          title="My Plants"
          variant="outline"
          onPress={() => router.push("/(student)/my-plants")}
          style={{ flex: 1 }}
        />
      </View>

      <Pressable
        onPress={() => router.push("/(student)/notifications")}
        style={[styles.notifShortcut, { borderColor: colors.border, backgroundColor: colors.surface }]}
      >
        <Ionicons name="notifications-outline" size={18} color={colors.accent} />
        <Text style={[styles.notifText, { color: colors.textPrimary }]}>Notifications &amp; Feedback</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
      </Pressable>

      {/* Real Backend Stats */}
      {loading ? (
        <BotanicalCard style={styles.section}>
          <ActivityIndicator color={colors.accent} />
        </BotanicalCard>
      ) : error ? (
        <BotanicalCard style={styles.section}>
          <Text style={[styles.cardTitle, { color: colors.danger }]}>Dashboard Unavailable</Text>
          <Text style={[styles.cardBody, { color: colors.textSecondary }]}>{error}</Text>
          <AnimatedButton
            title="Retry"
            variant="outline"
            onPress={() => {
              setLoading(true);
              void load();
            }}
            style={{ marginTop: 12 }}
          />
        </BotanicalCard>
      ) : dashboard ? (
        <BotanicalCard style={styles.section} delay={60}>
          <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Contribution Summary</Text>
          <View style={styles.statsGrid}>
            {[
              { label: "Total", value: dashboard.total_contributed, color: colors.textPrimary },
              { label: "Drafts", value: dashboard.draft_count, color: colors.textSecondary },
              { label: "Pending", value: dashboard.pending_review_count, color: colors.warning },
              { label: "Approved", value: dashboard.approved_count, color: colors.success },
              { label: "Rejected", value: dashboard.rejected_count, color: colors.danger },
            ].map((s) => (
              <View key={s.label} style={[styles.statTile, { borderColor: colors.border }]}>
                <Text style={[styles.statValue, { color: s.color }]}>{s.value}</Text>
                <Text style={[styles.statLabel, { color: colors.textMuted }]}>{s.label}</Text>
              </View>
            ))}
          </View>
        </BotanicalCard>
      ) : null}

      {/* Local-Only Offline Draft Alert */}
      {localDraftCount > 0 ? (
        <Pressable onPress={() => router.push("/(student)/my-plants")}>
          <BotanicalCard
            style={{ ...styles.section, borderColor: colors.warning }}
            delay={90}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Ionicons name="cloud-offline-outline" size={20} color={colors.warning} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary, fontSize: 15 }]}>
                  {localDraftCount} Local Draft{localDraftCount === 1 ? "" : "s"} Waiting to Sync
                </Text>
                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
                  Saved on device only. Tap to resume or sync when online.
                </Text>
              </View>
            </View>
          </BotanicalCard>
        </Pressable>
      ) : null}

      {/* Quick AI Assistance Shortcut */}
      <AnimatedButton
        title="Identify Plant & Check Photo Quality"
        variant="outline"
        onPress={() => router.push("/(student)/identify" as never)}
        style={{ marginBottom: 14 }}
      />

      {/* Recent Plant Activity */}
      <Text style={[styles.sectionHeading, { color: colors.textPrimary }]}>Recent Activity</Text>
      {dashboard && dashboard.recent_activity.length > 0 ? (
        <View style={{ gap: 10 }}>
          {dashboard.recent_activity.map((item, idx) => (
            <Pressable
              key={item.id}
              onPress={() => router.push(`/(student)/plants/${item.id}` as never)}
            >
              <BotanicalCard delay={idx * 35}>
                <View style={styles.activityRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.code, { color: colors.textMuted }]}>
                      {item.submission_code}
                    </Text>
                    <Text style={[styles.activityTitle, { color: colors.textPrimary }]}>
                      {item.common_name}
                    </Text>
                    {item.scientific_name ? (
                      <Text style={[styles.activitySci, { color: colors.textSecondary }]}>
                        {item.scientific_name}
                      </Text>
                    ) : null}
                  </View>
                  <StatusPill status={item.status as never} />
                </View>
              </BotanicalCard>
            </Pressable>
          ))}
        </View>
      ) : (
        <BotanicalCard>
          <EmptyState
            icon="leaf-outline"
            title="Start Your Botanical Contributions"
            description="No server-saved plant records yet. Tap Add Plant to document a species on the St. Agnes College campus."
          />
        </BotanicalCard>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 18 },
  greeting: { fontSize: 13 },
  name: { fontSize: 27, fontWeight: "700", marginTop: 2 },
  avatar: { width: 54, height: 54, borderRadius: 18 },
  avatarFallback: { width: 54, height: 54, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 19, fontWeight: "700" },
  quickRow: { flexDirection: "row", gap: 10 },
  notifShortcut: {
    marginTop: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  notifText: { flex: 1, fontSize: 14, fontWeight: "600" },
  section: { marginTop: 14 },
  cardTitle: { fontSize: 17, fontWeight: "700" },
  cardBody: { fontSize: 13, lineHeight: 19, marginTop: 6 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  statTile: {
    minWidth: "30%",
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: "center",
  },
  statValue: { fontSize: 22, fontWeight: "700" },
  statLabel: { fontSize: 11, marginTop: 2 },
  sectionHeading: { fontSize: 18, fontWeight: "700", marginTop: 22, marginBottom: 10 },
  activityRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  code: { fontSize: 10, fontFamily: "monospace" },
  activityTitle: { fontSize: 16, fontWeight: "700", marginTop: 2 },
  activitySci: { fontSize: 12, fontStyle: "italic", marginTop: 1 },
});
