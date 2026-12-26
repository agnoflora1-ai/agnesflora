import React, { useState } from "react";
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { PLATFORM_IDENTITY } from "@agnesflora/constants";
import type { NotificationPreferences, ThemePreference } from "@agnesflora/shared-types";
import { ENV } from "@/config/env";
import { useAuth } from "@/auth/AuthContext";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { RoleBadge } from "@/components/UIElements";

export function ProfileScreenView({ changePasswordHref }: { changePasswordHref: string }) {
  const {
    profile,
    updateInfo,
    checkForUpdates,
    saveProfilePreferences,
    signOut,
  } = useAuth();
  const { preference, colors, setPreference } = useAppTheme();
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null);

  const notifPrefs: NotificationPreferences = profile?.notification_preferences ?? {
    push_enabled: true,
    submission_updates: true,
    app_updates: true,
    announcements: true,
  };

  const handleThemeSelect = async (next: ThemePreference) => {
    await setPreference(next);
    const res = await saveProfilePreferences({ theme_preference: next });
    setPrefsMsg(res.ok ? `Theme set to ${next}.` : res.error ?? null);
  };

  const handleNotifToggle = async (key: keyof NotificationPreferences, value: boolean) => {
    const nextPrefs: NotificationPreferences = { ...notifPrefs, [key]: value };
    const res = await saveProfilePreferences({ notification_preferences: nextPrefs });
    setPrefsMsg(res.ok ? "Notification preferences saved." : res.error ?? null);
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateMsg(null);
    const info = await checkForUpdates();
    setCheckingUpdate(false);
    if (!info) {
      setUpdateMsg("Could not reach update service right now.");
      return;
    }
    if (info.update_available && info.latest_release) {
      setUpdateMsg(
        `Update available: v${info.latest_release.version_name} (code ${info.latest_release.version_code})${info.is_mandatory ? " · Mandatory" : ""}`
      );
    } else {
      setUpdateMsg(`Up to date on "${info.channel}" (code ${ENV.androidVersionCode}).`);
    }
  };

  const initials = (profile?.full_name ?? "AF")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
    >
      {/* Server-Authoritative Identity */}
      <BotanicalCard>
        <View style={styles.identityRow}>
          {profile?.avatar_url ? (
            <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatarFallback, { backgroundColor: colors.accent }]}>
              <Text style={[styles.avatarText, { color: colors.accentForeground }]}>{initials}</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: colors.textPrimary }]}>{profile?.full_name}</Text>
            <Text style={[styles.email, { color: colors.textSecondary }]}>{profile?.email}</Text>
            <View style={{ marginTop: 8 }}>
              {profile ? <RoleBadge role={profile.role} /> : null}
            </View>
          </View>
        </View>

        <View style={[styles.metaGrid, { borderTopColor: colors.border }]}>
          <Text style={[styles.metaLine, { color: colors.textMuted }]}>
            User ID: <Text style={{ color: colors.textPrimary }}>{profile?.user_id}</Text>
          </Text>
          <Text style={[styles.metaLine, { color: colors.textMuted }]}>
            Department:{" "}
            <Text style={{ color: colors.textPrimary }}>
              {profile?.department_code ?? "Not assigned"}
            </Text>
          </Text>
          {profile?.academic_year ? (
            <Text style={[styles.metaLine, { color: colors.textMuted }]}>
              Academic Year: <Text style={{ color: colors.textPrimary }}>{profile.academic_year}</Text>
            </Text>
          ) : null}
          {profile?.designation ? (
            <Text style={[styles.metaLine, { color: colors.textMuted }]}>
              Designation: <Text style={{ color: colors.textPrimary }}>{profile.designation}</Text>
            </Text>
          ) : null}
          <Text style={[styles.readOnlyNote, { color: colors.textMuted }]}>
            Role and department permissions are server-controlled and cannot be edited here.
          </Text>
        </View>
      </BotanicalCard>

      {/* Theme Preferences */}
      <BotanicalCard style={styles.section} delay={60}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Appearance</Text>
        <View style={styles.themeRow}>
          {(["system", "light", "dark"] as ThemePreference[]).map((opt) => {
            const active = preference === opt;
            return (
              <Pressable
                key={opt}
                onPress={() => void handleThemeSelect(opt)}
                style={[
                  styles.themeChip,
                  {
                    borderColor: active ? colors.accent : colors.border,
                    backgroundColor: active ? colors.accent : "transparent",
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "600",
                    textTransform: "capitalize",
                    color: active ? colors.accentForeground : colors.textPrimary,
                  }}
                >
                  {opt}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </BotanicalCard>

      {/* Notification Preferences */}
      <BotanicalCard style={styles.section} delay={90}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          Notification Preferences
        </Text>
        {(
          [
            ["push_enabled", "Enable Notifications"],
            ["submission_updates", "Submission Status Updates"],
            ["app_updates", "Android APK Update Alerts"],
            ["announcements", "Department Announcements"],
          ] as Array<[keyof NotificationPreferences, string]>
        ).map(([key, label]) => (
          <View key={key} style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: colors.textSecondary }]}>{label}</Text>
            <Switch
              value={notifPrefs[key]}
              onValueChange={(v) => void handleNotifToggle(key, v)}
              trackColor={{ false: colors.border, true: colors.accent }}
            />
          </View>
        ))}
        {prefsMsg ? <Text style={[styles.note, { color: colors.textMuted }]}>{prefsMsg}</Text> : null}
      </BotanicalCard>

      {/* App Version & Update Handoff */}
      <BotanicalCard style={styles.section} delay={120}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Application Updates</Text>
        <Text style={[styles.note, { color: colors.textSecondary }]}>
          {PLATFORM_IDENTITY.androidApplicationId} · v{ENV.versionName} (code {ENV.androidVersionCode})
        </Text>
        <AnimatedButton
          title="Check for APK Update"
          variant="outline"
          loading={checkingUpdate}
          onPress={() => void handleCheckUpdate()}
          style={{ marginTop: 12 }}
        />
        {updateMsg ? <Text style={[styles.note, { color: colors.textMuted }]}>{updateMsg}</Text> : null}

        {updateInfo?.update_available && updateInfo.latest_release && (
          <View style={[styles.updateBox, { borderColor: updateInfo.is_mandatory ? colors.danger : colors.accent }]}>
            <Text style={[styles.updateTitle, { color: colors.textPrimary }]}>
              v{updateInfo.latest_release.version_name} (code {updateInfo.latest_release.version_code})
              {updateInfo.is_mandatory ? " — Mandatory" : ""}
            </Text>
            <Text style={[styles.note, { color: colors.textSecondary }]}>
              Min Supported Code: {updateInfo.latest_release.min_supported_version_code}
            </Text>
            {updateInfo.latest_release.release_notes ? (
              <Text style={[styles.note, { color: colors.textSecondary }]}>
                {updateInfo.latest_release.release_notes}
              </Text>
            ) : null}
            <Text style={[styles.checksum, { color: colors.textMuted }]} numberOfLines={2}>
              SHA-256: {updateInfo.latest_release.sha256_checksum}
            </Text>
            {updateInfo.download_url ? (
              <AnimatedButton
                title="Download & Install APK"
                onPress={() => void Linking.openURL(updateInfo.download_url!)}
                style={{ marginTop: 10 }}
              />
            ) : null}
          </View>
        )}
      </BotanicalCard>

      {/* Account Actions */}
      <BotanicalCard style={styles.section} delay={150}>
        <Pressable
          onPress={() => router.push(changePasswordHref as never)}
          style={styles.actionRow}
        >
          <Ionicons name="key-outline" size={18} color={colors.accent} />
          <Text style={[styles.actionLabel, { color: colors.textPrimary }]}>Change Password</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </Pressable>
      </BotanicalCard>

      <AnimatedButton
        title="Sign Out Securely"
        variant="danger"
        onPress={async () => {
          await signOut();
          router.replace("/(auth)/sign-in");
        }}
        style={{ marginTop: 14, marginBottom: 28 }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16 },
  section: { marginTop: 14 },
  identityRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 64, height: 64, borderRadius: 22 },
  avatarFallback: { width: 64, height: 64, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 22, fontWeight: "700" },
  name: { fontSize: 20, fontWeight: "700" },
  email: { fontSize: 13, marginTop: 2 },
  metaGrid: { borderTopWidth: 1, marginTop: 14, paddingTop: 12, gap: 6 },
  metaLine: { fontSize: 12 },
  readOnlyNote: { fontSize: 11, fontStyle: "italic", marginTop: 4 },
  sectionTitle: { fontSize: 16, fontWeight: "700", marginBottom: 10 },
  themeRow: { flexDirection: "row", gap: 8 },
  themeChip: { flex: 1, borderWidth: 1, borderRadius: 12, paddingVertical: 10, alignItems: "center" },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6 },
  switchLabel: { fontSize: 14 },
  note: { fontSize: 12, lineHeight: 17, marginTop: 6 },
  updateBox: { marginTop: 12, borderWidth: 1, borderRadius: 12, padding: 12 },
  updateTitle: { fontSize: 14, fontWeight: "700" },
  checksum: { fontSize: 10, marginTop: 6, fontFamily: "monospace" },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  actionLabel: { flex: 1, fontSize: 15, fontWeight: "600" },
});
