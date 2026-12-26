import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useAuth } from "@/auth/AuthContext";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";

export default function AccountSuspendedScreen() {
  const { authError, signOut } = useAuth();
  const { colors } = useAppTheme();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <BotanicalCard>
        <View style={styles.iconWrap}>
          <Ionicons name="ban-outline" size={38} color={colors.danger} />
        </View>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Account Suspended</Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          {authError ??
            "Your institutional AgnesFlora account is currently inactive. Contact the college administrator to restore access."}
        </Text>
        <AnimatedButton
          title="Sign Out"
          variant="danger"
          onPress={async () => {
            await signOut();
            router.replace("/(auth)/sign-in");
          }}
          style={{ marginTop: 20 }}
        />
      </BotanicalCard>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "center", padding: 22 },
  iconWrap: { alignItems: "center", marginBottom: 14 },
  title: { fontSize: 24, fontWeight: "700", textAlign: "center" },
  body: { fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 8 },
});
