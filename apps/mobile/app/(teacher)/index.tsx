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
import { PLANT_CATEGORY_LABELS } from "@agnesflora/constants";
import type { TeacherDashboardData } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import { fetchTeacherDashboard } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { StatusPill } from "@/components/StatusPill";
import { EmptyState, RoleBadge } from "@/components/UIElements";

export default function TeacherDashboardScreen() {
  const { profile, session } = useAuth();
  const { colors } = useAppTheme();
  const [data, setData] = useState<TeacherDashboardData | null>(null);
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
      const res = await fetchTeacherDashboard(session.access_token);
      setData(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load teacher dashboard.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const initials = (profile?.full_name ?? "TR")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const todayStr = new Date().toLocaleDateString("en-IN", {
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
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.dateText, { color: colors.textMuted }]}>AgnesFlora · {todayStr}</Text>
          <Text style={[styles.name, { color: colors.textPrimary }]}>
            {profile?.full_name}
          </Text>
          <View style={{ marginTop: 6 }}>{profile ? <RoleBadge role={profile.role} /> : null}</View>
        </View>
        <Pressable
          onPress={() => router.push("/(teacher)/notifications" as never)}
          style={[styles.iconBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
        >
          <Ionicons name="notifications-outline" size={20} color={colors.accent} />
        </Pressable>
        {profile?.avatar_url ? (
          <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatarFallback, { backgroundColor: colors.accent }]}>
            <Text style={[styles.avatarText, { color: colors.accentForeground }]}>{initials}</Text>
          </View>
        )}
      </View>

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
          {/* 6 Real Stat Cards */}
          <View style={styles.statsGrid}>
            {[
              { label: "Total Submissions", value: data.total_submissions, color: colors.textPrimary },
              { label: "Pending Review", value: data.pending_verification, color: colors.warning },
              { label: "Approved Plants", value: data.approved_plants, color: colors.success },
              { label: "Rejected", value: data.rejected_submissions, color: colors.danger },
              { label: "Corrections", value: data.correction_requests, color: colors.warning },
              { label: "Contributors", value: data.active_student_contributors, color: colors.accent },
            ].map((s) => (
              <BotanicalCard key={s.label} style={styles.statCard}>
                <Text style={[styles.statVal, { color: s.color }]}>{s.value}</Text>
                <Text style={[styles.statLbl, { color: colors.textMuted }]}>{s.label}</Text>
              </BotanicalCard>
            ))}
          </View>

          {/* Pending Verification Queue Preview */}
          <View style={styles.secHeader}>
            <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Pending Verification</Text>
            <Pressable onPress={() => router.push("/(teacher)/submissions")}>
              <Text style={{ fontSize: 12, fontWeight: "700", color: colors.accent }}>View All</Text>
            </Pressable>
          </View>
          {data.pending_preview.length === 0 ? (
            <BotanicalCard>
              <EmptyState
                icon="checkmark-circle-outline"
                title="Queue Clear"
                description="No student submissions are awaiting verification right now."
              />
            </BotanicalCard>
          ) : (
            <View style={{ gap: 10 }}>
              {data.pending_preview.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => router.push(`/(teacher)/review/${item.id}` as never)}
                >
                  <BotanicalCard>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.itemName, { color: colors.textPrimary }]}>
                          {item.common_name}
                        </Text>
                        <Text style={[styles.itemSci, { color: colors.textSecondary }]}>
                          {item.scientific_name}
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                          By {item.student_name} · {item.submission_code}
                        </Text>
                      </View>
                      <StatusPill status={item.status as never} />
                    </View>
                  </BotanicalCard>
                </Pressable>
              ))}
            </View>
          )}

          {/* Top Contributors */}
          <Text style={[styles.secTitle, { color: colors.textPrimary, marginTop: 22, marginBottom: 10 }]}>
            Student Contributions
          </Text>
          {data.top_contributors.length === 0 ? (
            <BotanicalCard>
              <Text style={{ fontSize: 13, color: colors.textMuted }}>No contributions recorded yet.</Text>
            </BotanicalCard>
          ) : (
            <BotanicalCard>
              {data.top_contributors.map((c, idx) => (
                <View
                  key={c.student_id}
                  style={[
                    styles.contribRow,
                    idx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, marginTop: 10 } : null,
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: "700", color: colors.textPrimary }}>
                      {c.full_name}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {c.total_submissions} submitted · {c.approved_count} approved
                    </Text>
                  </View>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: colors.success }}>
                    {c.total_submissions > 0
                      ? `${Math.round((c.approved_count / c.total_submissions) * 100)}%`
                      : "0%"}
                  </Text>
                </View>
              ))}
            </BotanicalCard>
          )}

          {/* Category Breakdown */}
          {data.category_counts.length > 0 ? (
            <>
              <Text style={[styles.secTitle, { color: colors.textPrimary, marginTop: 22, marginBottom: 10 }]}>
                Plant Categories
              </Text>
              <View style={styles.catWrap}>
                {data.category_counts.map((cc) => (
                  <View
                    key={cc.category}
                    style={[styles.catChip, { borderColor: colors.border, backgroundColor: colors.surface }]}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "600", color: colors.textPrimary }}>
                      {PLANT_CATEGORY_LABELS[cc.category] ?? cc.category}: {cc.count}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}

          {/* Recent Activity */}
          <Text style={[styles.secTitle, { color: colors.textPrimary, marginTop: 22, marginBottom: 10 }]}>
            Recent Activity
          </Text>
          <BotanicalCard>
            {data.recent_activity.length === 0 ? (
              <Text style={{ fontSize: 13, color: colors.textMuted }}>No recent activity yet.</Text>
            ) : (
              data.recent_activity.slice(0, 6).map((a, idx) => (
                <View
                  key={a.id}
                  style={idx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 8 } : null}
                >
                  <Text style={{ fontSize: 12, fontWeight: "700", color: colors.textPrimary }}>
                    {a.action} ({a.to_status})
                  </Text>
                  {a.notes ? (
                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>{a.notes}</Text>
                  ) : null}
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
  headerRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 18 },
  dateText: { fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5 },
  name: { fontSize: 24, fontWeight: "700", marginTop: 2 },
  iconBtn: { width: 42, height: 42, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  avatar: { width: 44, height: 44, borderRadius: 14 },
  avatarFallback: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 16, fontWeight: "700" },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  statCard: { width: "48%", flexGrow: 1, padding: 14 },
  statVal: { fontSize: 26, fontWeight: "700" },
  statLbl: { fontSize: 11, marginTop: 2 },
  secHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 22, marginBottom: 10 },
  secTitle: { fontSize: 18, fontWeight: "700" },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  itemName: { fontSize: 16, fontWeight: "700" },
  itemSci: { fontSize: 12, fontStyle: "italic" },
  contribRow: { flexDirection: "row", alignItems: "center" },
  catWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  catChip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
});
