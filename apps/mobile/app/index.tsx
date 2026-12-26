import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import { PLATFORM_IDENTITY } from "@agnesflora/constants";
import { useAuth } from "@/auth/AuthContext";
import { useAppTheme } from "@/theme/ThemeContext";
import { AnimatedButton } from "@/components/AnimatedButton";

/**
 * Startup Gate:
 * Splash -> SQLite Init -> Session Verification -> Backend Role Resolution -> Role Group
 */
export default function EntryGate() {
  const { status, session, profile, authError, refreshProfile, signOut } = useAuth();
  const { colors } = useAppTheme();

  if (status === "INITIALIZING") {
    return (
      <View style={[styles.center, { backgroundColor: "#0D3B2E" }]}>
        <View style={styles.logoWrap}>
          <Ionicons name="leaf" size={34} color="#F8F6F0" />
        </View>
        <Text style={styles.brand}>{PLATFORM_IDENTITY.name}</Text>
        <Text style={styles.sub}>Verifying session &amp; institutional access…</Text>
        <ActivityIndicator size="small" color="#C9DACF" style={{ marginTop: 22 }} />
      </View>
    );
  }

  if (status === "SUSPENDED") {
    return <Redirect href="/(auth)/account-suspended" />;
  }

  if (status === "ERROR") {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: 28 }]}>
        <Ionicons name="cloud-offline-outline" size={40} color={colors.warning} />
        <Text style={[styles.errTitle, { color: colors.textPrimary }]}>
          Verification Unavailable
        </Text>
        <Text style={[styles.errBody, { color: colors.textSecondary }]}>
          {authError ?? "Could not reach the AgnesFlora backend to verify your role."}
        </Text>
        <AnimatedButton
          title="Retry Verification"
          onPress={() => void refreshProfile()}
          style={{ width: "100%", marginTop: 20 }}
        />
        <AnimatedButton
          title="Sign Out"
          variant="outline"
          onPress={() => void signOut()}
          style={{ width: "100%", marginTop: 10 }}
        />
      </View>
    );
  }

  if (status === "AUTHENTICATED" && session && profile) {
    if (profile.role === "SUPER_ADMIN") return <Redirect href="/(admin)" />;
    if (profile.role === "TEACHER") return <Redirect href="/(teacher)" />;
    return <Redirect href="/(student)" />;
  }

  return <Redirect href="/(auth)/sign-in" />;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  logoWrap: {
    width: 72,
    height: 72,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: "rgba(201,218,207,0.35)",
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  brand: { color: "#F8F6F0", fontSize: 32, fontWeight: "700", marginTop: 16, letterSpacing: -0.4 },
  sub: { color: "#C9DACF", fontSize: 13, marginTop: 6 },
  errTitle: { fontSize: 22, fontWeight: "700", marginTop: 14 },
  errBody: { fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 8 },
});
