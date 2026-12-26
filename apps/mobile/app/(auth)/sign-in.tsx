import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Link, router } from "expo-router";
import { PLATFORM_IDENTITY } from "@agnesflora/constants";
import { loginCredentialsSchema } from "@agnesflora/validation";
import { useAuth } from "@/auth/AuthContext";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";

export default function SignInScreen() {
  const { signIn, isConfigured, authError } = useAuth();
  const { colors } = useAppTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSignIn = async () => {
    setErrorMessage(null);
    const parsed = loginCredentialsSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "Enter valid credentials.");
      return;
    }
    setSubmitting(true);
    const result = await signIn(parsed.data.email, parsed.data.password);
    setSubmitting(false);
    if (!result.ok) {
      setErrorMessage(result.error ?? "Sign-in failed.");
      return;
    }
    router.replace("/");
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.brandBlock}>
          <View style={[styles.badge, { backgroundColor: colors.accent }]}>
            <Ionicons name="leaf" size={30} color={colors.accentForeground} />
          </View>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{PLATFORM_IDENTITY.name}</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {PLATFORM_IDENTITY.institution}
          </Text>
          <Text style={[styles.notice, { color: colors.textMuted }]}>
            Private Institutional App · Authorized Accounts Only
          </Text>
        </View>

        <BotanicalCard delay={70}>
          {!isConfigured && (
            <View style={[styles.warningBox, { borderColor: colors.warning }]}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
              <Text style={[styles.warningText, { color: colors.textSecondary }]}>
                Supabase credentials are not configured. Set EXPO_PUBLIC_SUPABASE_URL and
                EXPO_PUBLIC_SUPABASE_ANON_KEY in apps/mobile/.env.
              </Text>
            </View>
          )}

          <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
            Institutional Email
          </Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="name@stagnescollege.edu.in"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            accessibilityLabel="Institutional email"
            style={[
              styles.input,
              {
                color: colors.textPrimary,
                borderColor: colors.border,
                backgroundColor: colors.background,
              },
            ]}
          />

          <Text style={[styles.fieldLabel, { color: colors.textSecondary, marginTop: 14 }]}>
            Password
          </Text>
          <View style={styles.passwordWrap}>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Enter password"
              placeholderTextColor={colors.textMuted}
              secureTextEntry={!showPassword}
              autoComplete="password"
              accessibilityLabel="Password"
              style={[
                styles.input,
                styles.passwordInput,
                {
                  color: colors.textPrimary,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                },
              ]}
            />
            <Pressable
              onPress={() => setShowPassword((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? "Hide password" : "Show password"}
              style={styles.eyeButton}
            >
              <Ionicons
                name={showPassword ? "eye-off-outline" : "eye-outline"}
                size={20}
                color={colors.textMuted}
              />
            </Pressable>
          </View>

          <Link href="/(auth)/forgot-password" asChild>
            <Pressable style={styles.forgotLink}>
              <Text style={[styles.forgotText, { color: colors.accent }]}>Forgot password?</Text>
            </Pressable>
          </Link>

          {(errorMessage || authError) && (
            <Text style={[styles.errorText, { color: colors.danger }]}>
              {errorMessage ?? authError}
            </Text>
          )}

          <AnimatedButton
            title="Sign In Securely"
            loading={submitting}
            onPress={() => void handleSignIn()}
            style={{ marginTop: 16 }}
          />

          <Text style={[styles.helperNote, { color: colors.textMuted }]}>
            Public registration is disabled. Accounts are provisioned by St. Agnes College. Your
            role is resolved exclusively by the FastAPI backend and PostgreSQL RLS.
          </Text>
        </BotanicalCard>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: "center", padding: 22 },
  brandBlock: { alignItems: "center", marginBottom: 24 },
  badge: {
    width: 68,
    height: 68,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  title: { fontSize: 33, fontWeight: "700", letterSpacing: -0.4 },
  subtitle: { fontSize: 14, fontWeight: "500", marginTop: 4 },
  notice: { fontSize: 12, marginTop: 6, textAlign: "center" },
  warningBox: {
    flexDirection: "row",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  warningText: { flex: 1, fontSize: 12, lineHeight: 17 },
  fieldLabel: { fontSize: 11, fontWeight: "700", marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  passwordWrap: { position: "relative" },
  passwordInput: { paddingRight: 44 },
  eyeButton: { position: "absolute", right: 12, top: 13 },
  forgotLink: { alignSelf: "flex-end", marginTop: 10 },
  forgotText: { fontSize: 13, fontWeight: "600" },
  errorText: { fontSize: 13, marginTop: 12, fontWeight: "500" },
  helperNote: { fontSize: 11, lineHeight: 16, marginTop: 16, textAlign: "center" },
});
