import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import type { AdminAnalyticsData } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import { fetchAdminAnalytics } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { EmptyState } from "@/components/UIElements";

function BarGroup({ title, items }: { title: string; items: Array<{ label: string; count: number }> }) {
  const { colors } = useAppTheme();
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <BotanicalCard style={{ marginBottom: 12 }}>
      <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{title}</Text>
      {items.length === 0 ? (
        <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 6 }}>No real data yet.</Text>
      ) : (
        <View style={{ marginTop: 10, gap: 8 }}>
          {items.map((it) => (
            <View key={it.label}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 3 }}>
                <Text style={{ fontSize: 12, color: colors.textSecondary }}>{it.label}</Text>
                <Text style={{ fontSize: 12, fontWeight: "700", color: colors.textPrimary }}>{it.count}</Text>
              </View>
              <View style={[styles.track, { backgroundColor: colors.surfaceElevated }]}>
                <View style={[styles.fill, { width: `${(it.count / max) * 100}%`, backgroundColor: colors.accent }]} />
              </View>
            </View>
          ))}
        </View>
      )}
    </BotanicalCard>
  );
}

export default function AdminAnalyticsScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [data, setData] = useState<AdminAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!session?.access_token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await fetchAdminAnalytics(session.access_token);
      setData(res.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
    >
      {!data ? (
        <BotanicalCard>
          <EmptyState icon="stats-chart-outline" title="Analytics Unavailable" description="Connect to the FastAPI backend to load live metrics." />
        </BotanicalCard>
      ) : (
        <>
          <BarGroup title="Students by Department" items={data.students_by_department} />
          <BarGroup title="Plants by Category" items={data.plants_by_category} />
          <BarGroup title="Submissions by Status" items={data.submissions_by_status} />
          <BotanicalCard>
            <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Native vs. Exotic</Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 6 }}>
              Native: {data.native_vs_exotic.native} · Exotic: {data.native_vs_exotic.exotic} · Unspecified: {data.native_vs_exotic.unknown}
            </Text>
          </BotanicalCard>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 32 },
  cardTitle: { fontSize: 16, fontWeight: "700" },
  track: { height: 8, borderRadius: 999, overflow: "hidden" },
  fill: { height: 8, borderRadius: 999 },
});
