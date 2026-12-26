import React, { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from "react-native";
import type { PublicPlantSummary } from "@agnesflora/shared-types";
import { PLANT_CATEGORY_LABELS } from "@agnesflora/constants";
import { fetchPlantsCatalog } from "@/lib/api";
import { cacheApprovedPlants, readCachedPlants } from "@/lib/sqlite";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { EmptyState } from "@/components/UIElements";

export function PlantsCatalogView({
  emptyTitle = "No Approved Flora Yet",
  emptyDescription = "Verified campus plants synced from FastAPI and Supabase PostgreSQL will appear here.",
}: {
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  const { colors } = useAppTheme();
  const [plants, setPlants] = useState<PublicPlantSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetchPlantsCatalog();
        if (!active) return;
        setPlants(res.data);
        setStatusMessage(null);
        await cacheApprovedPlants(res.data);
      } catch (err) {
        if (!active) return;
        const cached = await readCachedPlants();
        setPlants(cached);
        setStatusMessage(
          cached.length > 0
            ? "Offline mode: showing cached campus plants from SQLite."
            : err instanceof Error
              ? err.message
              : "Backend API not reachable."
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {statusMessage ? (
        <View style={[styles.banner, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>{statusMessage}</Text>
        </View>
      ) : null}
      <FlatList
        data={plants}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <BotanicalCard>
            <EmptyState icon="leaf-outline" title={emptyTitle} description={emptyDescription} />
          </BotanicalCard>
        }
        renderItem={({ item, index }) => (
          <BotanicalCard delay={index * 35}>
            <Text style={[styles.meta, { color: colors.accent }]}>
              {PLANT_CATEGORY_LABELS[item.category]} · {item.accession_code}
            </Text>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{item.common_name}</Text>
            <Text style={[styles.scientific, { color: colors.textSecondary }]}>
              {item.scientific_name}
            </Text>
          </BotanicalCard>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  banner: { margin: 16, marginBottom: 0, padding: 12, borderRadius: 12, borderWidth: 1 },
  list: { padding: 16, gap: 12 },
  meta: { fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5 },
  title: { fontSize: 19, fontWeight: "700", marginTop: 4 },
  scientific: { fontSize: 14, fontStyle: "italic", marginTop: 2 },
});
