import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import type {
  OfflinePlantDraft,
  PlantApprovalStatus,
  PlantSubmissionPayload,
  StudentPlantSummary,
} from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import {
  createStudentPlantDraft,
  deleteStudentPlantDraft,
  fetchStudentPlants,
} from "@/lib/api";
import {
  deleteOfflineDraft,
  listOfflineDraftsForOwner,
  markDraftSynced,
} from "@/lib/sqlite";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { StatusPill } from "@/components/StatusPill";
import { EmptyState } from "@/components/UIElements";

const FILTERS: Array<{ label: string; value: PlantApprovalStatus | "" }> = [
  { label: "All", value: "" },
  { label: "Draft", value: "DRAFT" },
  { label: "Pending", value: "PENDING_REVIEW" },
  { label: "Approved", value: "APPROVED" },
  { label: "Rejected", value: "REJECTED" },
];

export default function StudentMyPlantsScreen() {
  const { session, profile } = useAuth();
  const { colors } = useAppTheme();

  const [items, setItems] = useState<StudentPlantSummary[]>([]);
  const [localDrafts, setLocalDrafts] = useState<OfflinePlantDraft[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<PlantApprovalStatus | "">("");
  const [sort, setSort] = useState<"updated_desc" | "submitted_desc">("updated_desc");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (profile?.user_id) {
      const locals = await listOfflineDraftsForOwner(profile.user_id).catch(() => []);
      setLocalDrafts(locals);
    }
    if (!session?.access_token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await fetchStudentPlants(session.access_token, {
        search: search.trim() || undefined,
        status: statusFilter,
        sort,
      });
      setItems(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your plant records.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [profile?.user_id, search, session?.access_token, sort, statusFilter]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => clearTimeout(t);
  }, [load]);

  const handleDeleteServerDraft = (item: StudentPlantSummary) => {
    if (!session?.access_token || item.status !== "DRAFT") return;
    Alert.alert("Delete Draft?", `Delete "${item.common_name}" permanently?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteStudentPlantDraft(session.access_token!, item.id);
            setItems((prev) => prev.filter((r) => r.id !== item.id));
          } catch (err) {
            Alert.alert("Error", err instanceof Error ? err.message : "Delete failed.");
          }
        },
      },
    ]);
  };

  const handleSyncLocalDraft = async (draft: OfflinePlantDraft) => {
    if (!session?.access_token) return;
    try {
      await createStudentPlantDraft(
        session.access_token,
        draft.payload as unknown as PlantSubmissionPayload,
        draft.client_draft_id
      );
      await markDraftSynced(draft.client_draft_id);
      Alert.alert("Synced", "Local draft saved safely on the server.");
      void load();
    } catch (err) {
      Alert.alert("Sync Failed", err instanceof Error ? err.message : "Will retry when online.");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {/* Search + Sort */}
      <View style={styles.controls}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search common, scientific, or ID..."
          placeholderTextColor={colors.textMuted}
          style={[
            styles.searchInput,
            { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface },
          ]}
        />
        <View style={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = statusFilter === f.value;
            return (
              <Pressable
                key={f.label}
                onPress={() => setStatusFilter(f.value)}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? colors.accent : colors.border,
                    backgroundColor: active ? colors.accent : colors.surface,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    color: active ? colors.accentForeground : colors.textSecondary,
                  }}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => setSort((s) => (s === "updated_desc" ? "submitted_desc" : "updated_desc"))}
            style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.surface }]}
          >
            <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textSecondary }}>
              {sort === "updated_desc" ? "Updated ↓" : "Submitted ↓"}
            </Text>
          </Pressable>
        </View>
      </View>

      {error ? (
        <View style={[styles.banner, { borderColor: colors.danger, backgroundColor: colors.surface }]}>
          <Text style={{ fontSize: 12, color: colors.danger }}>{error}</Text>
        </View>
      ) : null}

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
          ListHeaderComponent={
            localDrafts.length > 0 ? (
              <View style={{ marginBottom: 14, gap: 10 }}>
                <Text style={[styles.localHeading, { color: colors.warning }]}>
                  Local-Only Drafts (Waiting to Sync)
                </Text>
                {localDrafts.map((ld) => {
                  const p = ld.payload as Partial<PlantSubmissionPayload>;
                  return (
                    <BotanicalCard key={ld.client_draft_id} style={{ borderColor: colors.warning }}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>
                            {p.common_name || "Untitled Local Draft"}
                          </Text>
                          <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                            {p.scientific_name || "Saved on device only"}
                          </Text>
                        </View>
                        <StatusPill status="LOCAL_ONLY" />
                      </View>
                      <View style={styles.localActions}>
                        <Pressable
                          onPress={() =>
                            router.push({
                              pathname: "/(student)/add-plant",
                              params: { localDraftId: ld.client_draft_id },
                            } as never)
                          }
                        >
                          <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 12 }}>
                            Resume Edit
                          </Text>
                        </Pressable>
                        <Pressable onPress={() => void handleSyncLocalDraft(ld)}>
                          <Text style={{ color: colors.textPrimary, fontWeight: "700", fontSize: 12 }}>
                            Sync Now
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            void deleteOfflineDraft(ld.client_draft_id).then(() => load())
                          }
                        >
                          <Text style={{ color: colors.danger, fontWeight: "700", fontSize: 12 }}>
                            Remove
                          </Text>
                        </Pressable>
                      </View>
                    </BotanicalCard>
                  );
                })}
              </View>
            ) : null
          }
          ListEmptyComponent={
            <BotanicalCard>
              <EmptyState
                icon="leaf-outline"
                title="No Server Records Found"
                description="Your own saved drafts and submitted campus plants will appear here."
              />
            </BotanicalCard>
          }
          renderItem={({ item, index }) => (
            <Pressable onPress={() => router.push(`/(student)/plants/${item.id}` as never)}>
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
                      <Text style={[styles.code, { color: colors.textMuted }]}>
                        {item.submission_code}
                      </Text>
                      <StatusPill status={item.status as never} />
                    </View>
                    <Text style={[styles.itemTitle, { color: colors.textPrimary }]}>
                      {item.common_name}
                    </Text>
                    {item.scientific_name ? (
                      <Text style={[styles.sci, { color: colors.textSecondary }]}>
                        {item.scientific_name}
                      </Text>
                    ) : null}
                    {item.rejection_reason ? (
                      <Text style={{ fontSize: 11, color: colors.danger, marginTop: 4 }} numberOfLines={2}>
                        Feedback: {item.rejection_reason}
                      </Text>
                    ) : null}
                    <View style={styles.metaRow}>
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>
                        {item.image_count} photo{item.image_count === 1 ? "" : "s"}
                      </Text>
                      {item.status === "DRAFT" ? (
                        <Pressable onPress={() => handleDeleteServerDraft(item)}>
                          <Text style={{ fontSize: 11, fontWeight: "700", color: colors.danger }}>
                            Delete Draft
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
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
  searchInput: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14 },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6 },
  banner: { marginHorizontal: 14, padding: 10, borderRadius: 10, borderWidth: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 14, gap: 12, paddingBottom: 32 },
  localHeading: { fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5 },
  localActions: { flexDirection: "row", gap: 18, marginTop: 12 },
  cardRow: { flexDirection: "row", gap: 12 },
  thumb: { width: 64, height: 64, borderRadius: 14 },
  thumbFallback: { width: 64, height: 64, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  code: { fontSize: 10, fontFamily: "monospace" },
  itemTitle: { fontSize: 16, fontWeight: "700", marginTop: 2 },
  sci: { fontSize: 12, fontStyle: "italic" },
  metaRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
});
