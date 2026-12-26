import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Constants from "expo-constants";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface SystemStatus {
  mobile_maintenance?: boolean;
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

export function MaintenanceBanner() {
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState<SystemStatus | null>(null);

  useEffect(() => {
    const base = getApiBaseUrl();
    if (!base) return;
    let mounted = true;
    const load = () => {
      fetch(`${base}/api/v1/public/system-status`)
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (mounted && json?.data) {
            setStatus(json.data as SystemStatus);
          }
        })
        .catch(() => undefined);
    };
    load();
    const id = setInterval(load, 60_000);
    return () => {
      mounted = false;
      clearInterval(id);
    };
  }, []);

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
  title: {
    fontSize: 12,
    fontWeight: "700",
    textAlign: "center",
  },
  body: {
    fontSize: 11,
    textAlign: "center",
    marginTop: 2,
  },
  time: {
    fontSize: 10,
    fontWeight: "600",
    textAlign: "center",
    marginTop: 2,
  },
});
