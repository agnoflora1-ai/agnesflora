import React, { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import Constants from "expo-constants";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/auth/AuthContext";

interface SystemStatus {
  mobile_maintenance?: boolean;
  block_access?: boolean;
  window_status?: "INACTIVE" | "SCHEDULED" | "ACTIVE" | "ENDED";
  duration_minutes?: number | null;
  message?: string | null;
  scheduled_start_at?: string | null;
  scheduled_end_at?: string | null;
}

function getApiBaseUrl(): string {
  const extra = (Constants.expoConfig?.extra ?? {}) as { apiBaseUrl?: string };
  return (extra.apiBaseUrl || process.env.EXPO_PUBLIC_API_BASE_URL || "").replace(/\/$/, "");
}

function formatDuration(mins?: number | null): string | null {
  if (!mins || mins <= 0) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function formatCountdown(targetIso?: string | null, nowMs?: number): string | null {
  if (!targetIso || !nowMs) return null;
  const target = new Date(targetIso).getTime();
  if (Number.isNaN(target)) return null;
  const diffSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  if (diffSec === 0) return "00:00:00";
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function MaintenanceBanner() {
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const isSuperAdmin = profile?.role === "SUPER_ADMIN";
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [bypassForSignIn, setBypassForSignIn] = useState(false);

  const load = () => {
    const base = getApiBaseUrl();
    if (!base) return;
    fetch(`${base}/api/v1/public/system-status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data) setStatus(json.data as SystemStatus);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, []);

  const isHardShutdown =
    Boolean(status?.mobile_maintenance) &&
    Boolean(status?.block_access) &&
    status?.window_status === "ACTIVE";

  useEffect(() => {
    if (!isHardShutdown || isSuperAdmin) return;
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [isHardShutdown, isSuperAdmin]);

  if (!status?.mobile_maintenance) return null;
  if (status.window_status === "ENDED" || status.window_status === "INACTIVE") return null;

  const isScheduled = status.window_status === "SCHEDULED";
  const fmtIst = (iso?: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return (
      d.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }) + " IST"
    );
  };
  const from = fmtIst(status.scheduled_start_at);
  const to = fmtIst(status.scheduled_end_at);
  const dur = formatDuration(status.duration_minutes);
  const countdown = formatCountdown(status.scheduled_end_at, nowMs);

  // Super Admin is never locked out
  if (isHardShutdown && isSuperAdmin) {
    return (
      <View
        style={[
          styles.container,
          {
            paddingTop: Math.max(8, insets.top),
            backgroundColor: "#450A0A",
            borderBottomColor: "#DC2626",
          },
        ]}
      >
        <Text style={[styles.title, { color: "#FEE2E2" }]}>
          Full Shutdown ACTIVE — Super Admin Bypass
        </Text>
        {to ? <Text style={[styles.time, { color: "#FECACA" }]}>Until {to}</Text> : null}
      </View>
    );
  }

  // Full-screen Hard Shutdown Modal for Students, Teachers, and signed-out users
  if (isHardShutdown && !bypassForSignIn) {
    return (
      <Modal visible animationType="fade" statusBarTranslucent>
        <View style={styles.lockout}>
          <View style={styles.lockoutCard}>
            <Text style={styles.lockoutPill}>TEMPORARILY OFFLINE</Text>
            <Text style={styles.lockoutTitle}>AgnesFlora Maintenance</Text>
            <Text style={styles.lockoutBody}>
              {status.message ||
                "AgnesFlora is temporarily offline for scheduled maintenance. Please check back shortly."}
            </Text>

            {countdown ? (
              <View style={styles.countdownBox}>
                <Text style={styles.countdownLabel}>ESTIMATED TIME REMAINING</Text>
                <Text style={styles.countdownValue}>{countdown}</Text>
              </View>
            ) : null}

            {(from || to) ? (
              <Text style={styles.lockoutTime}>
                {from && to ? `${from} → ${to}` : to ? `Expected back: ${to}` : `Started: ${from}`}
                {dur ? ` (${dur})` : ""}
              </Text>
            ) : null}

            <Pressable style={styles.retryBtn} onPress={load}>
              <Text style={styles.retryText}>Check Again</Text>
            </Pressable>

            {!profile ? (
              <Pressable onPress={() => setBypassForSignIn(true)} style={{ marginTop: 14 }}>
                <Text style={styles.adminLink}>Super Admin emergency sign-in</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: Math.max(8, insets.top),
          backgroundColor: isScheduled ? "#FEF3C7" : "#FEE2E2",
          borderBottomColor: isScheduled ? "#F59E0B" : "#EF4444",
        },
      ]}
    >
      <Text style={[styles.title, { color: isScheduled ? "#78350F" : "#7F1D1D" }]}>
        {isScheduled ? "Scheduled Maintenance" : "Maintenance in Progress"}
      </Text>
      <Text style={[styles.body, { color: isScheduled ? "#92400E" : "#991B1B" }]}>
        {status.message || "AgnesFlora is undergoing scheduled maintenance."}
      </Text>
      {(from || to) && (
        <Text style={[styles.time, { color: isScheduled ? "#78350F" : "#7F1D1D" }]}>
          {from && to ? `${from} → ${to}` : from ? `From ${from}` : `Until ${to}`}
          {dur ? ` (${dur})` : ""}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: 1,
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  title: { fontSize: 12, fontWeight: "700", textAlign: "center" },
  body: { fontSize: 11, textAlign: "center", marginTop: 2 },
  time: { fontSize: 10, fontWeight: "600", textAlign: "center", marginTop: 2 },
  lockout: {
    flex: 1,
    backgroundColor: "#0D3B2E",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  lockoutCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: "#0A2E24",
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(184,151,78,0.45)",
    padding: 26,
    alignItems: "center",
  },
  lockoutPill: {
    backgroundColor: "rgba(239,68,68,0.22)",
    color: "#FECACA",
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.8,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    overflow: "hidden",
  },
  lockoutTitle: {
    color: "#F8F6F0",
    fontSize: 28,
    fontWeight: "700",
    marginTop: 16,
    textAlign: "center",
  },
  lockoutBody: {
    color: "#D8E5DD",
    fontSize: 13,
    lineHeight: 20,
    marginTop: 10,
    textAlign: "center",
  },
  countdownBox: {
    marginTop: 20,
    width: "100%",
    backgroundColor: "rgba(0,0,0,0.25)",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(184,151,78,0.3)",
    padding: 14,
    alignItems: "center",
  },
  countdownLabel: {
    color: "#B8974E",
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.6,
  },
  countdownValue: {
    color: "#FFFFFF",
    fontSize: 32,
    fontWeight: "700",
    fontFamily: "monospace",
    marginTop: 4,
  },
  lockoutTime: {
    color: "#C4D6CC",
    fontSize: 11,
    marginTop: 14,
    textAlign: "center",
  },
  retryBtn: {
    marginTop: 22,
    backgroundColor: "#B8974E",
    paddingHorizontal: 26,
    paddingVertical: 12,
    borderRadius: 999,
  },
  retryText: { color: "#0D3B2E", fontSize: 14, fontWeight: "700" },
  adminLink: { color: "#C4D6CC", fontSize: 11, textDecorationLine: "underline" },
});
