import React, { useState } from "react";
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import type { IdentificationResponseData } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import { studentIdentifyPlantPhoto } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";

const ORGANS = ["auto", "leaf", "flower", "fruit", "bark", "whole_plant"] as const;

export default function StudentIdentifyPlantScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [asset, setAsset] = useState<{ uri: string; mime: string } | null>(null);
  const [organ, setOrgan] = useState<string>("auto");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<IdentificationResponseData | null>(null);

  const pickImage = async (fromCamera: boolean) => {
    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.85 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.85 });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    setAsset({ uri: a.uri, mime: a.mimeType ?? "image/jpeg" });
    setResult(null);
  };

  const analyze = async () => {
    if (!session?.access_token || !asset) return;
    setBusy(true);
    try {
      const resp = await studentIdentifyPlantPhoto(
        session.access_token,
        asset.uri,
        asset.mime,
        organ
      );
      setResult(resp.data);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Could not analyze image.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <BotanicalCard>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Identify Plant (Assistant)</Text>
        <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>
          Checks photograph quality (blur, lighting, resolution) and returns optional AI suggestions
          when a provider is configured. Suggestions never auto-approve submissions.
        </Text>

        {asset ? (
          <Image source={{ uri: asset.uri }} style={styles.preview} resizeMode="cover" />
        ) : null}

        <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
          <AnimatedButton
            title="Camera"
            variant="outline"
            onPress={() => void pickImage(true)}
            style={{ flex: 1 }}
          />
          <AnimatedButton
            title="Gallery"
            variant="outline"
            onPress={() => void pickImage(false)}
            style={{ flex: 1 }}
          />
        </View>

        <View style={styles.chipRow}>
          {ORGANS.map((o) => {
            const active = organ === o;
            return (
              <Pressable
                key={o}
                onPress={() => setOrgan(o)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.accent : colors.surfaceElevated,
                    borderColor: active ? colors.accent : colors.border,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "600",
                    color: active ? colors.accentForeground : colors.textPrimary,
                  }}
                >
                  {o.replace("_", " ")}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <AnimatedButton
          title="Analyze & Check Quality"
          loading={busy}
          disabled={!asset}
          onPress={() => void analyze()}
          style={{ marginTop: 14 }}
        />
      </BotanicalCard>

      {result ? (
        <BotanicalCard style={{ marginTop: 12 }}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {result.outcome.replaceAll("_", " ")}
          </Text>
          <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 4 }}>
            {result.image_quality.width}×{result.image_quality.height}px · Sharpness{" "}
            {result.image_quality.sharpness_score} · Brightness{" "}
            {result.image_quality.brightness_mean}
          </Text>
          <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 8 }}>
            {result.message}
          </Text>
          {result.image_quality.warnings.map((w, i) => (
            <Text key={i} style={{ fontSize: 12, color: colors.warning, marginTop: 4 }}>
              • {w.message}
            </Text>
          ))}
          {result.candidates.map((c) => (
            <View key={`${c.rank}-${c.scientific_name}`} style={[styles.cand, { borderTopColor: colors.border }]}>
              <Text style={{ fontSize: 14, fontWeight: "700", color: colors.textPrimary }}>
                #{c.rank} {c.common_name || c.scientific_name}
              </Text>
              <Text style={{ fontSize: 12, fontStyle: "italic", color: colors.accent }}>
                {c.scientific_name}
              </Text>
            </View>
          ))}
          <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 10 }}>
            {result.disclaimer}
          </Text>
        </BotanicalCard>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 36 },
  title: { fontSize: 18, fontWeight: "700" },
  preview: { width: "100%", height: 220, borderRadius: 16, marginTop: 12 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  cand: { borderTopWidth: 1, marginTop: 8, paddingTop: 8 },
});
