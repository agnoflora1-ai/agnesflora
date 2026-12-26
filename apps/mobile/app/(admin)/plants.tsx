import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import type { TeacherPlantSummary } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import { adminArchiveOrRestorePlant, fetchAdminPlants } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { StatusPill } from "@/components/StatusPill";
import { EmptyState } from "@/components/UIElements";

export default function AdminPlantsScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [plants, setPlants] = useState<TeacherPlantSummary[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!session?.access_token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await fetchAdminPlants(session.access_token, {
        search: search.trim() || undefined,
      });
      setPlants(res.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search, session?.access_token]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => clearTimeout(t);
  }, [load]);

  const toggleArchive = (item: TeacherPlantSummary) => {
    if (!session?.access_token) return;
    const isArchived = item.approval_status === "ARCHIVED";
    const action = isArchived ? "restore" : "archive";
    Alert.alert(
      `${isArchived ? "Restore" : "Archive"} Plant?`,
      `Soft-${action} "${item.common_name}" (${item.accession_code})? Historical data is preserved.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: isArchived ? "Restore" : "Archive",
          onPress: async () => {
            try {
              await adminArchiveOrRestorePlant(session.access_token!, item.id, action);
              await load();
            } catch (err) {
              Alert.alert("Error", err instanceof Error ? err.message : "Operation failed.");
            }
          },
        },
      ]
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={styles.top}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search all plants by name or ID..."
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { borderColor: colors.border, backgroundColor: colors.surface, color: colors.textPrimary }]}
        />
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={colors.accent} /></View>
      ) : (
        <FlatList
          data={plants}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
          ListEmptyComponent={
            <BotanicalCard>
              <EmptyState icon="leaf-outline" title="No Plants Recorded" description="Approved and archived campus plants appear here." />
            </BotanicalCard>
          }
          renderItem={({ item }) => (
            <BotanicalCard>
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 10, fontFamily: "monospace", color: colors.textMuted }}>
                  {item.accession_code}
                </Text>
                <StatusPill status={item.approval_status as never} />
              </View>
              <Text style={{ fontSize: 17, fontWeight: "700", color: colors.textPrimary, marginTop: 4 }}>
                {item.common_name}
              </Text>
              <Text style={{ fontSize: 12, fontStyle: "italic", color: colors.textSecondary }}>
                {item.scientific_name}
              </Text>
              <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                {item.approval_status === "APPROVED" || item.approval_status === "ARCHIVED" ? (
                  <AnimatedButton
                    title="QR & Label"
                    variant="outline"
                    onPress={() =>
                      router.push(`/(admin)/qr/${encodeURIComponent(item.id)}` as never)
                    }
                    style={{ flex: 1, paddingVertical: 10 }}
                  />
                ) : null}
                <AnimatedButton
                  title={item.approval_status === "ARCHIVED" ? "Restore Plant" : "Archive Plant"}
                  variant={item.approval_status === "ARCHIVED" ? "outline" : "danger"}
                  onPress={() => toggleArchive(item)}
                  style={{ flex: 1, paddingVertical: 10 }}
                />
              </View>
            </BotanicalCard>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { padding: 14, paddingBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 14, gap: 12, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
});
