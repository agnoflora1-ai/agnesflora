import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import type { NotificationItem } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import { fetchNotifications, markNotificationRead } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { EmptyState } from "@/components/UIElements";

export function NotificationsScreenView() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session?.access_token) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetchNotifications(session.access_token);
      setItems(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load notifications.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleMarkRead = async (id: string) => {
    if (!session?.access_token) return;
    try {
      await markNotificationRead(session.access_token, id);
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    } catch {
      // Non-fatal UI error.
    }
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {error ? (
        <View style={[styles.banner, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>{error}</Text>
        </View>
      ) : null}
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
              icon="notifications-outline"
              title="No Notifications Yet"
              description="Submission status updates, review notices, and APK release alerts will appear here."
            />
          </BotanicalCard>
        }
        renderItem={({ item, index }) => (
          <Pressable onPress={() => void (!item.is_read && handleMarkRead(item.id))}>
            <BotanicalCard
              delay={index * 35}
              style={{
                borderLeftWidth: item.is_read ? 1 : 4,
                borderLeftColor: item.is_read ? colors.border : colors.accent,
              }}
            >
              <Text style={[styles.type, { color: colors.accent }]}>{item.type}</Text>
              <Text style={[styles.title, { color: colors.textPrimary }]}>{item.title}</Text>
              <Text style={[styles.body, { color: colors.textSecondary }]}>{item.body}</Text>
            </BotanicalCard>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  banner: { margin: 16, marginBottom: 0, padding: 12, borderRadius: 12, borderWidth: 1 },
  list: { padding: 16, gap: 12 },
  type: { fontSize: 10, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6 },
  title: { fontSize: 16, fontWeight: "700", marginTop: 4 },
  body: { fontSize: 13, lineHeight: 19, marginTop: 4 },
});
