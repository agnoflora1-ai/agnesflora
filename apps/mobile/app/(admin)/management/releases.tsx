import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "@/auth/AuthContext";
import {
  createAdminReleaseDraft,
  fetchAdminReleases,
  publishAdminRelease,
  withdrawAdminRelease,
  type AdminReleaseItem,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { EmptyState } from "@/components/UIElements";

export default function AdminReleasesScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [releases, setReleases] = useState<AdminReleaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [open, setOpen] = useState(false);
  const [versionName, setVersionName] = useState("1.0.1");
  const [versionCode, setVersionCode] = useState("8");
  const [minCode, setMinCode] = useState("7");
  const [notes, setNotes] = useState("");
  const [mandatory, setMandatory] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    try {
      const res = await fetchAdminReleases(session.access_token);
      setReleases(res.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    if (!session?.access_token) return;
    setSaving(true);
    try {
      await createAdminReleaseDraft(session.access_token, {
        version_name: versionName.trim(),
        version_code: Number(versionCode) || 8,
        min_supported_version_code: Number(minCode) || 1,
        release_notes: notes.trim(),
        is_mandatory: mandatory,
      });
      setOpen(false);
      setNotes("");
      await load();
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Could not create release draft.");
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = (rel: AdminReleaseItem) => {
    if (!session?.access_token) return;
    Alert.alert(
      "Publish Release?",
      `Publish AgnesFlora v${rel.version_name} (code ${rel.version_code})? Only validated APKs signed with the permanent keystore are accepted.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Publish",
          onPress: async () => {
            try {
              await publishAdminRelease(session.access_token!, rel.id);
              await load();
            } catch (err) {
              Alert.alert("Publish Blocked", err instanceof Error ? err.message : "Failed.");
            }
          },
        },
      ]
    );
  };

  const handleWithdraw = (rel: AdminReleaseItem) => {
    if (!session?.access_token) return;
    Alert.alert("Withdraw Release?", `Immediately halt rollout of v${rel.version_name}?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Withdraw",
        style: "destructive",
        onPress: async () => {
          try {
            await withdrawAdminRelease(
              session.access_token!,
              rel.id,
              "Withdrawn by Super Admin from release console."
            );
            await load();
          } catch (err) {
            Alert.alert("Error", err instanceof Error ? err.message : "Withdraw failed.");
          }
        },
      },
    ]);
  };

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
      <BotanicalCard style={{ marginBottom: 12 }}>
        <Text style={{ fontSize: 12, color: colors.textSecondary }}>
          Permanent App ID: in.edu.stagnes.agnesflora · Never rotate signing keys between releases.
          Android prevents silent in-place downgrades; rollbacks require a new corrective build with
          a higher version code.
        </Text>
      </BotanicalCard>
      <AnimatedButton title="+ Create Draft Release" onPress={() => setOpen(true)} style={{ marginBottom: 14 }} />

      {releases.length === 0 ? (
        <BotanicalCard>
          <EmptyState
            icon="cloud-upload-outline"
            title="No APK Releases Recorded"
            description="Create a draft release here, then upload the signed APK artifact for validation."
          />
        </BotanicalCard>
      ) : (
        releases.map((rel) => (
          <BotanicalCard key={rel.id} style={{ marginBottom: 12 }}>
            <Text style={{ fontSize: 11, fontWeight: "700", color: colors.accent }}>
              {rel.status} · Validation: {rel.validation_status} · Rollout: {rel.rollout_percentage}%
            </Text>
            <Text style={{ fontSize: 20, fontWeight: "700", color: colors.textPrimary, marginTop: 4 }}>
              v{rel.version_name} (code {rel.version_code})
            </Text>
            {rel.is_mandatory ? (
              <Text style={{ fontSize: 11, fontWeight: "700", color: colors.danger }}>
                Mandatory Update
              </Text>
            ) : null}
            {rel.release_notes ? (
              <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 4 }}>
                {rel.release_notes}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
              {rel.status !== "PUBLISHED" && rel.status !== "REVOKED" ? (
                <AnimatedButton
                  title="Publish"
                  onPress={() => handlePublish(rel)}
                  style={{ flex: 1, paddingVertical: 8 }}
                />
              ) : null}
              {rel.status === "PUBLISHED" ? (
                <AnimatedButton
                  title="Withdraw"
                  variant="danger"
                  onPress={() => handleWithdraw(rel)}
                  style={{ flex: 1, paddingVertical: 8 }}
                />
              ) : null}
            </View>
          </BotanicalCard>
        ))
      )}

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
            <Text style={{ fontSize: 18, fontWeight: "700", color: colors.textPrimary }}>
              New Draft APK Release
            </Text>
            <TextInput
              value={versionName}
              onChangeText={setVersionName}
              placeholder="Version name (e.g., 1.0.1)"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
            />
            <TextInput
              value={versionCode}
              onChangeText={setVersionCode}
              keyboardType="number-pad"
              placeholder="Version code (integer)"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
            />
            <TextInput
              value={minCode}
              onChangeText={setMinCode}
              keyboardType="number-pad"
              placeholder="Minimum supported version code"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
            />
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Release notes..."
              placeholderTextColor={colors.textMuted}
              multiline
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, minHeight: 70 }]}
            />
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: colors.textPrimary, fontSize: 13 }}>Mandatory Update</Text>
              <Switch value={mandatory} onValueChange={setMandatory} />
            </View>
            <AnimatedButton title="Create Draft" loading={saving} onPress={() => void handleCreate()} />
            <AnimatedButton title="Cancel" variant="outline" onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 36 },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 10 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
});
