import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useAuth } from "@/auth/AuthContext";
import { fetchAdminBackups, fetchAdminMaintenance, patchAdminMaintenance } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";

/** Format an ISO UTC string into "YYYY-MM-DD HH:mm" in IST (UTC+05:30). */
function isoToIstInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const istMs = d.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 16).replace("T", " ");
}

/** Parse "YYYY-MM-DD HH:mm" (or with T) as IST (+05:30) and return UTC ISO string. */
function istInputToIso(val: string): string | null {
  const clean = val.trim().replace(" ", "T");
  if (!clean) return null;
  const withSec = clean.length === 16 ? `${clean}:00` : clean;
  const d = new Date(`${withSec}+05:30`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

const PRESETS = [
  { label: "30m", mins: 30 },
  { label: "1h", mins: 60 },
  { label: "2h", mins: 120 },
  { label: "6h", mins: 360 },
  { label: "24h", mins: 1440 },
];

export default function AdminMaintenanceScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [webEnabled, setWebEnabled] = useState(false);
  const [portalEnabled, setPortalEnabled] = useState(false);
  const [mobileEnabled, setMobileEnabled] = useState(false);
  const [blockAccess, setBlockAccess] = useState(false);
  const [message, setMessage] = useState("");
  const [startIst, setStartIst] = useState("");
  const [endIst, setEndIst] = useState("");
  const [windowStatus, setWindowStatus] = useState<string>("INACTIVE");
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
      setPortalEnabled(Boolean(m.data.portal_enabled));
      setMobileEnabled(Boolean(m.data.mobile_enabled));
      setBlockAccess(Boolean(m.data.block_access));
      setMessage(m.data.message ?? "");
      setStartIst(isoToIstInput(m.data.scheduled_start_at));
      setEndIst(isoToIstInput(m.data.scheduled_end_at));
      setWindowStatus(m.data.window_status ?? "INACTIVE");
      setBackups(b.data);
    } finally {
      setLoading(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyPreset = (mins: number) => {
    const now = new Date();
    const end = new Date(now.getTime() + mins * 60_000);
    setStartIst(isoToIstInput(now.toISOString()));
    setEndIst(isoToIstInput(end.toISOString()));
  };

  const save = async (clearSchedule = false) => {
    if (!session?.access_token) return;
    const startIso = clearSchedule ? null : istInputToIso(startIst);
    const endIso = clearSchedule ? null : istInputToIso(endIst);
    if (!clearSchedule && startIst.trim() && !startIso) {
      Alert.alert("Invalid Start Time", "Use IST format YYYY-MM-DD HH:mm (e.g. 2026-12-27 14:00).");
      return;
    }
    if (!clearSchedule && endIst.trim() && !endIso) {
      Alert.alert("Invalid End Time", "Use IST format YYYY-MM-DD HH:mm.");
      return;
    }
    setSaving(true);
    try {
      await patchAdminMaintenance(session.access_token, {
        web_enabled: webEnabled,
        portal_enabled: portalEnabled,
        mobile_enabled: mobileEnabled,
        block_access: blockAccess,
        message: message.trim() || undefined,
        scheduled_start_at: startIso,
        scheduled_end_at: endIso,
        clear_schedule: clearSchedule,
      });
      if (clearSchedule) {
        setStartIst("");
        setEndIst("");
      }
      Alert.alert("Saved", "Maintenance mode configuration updated (IST) and logged.");
      await load();
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const bringBackOnline = async () => {
    if (!session?.access_token) return;
    setSaving(true);
    try {
      await patchAdminMaintenance(session.access_token, {
        web_enabled: false,
        portal_enabled: false,
        mobile_enabled: false,
        block_access: false,
        clear_schedule: true,
      });
      setStartIst("");
      setEndIst("");
      Alert.alert("Online", "All platforms are back online immediately.");
      await load();
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to restore.");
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
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <BotanicalCard>
        <View style={styles.row}>
          <Text style={[styles.title, { color: colors.textPrimary, marginBottom: 0 }]}>
            Maintenance Mode
          </Text>
          <Text style={{ fontSize: 10, fontFamily: "monospace", color: colors.accent }}>
            {windowStatus}
          </Text>
        </View>

        <View style={[styles.row, { marginTop: 12 }]}>
          <Text style={{ color: colors.textPrimary, fontSize: 14 }}>Public Website Banner</Text>
          <Switch value={webEnabled} onValueChange={setWebEnabled} />
        </View>
        <View style={styles.row}>
          <Text style={{ color: colors.textPrimary, fontSize: 14 }}>Web Portal Banner</Text>
          <Switch value={portalEnabled} onValueChange={setPortalEnabled} />
        </View>
        <View style={styles.row}>
          <Text style={{ color: colors.textPrimary, fontSize: 14 }}>Android App Banner</Text>
          <Switch value={mobileEnabled} onValueChange={setMobileEnabled} />
        </View>
        <View style={[styles.row, { backgroundColor: "rgba(239,68,68,0.1)", padding: 10, borderRadius: 12 }]}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={{ color: colors.danger, fontSize: 13, fontWeight: "700" }}>
              Full Shutdown (Block Access)
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 10, marginTop: 2 }}>
              Locks out visitors, students &amp; teachers during ACTIVE window (503 + countdown). Super Admin stays unlocked.
            </Text>
          </View>
          <Switch value={blockAccess} onValueChange={setBlockAccess} />
        </View>

        <Text style={[styles.label, { color: colors.textSecondary }]}>
          Quick Duration (IST · Asia/Kolkata)
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
          {PRESETS.map((p) => (
            <Pressable
              key={p.label}
              onPress={() => applyPreset(p.mins)}
              style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.background }]}
            >
              <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textPrimary }}>
                +{p.label}
              </Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => void save(true)}
            style={[styles.chip, { borderColor: colors.danger }]}
          >
            <Text style={{ fontSize: 11, fontWeight: "700", color: colors.danger }}>Clear</Text>
          </Pressable>
        </View>

        <Text style={[styles.label, { color: colors.textSecondary }]}>
          Start Time (IST: YYYY-MM-DD HH:mm)
        </Text>
        <TextInput
          value={startIst}
          onChangeText={setStartIst}
          placeholder="2026-12-27 09:00"
          placeholderTextColor={colors.textMuted}
          style={[styles.singleInput, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
        />

        <Text style={[styles.label, { color: colors.textSecondary }]}>
          End Time (IST: YYYY-MM-DD HH:mm)
        </Text>
        <TextInput
          value={endIst}
          onChangeText={setEndIst}
          placeholder="2026-12-27 11:00"
          placeholderTextColor={colors.textMuted}
          style={[styles.singleInput, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
        />

        <TextInput
          value={message}
          onChangeText={setMessage}
          placeholder="Maintenance message shown across Website, Portal & App..."
          placeholderTextColor={colors.textMuted}
          multiline
          style={[
            styles.input,
            { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background },
          ]}
        />
        <AnimatedButton title="Save Maintenance Settings" loading={saving} onPress={() => void save(false)} />
        {(webEnabled || portalEnabled || mobileEnabled || blockAccess) ? (
          <AnimatedButton
            title="Bring Back Online Now"
            variant="outline"
            loading={saving}
            onPress={() => void bringBackOnline()}
            style={{ marginTop: 8 }}
          />
        ) : null}
      </BotanicalCard>

      <BotanicalCard style={{ marginTop: 14 }}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Backup History</Text>
        {backups.length === 0 ? (
          <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 6 }}>
            No backup records yet. Automated backups follow docs/BACKUP_AND_RECOVERY.md.
          </Text>
        ) : (
          backups.map((b) => (
            <View
              key={b.id}
              style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 8 }}
            >
              <Text style={{ fontSize: 13, fontWeight: "700", color: colors.textPrimary }}>
                {b.backup_type} · {b.status}
              </Text>
              {b.notes ? (
                <Text style={{ fontSize: 11, color: colors.textSecondary }}>{b.notes}</Text>
              ) : null}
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
  label: { fontSize: 11, fontWeight: "700", marginBottom: 4, marginTop: 4 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  singleInput: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13, marginBottom: 8 },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 72, marginBottom: 12, textAlignVertical: "top" },
});
