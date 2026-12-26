import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAuth } from "@/auth/AuthContext";
import {
  acknowledgeAdminAlert,
  fetchAdminSecurityAlerts,
  fetchAdminSecurityEvents,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { EmptyState } from "@/components/UIElements";

export default function AdminSecurityCentreScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [events, setEvents] = useState<
    Array<{ id: string; event_type: string; severity: string; outcome: string; created_at: string }>
  >([]);
  const [alerts, setAlerts] = useState<
    Array<{ id: string; severity: string; title: string; message: string; status: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    try {
      const [ev, al] = await Promise.all([
        fetchAdminSecurityEvents(session.access_token),
        fetchAdminSecurityAlerts(session.access_token),
      ]);
      setEvents(ev.data);
      setAlerts(al.data);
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
      <Text style={[styles.heading, { color: colors.textPrimary }]}>System Alerts ({alerts.length})</Text>
      {alerts.length === 0 ? (
        <BotanicalCard>
          <EmptyState icon="shield-checkmark-outline" title="No Open Alerts" description="No critical system or security alerts recorded." />
        </BotanicalCard>
      ) : (
        alerts.map((a) => (
          <BotanicalCard key={a.id} style={{ marginBottom: 10 }}>
            <Text style={{ fontSize: 10, fontWeight: "700", color: colors.danger }}>
              {a.severity} · {a.status}
            </Text>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colors.textPrimary }}>{a.title}</Text>
            <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>{a.message}</Text>
            {a.status === "OPEN" ? (
              <AnimatedButton
                title="Acknowledge"
                variant="outline"
                onPress={async () => {
                  if (!session?.access_token) return;
                  await acknowledgeAdminAlert(session.access_token, a.id);
                  await load();
                }}
                style={{ marginTop: 8, paddingVertical: 8 }}
              />
            ) : null}
          </BotanicalCard>
        ))
      )}

      <Text style={[styles.heading, { color: colors.textPrimary, marginTop: 18 }]}>
        Security Events (Append-Only)
      </Text>
      {events.length === 0 ? (
        <BotanicalCard>
          <EmptyState icon="document-lock-outline" title="No Events Logged" description="Security actions appear here automatically." />
        </BotanicalCard>
      ) : (
        events.map((ev) => (
          <BotanicalCard key={ev.id} style={{ marginBottom: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: colors.textPrimary }}>
              {ev.event_type} ({ev.outcome})
            </Text>
            <Text style={{ fontSize: 11, color: colors.textMuted }}>
              {ev.severity} · {ev.created_at}
            </Text>
          </BotanicalCard>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 36 },
  heading: { fontSize: 17, fontWeight: "700", marginBottom: 10 },
});
