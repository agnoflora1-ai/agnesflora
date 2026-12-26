import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { router } from "expo-router";
import { changePasswordSchema } from "@agnesflora/validation";
import { useAuth } from "@/auth/AuthContext";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";

export function ChangePasswordView() {
  const { changePassword } = useAuth();
  const { colors } = useAppTheme();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSave = async () => {
    setFeedback(null);
    const parsed = changePasswordSchema.safeParse({
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    if (!parsed.success) {
      setFeedback({ ok: false, text: parsed.error.issues[0]?.message ?? "Invalid password." });
      return;
    }
    setLoading(true);
    const res = await changePassword(parsed.data.new_password);
    setLoading(false);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error ?? "Failed to update password." });
      return;
    }
    setNewPassword("");
    setConfirmPassword("");
    setFeedback({ ok: true, text: "Password updated successfully." });
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <BotanicalCard>
        <Text style={[styles.label, { color: colors.textSecondary }]}>New Password</Text>
        <TextInput
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry
          placeholder="Minimum 8 characters"
          placeholderTextColor={colors.textMuted}
          style={[
            styles.input,
            { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.background },
          ]}
        />

        <Text style={[styles.label, { color: colors.textSecondary, marginTop: 14 }]}>
          Confirm New Password
        </Text>
        <TextInput
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry
          placeholder="Re-enter new password"
          placeholderTextColor={colors.textMuted}
          style={[
            styles.input,
            { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.background },
          ]}
        />

        {feedback ? (
          <Text style={[styles.feedback, { color: feedback.ok ? colors.success : colors.danger }]}>
            {feedback.text}
          </Text>
        ) : null}

        <AnimatedButton
          title="Update Password"
          loading={loading}
          onPress={() => void handleSave()}
          style={{ marginTop: 18 }}
        />
        <AnimatedButton
          title="Back"
          variant="outline"
          onPress={() => router.back()}
          style={{ marginTop: 10 }}
        />
      </BotanicalCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16 },
  label: { fontSize: 12, fontWeight: "700", textTransform: "uppercase", marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  feedback: { fontSize: 13, marginTop: 12 },
});
