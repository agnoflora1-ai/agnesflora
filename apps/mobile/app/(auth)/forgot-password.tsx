import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { router } from "expo-router";
import { forgotPasswordSchema } from "@agnesflora/validation";
import { useAuth } from "@/auth/AuthContext";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";

export default function ForgotPasswordScreen() {
  const { requestPasswordReset } = useAuth();
  const { colors } = useAppTheme();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(null);

  const handleSubmit = async () => {
    setMessage(null);
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setMessage({ type: "error", text: parsed.error.issues[0]?.message ?? "Invalid email." });
      return;
    }
    setLoading(true);
    const res = await requestPasswordReset(parsed.data.email);
    setLoading(false);
    if (!res.ok) {
      setMessage({ type: "error", text: res.error ?? "Failed to send reset link." });
      return;
    }
    setMessage({
      type: "success",
      text: "If an institutional account exists for that email, a password reset link has been sent.",
    });
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[styles.title, { color: colors.textPrimary }]}>Reset Password</Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        Enter your St. Agnes College institutional email address to receive a recovery link.
      </Text>

      <BotanicalCard style={{ marginTop: 20 }}>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="name@stagnescollege.edu.in"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          keyboardType="email-address"
          style={[
            styles.input,
            {
              color: colors.textPrimary,
              borderColor: colors.border,
              backgroundColor: colors.background,
            },
          ]}
        />

        {message && (
          <Text
            style={[
              styles.feedback,
              { color: message.type === "error" ? colors.danger : colors.success },
            ]}
          >
            {message.text}
          </Text>
        )}

        <AnimatedButton
          title="Send Reset Link"
          loading={loading}
          onPress={() => void handleSubmit()}
          style={{ marginTop: 16 }}
        />

        <AnimatedButton
          title="Back to Sign In"
          variant="outline"
          onPress={() => router.back()}
          style={{ marginTop: 10 }}
        />
      </BotanicalCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: "center", padding: 22 },
  title: { fontSize: 28, fontWeight: "700" },
  subtitle: { fontSize: 14, lineHeight: 20, marginTop: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  feedback: { fontSize: 13, marginTop: 12, lineHeight: 18 },
});
