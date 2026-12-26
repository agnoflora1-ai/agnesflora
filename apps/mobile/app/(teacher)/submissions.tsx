import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import type { TeacherSubmissionSummary } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import { fetchTeacherSubmissions } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { StatusPill } from "@/components/StatusPill";
import { EmptyState } from "@/components/UIElements";

const FILTERS = [
  { label: "All", value: "ALL" },
  { label: "Pending", value: "PENDING_REVIEW" },
  { label: "Approved", value: "APPROVED" },
  { label: "Rejected", value: "REJECTED" },
  { label: "Corrections", value: "REVISION_REQUESTED" },
] as const;

export default function TeacherSubmissionsScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [items, setItems] = useState<TeacherSubmissionSummary[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sort, setSort] = useState<"newest" | "oldest" | "updated" | "alpha">("newest");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!session?.access_token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await fetchTeacherSubmissions(session.access_token, {
        search: search.trim() || undefined,
        status: statusFilter,
        sort,
      });
      setItems(res.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search, session?.access_token, sort, statusFilter]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => clearTimeout(t);
  }, [load]);

  const cycleSort = () => {
    const order: Array<"newest" | "oldest" | "updated" | "alpha"> = [
      "newest",
      "oldest",
      "updated",
      "alpha",
    ];
    setSort((prev) => order[(order.indexOf(prev) + 1) % order.length]!);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={styles.controls}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search plant, scientific name, ID, or student..."
          placeholderTextColor={colors.textMuted}
          style={[styles.search, { borderColor: colors.border, backgroundColor: colors.surface, color: colors.textPrimary }]}
        />
        <View style={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = statusFilter === f.value;
            return (
              <Pressable
                key={f.value}
                onPress={() => setStatusFilter(f.value)}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? colors.accent : colors.border,
                    backgroundColor: active ? colors.accent : colors.surface,
                  },
                ]}
              >
                <Text style={{ fontSize: 11, fontWeight: "700", color: active ? colors.accentForeground : colors.textSecondary }}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={cycleSort}
            style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.surface }]}
          >
            <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textSecondary }}>
              Sort: {sort}
            </Text>
          </Pressable>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
            />
          }
          ListEmptyComponent={
            <BotanicalCard>
              <EmptyState
                icon="checkmark-done-outline"
                title="No Submissions Found"
                description="Student submissions matching your filters will appear here."
              />
            </BotanicalCard>
          }
          renderItem={({ item, index }) => (
            <Pressable onPress={() => router.push(`/(teacher)/review/${item.id}` as never)}>
              <BotanicalCard delay={index * 30}>
                <View style={styles.cardRow}>
                  {item.thumbnail_url ? (
                    <Image source={{ uri: item.thumbnail_url }} style={styles.thumb} />
                  ) : (
                    <View style={[styles.thumbFallback, { backgroundColor: colors.surfaceElevated }]}>
                      <Ionicons name="leaf-outline" size={20} color={colors.accent} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <View style={styles.rowBetween}>
                      <Text style={{ fontSize: 10, fontFamily: "monospace", color: colors.textMuted }}>
                        {item.submission_code}
                      </Text>
                      <StatusPill status={item.status as never} />
                    </View>
                    <Text style={{ fontSize: 16, fontWeight: "700", color: colors.textPrimary, marginTop: 2 }}>
                      {item.common_name}
                    </Text>
                    <Text style={{ fontSize: 12, fontStyle: "italic", color: colors.textSecondary }}>
                      {item.scientific_name}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 4 }}>
                      {item.student_name} · Review →
                    </Text>
                  </View>
                </View>
              </BotanicalCard>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  controls: { padding: 14, paddingBottom: 6, gap: 10 },
  search: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14 },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 14, gap: 12, paddingBottom: 32 },
  cardRow: { flexDirection: "row", gap: 12 },
  thumb: { width: 64, height: 64, borderRadius: 14 },
  thumbFallback: { width: 64, height: 64, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
});
