import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import type { AdminDashboardData } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import { fetchAdminDashboard } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { RoleBadge } from "@/components/UIElements";

export default function AdminOverviewScreen() {
  const { profile, session } = useAuth();
  const { colors } = useAppTheme();
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session?.access_token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await fetchAdminDashboard(session.access_token);
      setData(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load admin dashboard.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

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
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 11, color: colors.textMuted, textTransform: "uppercase" }}>
            AgnesFlora Control Centre · {today}
          </Text>
          <Text style={[styles.name, { color: colors.textPrimary }]}>{profile?.full_name}</Text>
          <View style={{ marginTop: 6 }}>{profile ? <RoleBadge role={profile.role} /> : null}</View>
        </View>
        <Pressable
          onPress={() => router.push("/(admin)/management" as never)}
          style={[styles.iconBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
        >
          <Ionicons name="options-outline" size={20} color={colors.accent} />
        </Pressable>
      </View>

      <AnimatedButton
        title="Open Administration Hub"
        onPress={() => router.push("/(admin)/management" as never)}
        style={{ marginBottom: 14 }}
      />

      {loading ? (
        <BotanicalCard><ActivityIndicator color={colors.accent} /></BotanicalCard>
      ) : error ? (
        <BotanicalCard>
          <Text style={{ color: colors.danger, fontWeight: "700" }}>Dashboard Unavailable</Text>
          <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 4 }}>{error}</Text>
          <AnimatedButton title="Retry" variant="outline" onPress={() => void load()} style={{ marginTop: 12 }} />
        </BotanicalCard>
      ) : data ? (
        <>
          <Text style={[styles.secTitle, { color: colors.textPrimary }]}>User Statistics</Text>
          <View style={styles.grid}>
            {[
              { label: "Total Users", value: data.user_stats.total_users },
              { label: "Students", value: data.user_stats.total_students },
              { label: "Teachers", value: data.user_stats.total_teachers },
              { label: "Active", value: data.user_stats.active_users },
            ].map((s) => (
              <BotanicalCard key={s.label} style={styles.statCard}>
                <Text style={[styles.statVal, { color: colors.textPrimary }]}>{s.value}</Text>
                <Text style={[styles.statLbl, { color: colors.textMuted }]}>{s.label}</Text>
              </BotanicalCard>
            ))}
          </View>

          <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Plant &amp; Website Statistics</Text>
          <View style={styles.grid}>
            {[
              { label: "Total Plants", value: data.plant_stats.total_plants },
              { label: "Approved", value: data.plant_stats.approved_plants },
              { label: "Pending", value: data.plant_stats.pending_submissions },
              { label: "Archived", value: data.plant_stats.archived_plants },
            ].map((s) => (
              <BotanicalCard key={s.label} style={styles.statCard}>
                <Text style={[styles.statVal, { color: colors.accent }]}>{s.value}</Text>
                <Text style={[styles.statLbl, { color: colors.textMuted }]}>{s.label}</Text>
              </BotanicalCard>
            ))}
          </View>
          <BotanicalCard style={{ marginTop: 10 }}>
            <Pressable onPress={() => router.push("/(teacher)/submissions" as never)}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: colors.accent }}>
                Review &amp; Approve Student Submissions ({data.plant_stats.pending_submissions} pending) →
              </Text>
            </Pressable>
          </BotanicalCard>

          <BotanicalCard style={{ marginTop: 14 }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: colors.textPrimary }}>
              System Status: {data.system_summary.overall_status}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>
              DB: {data.system_summary.database_status} · Redis: {data.system_summary.redis_status} · QR Scans: {data.website_stats.qr_scans}
            </Text>
            <Pressable
              onPress={() => router.push("/(admin)/management/system-health" as never)}
              style={{ marginTop: 8 }}
            >
              <Text style={{ fontSize: 12, fontWeight: "700", color: colors.accent }}>
                Inspect Service Health →
              </Text>
            </Pressable>
          </BotanicalCard>

          <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Recent Admin Activity</Text>
          <BotanicalCard>
            {data.recent_audit_logs.length === 0 ? (
              <Text style={{ fontSize: 13, color: colors.textMuted }}>No audit events yet.</Text>
            ) : (
              data.recent_audit_logs.map((l, idx) => (
                <View
                  key={l.id}
                  style={idx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 8 } : null}
                >
                  <Text style={{ fontSize: 12, fontWeight: "700", color: colors.textPrimary }}>
                    {l.action}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>
                    {l.entity_type} · {l.actor_role ?? "SYSTEM"}
                  </Text>
                </View>
              ))
            )}
          </BotanicalCard>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  name: { fontSize: 25, fontWeight: "700", marginTop: 2 },
  iconBtn: { width: 44, height: 44, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  secTitle: { fontSize: 16, fontWeight: "700", marginTop: 18, marginBottom: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  statCard: { width: "47%", flexGrow: 1, padding: 14 },
  statVal: { fontSize: 26, fontWeight: "700" },
  statLbl: { fontSize: 11, marginTop: 2 },
});
