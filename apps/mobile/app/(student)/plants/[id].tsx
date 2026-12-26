import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { MEDICINAL_DISCLAIMER } from "@agnesflora/constants";
import type { StudentPlantDetail, SubmissionHistoryItem } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import {
  deleteStudentPlantDraft,
  fetchStudentPlantDetail,
  fetchStudentPlantHistory,
  resubmitStudentPlant,
  submitStudentPlant,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { StatusPill } from "@/components/StatusPill";

function FieldRow({ label, value }: { label: string; value?: string | number | null }) {
  const { colors } = useAppTheme();
  if (value === undefined || value === null || String(value).trim() === "") return null;
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textMuted, textTransform: "uppercase" }}>
        {label}
      </Text>
      <Text style={{ fontSize: 14, color: colors.textPrimary, marginTop: 1 }}>{String(value)}</Text>
    </View>
  );
}

export default function StudentPlantDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [plant, setPlant] = useState<StudentPlantDetail | null>(null);
  const [history, setHistory] = useState<SubmissionHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session?.access_token || !id) return;
    try {
      const [detailRes, histRes] = await Promise.all([
        fetchStudentPlantDetail(session.access_token, String(id)),
        fetchStudentPlantHistory(session.access_token, String(id)),
      ]);
      setPlant(detailRes.data);
      setHistory(histRes.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load plant record.");
    } finally {
      setLoading(false);
    }
  }, [id, session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (error || !plant) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: 20 }]}>
        <Text style={{ color: colors.danger, textAlign: "center" }}>
          {error ?? "Plant record not found."}
        </Text>
        <AnimatedButton title="Back" variant="outline" onPress={() => router.back()} style={{ marginTop: 16 }} />
      </View>
    );
  }

  const p = plant.payload;

  const handleSubmitOrResubmit = () => {
    if (!session?.access_token) return;
    const isResub = plant.can_resubmit;
    Alert.alert(
      isResub ? "Resubmit for Verification?" : "Submit for Verification?",
      "Once submitted, this record cannot be edited until faculty reviews it.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: isResub ? "Resubmit" : "Submit",
          onPress: async () => {
            setBusy(true);
            try {
              if (isResub) {
                await resubmitStudentPlant(session.access_token!, plant.id);
              } else {
                await submitStudentPlant(session.access_token!, plant.id);
              }
              await load();
            } catch (err) {
              Alert.alert("Action Failed", err instanceof Error ? err.message : "Try again.");
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  };

  const handleDelete = () => {
    if (!session?.access_token) return;
    Alert.alert("Delete Draft?", "This draft and its photographs will be permanently deleted.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            await deleteStudentPlantDraft(session.access_token!, plant.id);
            router.replace("/(student)/my-plants");
          } catch (err) {
            Alert.alert("Error", err instanceof Error ? err.message : "Could not delete draft.");
            setBusy(false);
          }
        },
      },
    ]);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <BotanicalCard>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={[styles.code, { color: colors.textMuted }]}>{plant.submission_code}</Text>
          <StatusPill status={plant.status as never} />
        </View>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{plant.common_name}</Text>
        <Text style={[styles.sci, { color: colors.accent }]}>{plant.scientific_name}</Text>
      </BotanicalCard>

      {(plant.rejection_reason || plant.reviewer_notes) ? (
        <BotanicalCard style={{ marginTop: 12, borderColor: colors.danger }}>
          <Text style={[styles.secTitle, { color: colors.danger }]}>Verification Feedback</Text>
          {plant.rejection_reason ? (
            <Text style={{ fontSize: 13, color: colors.textPrimary, marginTop: 6 }}>
              {plant.rejection_reason}
            </Text>
          ) : null}
          {plant.reviewer_notes ? (
            <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 6 }}>
              {plant.reviewer_notes}
            </Text>
          ) : null}
        </BotanicalCard>
      ) : null}

      {plant.images.length > 0 ? (
        <BotanicalCard style={{ marginTop: 12 }}>
          <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Photographs</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
            {plant.images.map((img) => (
              <View key={img.id} style={styles.photoCard}>
                {img.signed_url ? (
                  <Image source={{ uri: img.signed_url }} style={styles.photo} />
                ) : null}
                <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 4 }}>
                  {img.image_type}
                </Text>
                {img.caption ? (
                  <Text style={{ fontSize: 11, color: colors.textSecondary }} numberOfLines={1}>
                    {img.caption}
                  </Text>
                ) : null}
              </View>
            ))}
          </ScrollView>
        </BotanicalCard>
      ) : null}

      <BotanicalCard style={{ marginTop: 12 }}>
        <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Identification &amp; Names</Text>
        <FieldRow label="Category" value={p.category} />
        <FieldRow label="Growth Type" value={p.growth_type} />
        <FieldRow label="Kannada" value={p.kannada_name} />
        <FieldRow label="Malayalam" value={p.malayalam_name} />
        <FieldRow label="Hindi" value={p.hindi_name} />
        <FieldRow label="Other Names" value={p.other_names} />
      </BotanicalCard>

      <BotanicalCard style={{ marginTop: 12 }}>
        <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Taxonomy</Text>
        <FieldRow label="Kingdom" value={p.kingdom} />
        <FieldRow label="Division" value={p.division} />
        <FieldRow label="Class" value={p.class_name} />
        <FieldRow label="Order" value={p.order_name} />
        <FieldRow label="Family" value={p.family} />
        <FieldRow label="Genus" value={p.genus} />
        <FieldRow label="Species" value={p.species} />
      </BotanicalCard>

      <BotanicalCard style={{ marginTop: 12 }}>
        <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Description &amp; Habitat</Text>
        <FieldRow label="General Description" value={p.general_description} />
        <FieldRow label="Leaves" value={p.leaf_characteristics} />
        <FieldRow label="Flowers" value={p.flower_characteristics} />
        <FieldRow label="Fruits" value={p.fruit_characteristics} />
        <FieldRow label="Stem" value={p.stem_characteristics} />
        <FieldRow label="Roots" value={p.root_characteristics} />
        <FieldRow label="Flowering Season" value={p.flowering_season} />
        <FieldRow label="Habitat" value={p.habitat} />
        <FieldRow label="Origin" value={p.origin_type} />
        <FieldRow label="Sunlight" value={p.sunlight_requirements} />
        <FieldRow label="Watering" value={p.watering_requirements} />
        <FieldRow label="Soil" value={p.soil_type} />
      </BotanicalCard>

      <BotanicalCard style={{ marginTop: 12 }}>
        <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Uses &amp; Location</Text>
        <FieldRow label="Medicinal Uses" value={p.medicinal_uses} />
        {p.medicinal_uses ? (
          <Text style={{ fontSize: 11, color: colors.warning, marginBottom: 8 }}>
            {MEDICINAL_DISCLAIMER}
          </Text>
        ) : null}
        <FieldRow label="Ornamental Uses" value={p.ornamental_uses} />
        <FieldRow label="Culinary Uses" value={p.culinary_uses} />
        <FieldRow label="Ecological Importance" value={p.ecological_importance} />
        <FieldRow label="College Block" value={p.college_block} />
        <FieldRow label="Garden Area" value={p.garden_area} />
        <FieldRow label="Location Notes" value={p.location_description} />
      </BotanicalCard>

      <BotanicalCard style={{ marginTop: 12 }}>
        <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Submission History</Text>
        {history.length === 0 ? (
          <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 6 }}>No events yet.</Text>
        ) : (
          history.map((h) => (
            <View key={h.id} style={[styles.histItem, { borderTopColor: colors.border }]}>
              <Text style={{ fontSize: 12, fontWeight: "700", color: colors.textPrimary }}>
                {h.action} ({h.to_status})
              </Text>
              {h.notes ? (
                <Text style={{ fontSize: 12, color: colors.textSecondary }}>{h.notes}</Text>
              ) : null}
              <Text style={{ fontSize: 10, color: colors.textMuted }}>{h.created_at}</Text>
            </View>
          ))
        )}
      </BotanicalCard>

      {/* Status-Gated Actions */}
      <View style={{ gap: 10, marginTop: 16, marginBottom: 32 }}>
        {plant.status === "APPROVED" && plant.plant_id ? (
          <AnimatedButton
            title="QR Code & Printable Label"
            onPress={() =>
              router.push(`/(student)/qr/${encodeURIComponent(plant.plant_id!)}` as never)
            }
          />
        ) : null}
        {plant.can_edit ? (
          <AnimatedButton
            title="Edit Plant Record"
            variant="outline"
            onPress={() =>
              router.push({
                pathname: "/(student)/add-plant",
                params: { editId: plant.id },
              } as never)
            }
          />
        ) : null}
        {(plant.can_submit || plant.can_resubmit) ? (
          <AnimatedButton
            title={plant.can_resubmit ? "Resubmit for Verification" : "Submit for Verification"}
            loading={busy}
            onPress={handleSubmitOrResubmit}
          />
        ) : null}
        {plant.can_delete ? (
          <AnimatedButton title="Delete Draft" variant="danger" loading={busy} onPress={handleDelete} />
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16 },
  code: { fontSize: 11, fontFamily: "monospace" },
  title: { fontSize: 26, fontWeight: "700", marginTop: 6 },
  sci: { fontSize: 16, fontStyle: "italic", marginTop: 2 },
  secTitle: { fontSize: 16, fontWeight: "700", marginBottom: 8 },
  photoCard: { marginRight: 10, width: 130 },
  photo: { width: 130, height: 130, borderRadius: 14 },
  histItem: { borderTopWidth: 1, paddingTop: 8, marginTop: 8, gap: 2 },
});
