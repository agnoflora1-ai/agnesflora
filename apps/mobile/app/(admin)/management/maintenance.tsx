import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { useAuth } from "@/auth/AuthContext";
import { fetchAdminBackups, fetchAdminMaintenance, patchAdminMaintenance } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";

export default function AdminMaintenanceScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [webEnabled, setWebEnabled] = useState(false);
  const [mobileEnabled, setMobileEnabled] = useState(false);
  const [message, setMessage] = useState("");
  const [backups, setBackups] = useState<
    Array<{ id: string; backup_type: string; status: string; notes?: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    try {
      const [m, b] = await Promise.all([
        fetchAdminMaintenance(session.access_token),
        fetchAdminBackups(session.access_token),
      ]);
      setWebEnabled(Boolean(m.data.web_enabled));
      setMobileEnabled(Boolean(m.data.mobile_enabled));
      setMessage(m.data.message ?? "");
      setBackups(b.data);
    } finally {
      setLoading(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    if (!session?.access_token) return;
    setSaving(true);
    try {
      await patchAdminMaintenance(session.access_token, {
        web_enabled: webEnabled,
        mobile_enabled: mobileEnabled,
        message: message.trim() || undefined,
      });
      Alert.alert("Saved", "Maintenance mode configuration updated and logged.");
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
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
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <BotanicalCard>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Maintenance Mode</Text>
        <View style={styles.row}>
          <Text style={{ color: colors.textPrimary, fontSize: 14 }}>Public Website Maintenance</Text>
          <Switch value={webEnabled} onValueChange={setWebEnabled} />
        </View>
        <View style={styles.row}>
          <Text style={{ color: colors.textPrimary, fontSize: 14 }}>Android App Maintenance</Text>
          <Switch value={mobileEnabled} onValueChange={setMobileEnabled} />
        </View>
        <TextInput
          value={message}
          onChangeText={setMessage}
          placeholder="Maintenance message shown to visitors & users..."
          placeholderTextColor={colors.textMuted}
          multiline
          style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
        />
        <AnimatedButton title="Save Maintenance Settings" loading={saving} onPress={() => void save()} />
      </BotanicalCard>

      <BotanicalCard style={{ marginTop: 14 }}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Backup History</Text>
        {backups.length === 0 ? (
          <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 6 }}>
            No backup records yet. Automated backups follow docs/BACKUP_AND_RECOVERY.md.
          </Text>
        ) : (
          backups.map((b) => (
            <View key={b.id} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: colors.textPrimary }}>
                {b.backup_type} · {b.status}
              </Text>
              {b.notes ? <Text style={{ fontSize: 11, color: colors.textSecondary }}>{b.notes}</Text> : null}
            </View>
          ))
        )}
      </BotanicalCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 36 },
  title: { fontSize: 17, fontWeight: "700", marginBottom: 10 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 72, marginBottom: 12, textAlignVertical: "top" },
});
