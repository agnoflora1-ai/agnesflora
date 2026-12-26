import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import {
  BOTANICAL_CHECKLIST_ITEMS,
  MEDICINAL_DISCLAIMER,
  REJECTION_REASON_CATEGORIES,
} from "@agnesflora/constants";
import type {
  ChecklistItemRecord,
  ChecklistItemStatus,
  RejectionReasonCategory,
  TeacherSubmissionDetail,
} from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import {
  approveTeacherSubmission,
  fetchTeacherSubmissionDetail,
  rejectTeacherSubmission,
  requestTeacherCorrections,
  saveTeacherChecklist,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { StatusPill } from "@/components/StatusPill";

const CORRECTION_FIELD_OPTIONS = [
  "common_name",
  "scientific_name",
  "taxonomy",
  "leaf_characteristics",
  "flower_characteristics",
  "habitat",
  "uses",
  "campus_location",
  "photographs",
] as const;

function InfoLine({ label, value }: { label: string; value?: string | number | null }) {
  const { colors } = useAppTheme();
  if (value === undefined || value === null || String(value).trim() === "") return null;
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={{ fontSize: 10, fontWeight: "700", color: colors.textMuted, textTransform: "uppercase" }}>
        {label}
      </Text>
      <Text style={{ fontSize: 14, color: colors.textPrimary, marginTop: 1 }}>{String(value)}</Text>
    </View>
  );
}

export default function TeacherReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const { colors } = useAppTheme();

  const [detail, setDetail] = useState<TeacherSubmissionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Fullscreen image viewer
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  // Verification checklist state
  const [checklist, setChecklist] = useState<Record<string, { status: ChecklistItemStatus; comment: string }>>({});

  // Action modals
  const [notes, setNotes] = useState("");
  const [corrModal, setCorrModal] = useState(false);
  const [corrFields, setCorrFields] = useState<string[]>([]);
  const [corrExplanation, setCorrExplanation] = useState("");

  const [rejModal, setRejModal] = useState(false);
  const [rejCategory, setRejCategory] = useState<RejectionReasonCategory>("INCOMPLETE_INFORMATION");
  const [rejExplanation, setRejExplanation] = useState("");

  const load = useCallback(async () => {
    if (!session?.access_token || !id) return;
    try {
      const res = await fetchTeacherSubmissionDetail(session.access_token, String(id));
      setDetail(res.data);
      const map: Record<string, { status: ChecklistItemStatus; comment: string }> = {};
      for (const item of res.data.checklist ?? []) {
        map[item.item_key] = { status: item.status, comment: item.comment ?? "" };
      }
      setChecklist(map);
    } catch (err) {
      Alert.alert("Load Failed", err instanceof Error ? err.message : "Could not load submission.");
    } finally {
      setLoading(false);
    }
  }, [id, session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const setCheckItem = (key: string, status: ChecklistItemStatus) => {
    setChecklist((prev) => ({
      ...prev,
      [key]: { status, comment: prev[key]?.comment ?? "" },
    }));
  };

  const handleSaveChecklist = async () => {
    if (!session?.access_token || !detail) return;
    const items: ChecklistItemRecord[] = Object.entries(checklist).map(([item_key, v]) => ({
      item_key,
      status: v.status,
      comment: v.comment || null,
    }));
    if (items.length === 0) {
      Alert.alert("Empty Checklist", "Select at least one checklist item before saving.");
      return;
    }
    setBusy(true);
    try {
      await saveTeacherChecklist(session.access_token, detail.id, items);
      Alert.alert("Saved", "Verification checklist saved. Final approval remains an explicit action.");
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Could not save checklist.");
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = () => {
    if (!session?.access_token || !detail) return;
    Alert.alert(
      "Approve Plant Submission?",
      `Approve "${detail.common_name}" (${detail.scientific_name}) and publish it to the AgnesFlora public catalog?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Approve",
          onPress: async () => {
            setBusy(true);
            try {
              const res = await approveTeacherSubmission(session.access_token!, detail.id, {
                expected_lock_version: detail.lock_version,
                verification_notes: notes.trim() || undefined,
              });
              Alert.alert(
                "Approved",
                `${res.data.common_name} (${res.data.submission_code}) approved by ${res.data.approved_by_name}.`
              );
              await load();
            } catch (err) {
              Alert.alert("Approval Failed", err instanceof Error ? err.message : "Try refreshing.");
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  };

  const handleSendCorrections = async () => {
    if (!session?.access_token || !detail) return;
    if (corrFields.length === 0 || corrExplanation.trim().length < 5) {
      Alert.alert("Incomplete", "Select at least one field and provide a clear explanation.");
      return;
    }
    setBusy(true);
    try {
      await requestTeacherCorrections(session.access_token, detail.id, {
        expected_lock_version: detail.lock_version,
        fields_requiring_correction: corrFields,
        overall_explanation: corrExplanation.trim(),
      });
      setCorrModal(false);
      setCorrExplanation("");
      setCorrFields([]);
      Alert.alert("Sent", "Correction request returned to the student.");
      await load();
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (!session?.access_token || !detail) return;
    if (rejExplanation.trim().length < 5) {
      Alert.alert("Explanation Required", "Provide a meaningful written reason for rejection.");
      return;
    }
    setBusy(true);
    try {
      await rejectTeacherSubmission(session.access_token, detail.id, {
        expected_lock_version: detail.lock_version,
        rejection_category: rejCategory,
        written_explanation: rejExplanation.trim(),
      });
      setRejModal(false);
      setRejExplanation("");
      Alert.alert("Rejected", "Submission rejected and retained in student records.");
      await load();
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Rejection failed.");
    } finally {
      setBusy(false);
    }
  };

  if (loading || !detail) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const p = detail.payload;
  const canDecide = detail.status === "PENDING_REVIEW";

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      {/* Summary Header */}
      <BotanicalCard>
        <View style={styles.rowBetween}>
          <Text style={{ fontSize: 11, fontFamily: "monospace", color: colors.textMuted }}>
            {detail.submission_code} · v{detail.lock_version}
          </Text>
          <StatusPill status={detail.status as never} />
        </View>
        <Text style={{ fontSize: 25, fontWeight: "700", color: colors.textPrimary, marginTop: 6 }}>
          {detail.common_name}
        </Text>
        <Text style={{ fontSize: 15, fontStyle: "italic", color: colors.accent }}>
          {detail.scientific_name}
        </Text>
      </BotanicalCard>

      {/* Duplicate Detection Warning */}
      {detail.duplicate_candidates.length > 0 ? (
        <BotanicalCard style={{ marginTop: 12, borderColor: colors.warning }}>
          <Text style={{ fontSize: 15, fontWeight: "700", color: colors.warning }}>
            Possible Duplicate Matches ({detail.duplicate_candidates.length})
          </Text>
          <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
            Multiple individual campus plants can share a species name. Reviewer decides.
          </Text>
          {detail.duplicate_candidates.map((dup) => (
            <View key={dup.id} style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: colors.textPrimary }}>
                {dup.common_name} ({dup.accession_code})
              </Text>
              <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                {dup.scientific_name} · {dup.match_reason}
              </Text>
            </View>
          ))}
        </BotanicalCard>
      ) : null}

      {/* Photos */}
      {detail.images.length > 0 ? (
        <BotanicalCard style={{ marginTop: 12 }}>
          <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Photographs (Tap to Zoom)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
            {detail.images.map((img, i) => (
              <Pressable key={img.id} onPress={() => setViewerIndex(i)} style={{ marginRight: 10, width: 130 }}>
                {img.signed_url ? (
                  <Image source={{ uri: img.signed_url }} style={{ width: 130, height: 130, borderRadius: 14 }} />
                ) : null}
                <Text style={{ fontSize: 10, fontWeight: "700", color: colors.accent, marginTop: 4 }}>
                  {img.image_type}
                </Text>
                {img.caption ? (
                  <Text style={{ fontSize: 11, color: colors.textMuted }} numberOfLines={1}>
                    {img.caption}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
        </BotanicalCard>
      ) : null}

      {/* Student Metadata */}
      <BotanicalCard style={{ marginTop: 12 }}>
        <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Submitted By</Text>
        <InfoLine label="Student Name" value={detail.student_name} />
        <InfoLine label="Register ID" value={detail.student_register_number} />
        <InfoLine label="Department" value={detail.student_department} />
        <InfoLine label="Academic Year" value={detail.student_academic_year} />
      </BotanicalCard>

      {/* Botanical Sections */}
      <BotanicalCard style={{ marginTop: 12 }}>
        <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Identification &amp; Taxonomy</Text>
        <InfoLine label="Category" value={p.category} />
        <InfoLine label="Growth Type" value={p.growth_type} />
        <InfoLine label="Kannada / Malayalam / Hindi" value={[p.kannada_name, p.malayalam_name, p.hindi_name].filter(Boolean).join(" · ")} />
        <InfoLine label="Family / Genus / Species" value={[p.family, p.genus, p.species].filter(Boolean).join(" / ")} />
        <InfoLine label="General Description" value={p.general_description} />
        <InfoLine label="Leaves" value={p.leaf_characteristics} />
        <InfoLine label="Flowers" value={p.flower_characteristics} />
        <InfoLine label="Habitat" value={p.habitat} />
        <InfoLine label="Origin" value={p.origin_type} />
        <InfoLine label="Medicinal Uses" value={p.medicinal_uses} />
        {p.medicinal_uses ? (
          <Text style={{ fontSize: 11, color: colors.warning, marginBottom: 8 }}>
            {MEDICINAL_DISCLAIMER}
          </Text>
        ) : null}
        <InfoLine label="Campus Location" value={[p.college_block, p.garden_area, p.location_description].filter(Boolean).join(" — ")} />
      </BotanicalCard>

      {/* Interactive 10-item Verification Checklist */}
      <BotanicalCard style={{ marginTop: 12 }}>
        <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Botanical Verification Checklist</Text>
        <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 10 }}>
          Assists review only; checking all items never auto-approves a submission.
        </Text>
        {BOTANICAL_CHECKLIST_ITEMS.map((item) => {
          const val = checklist[item.key]?.status;
          return (
            <View key={item.key} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: colors.textPrimary }}>{item.label}</Text>
              <View style={{ flexDirection: "row", gap: 6, marginTop: 6 }}>
                {(["VERIFIED", "NEEDS_CORRECTION", "NOT_APPLICABLE"] as ChecklistItemStatus[]).map((st) => {
                  const active = val === st;
                  return (
                    <Pressable
                      key={st}
                      onPress={() => setCheckItem(item.key, st)}
                      style={[
                        styles.miniChip,
                        {
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accent : "transparent",
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 10, fontWeight: "700", color: active ? colors.accentForeground : colors.textSecondary }}>
                        {st === "NOT_APPLICABLE" ? "N/A" : st === "NEEDS_CORRECTION" ? "Fix" : "Verified"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}
        <AnimatedButton
          title="Save Checklist"
          variant="outline"
          loading={busy}
          onPress={() => void handleSaveChecklist()}
          style={{ marginTop: 12 }}
        />
      </BotanicalCard>

      {/* Decision Actions */}
      {canDecide ? (
        <BotanicalCard style={{ marginTop: 12 }}>
          <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Reviewer Decision</Text>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Optional verification notes..."
            placeholderTextColor={colors.textMuted}
            multiline
            style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
          />
          <AnimatedButton title="Approve & Publish" loading={busy} onPress={handleApprove} style={{ marginTop: 12 }} />
          <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
            <AnimatedButton title="Request Corrections" variant="outline" onPress={() => setCorrModal(true)} style={{ flex: 1 }} />
            <AnimatedButton title="Reject" variant="danger" onPress={() => setRejModal(true)} style={{ flex: 1 }} />
          </View>
        </BotanicalCard>
      ) : null}

      <AnimatedButton
        title="Back to Submissions"
        variant="outline"
        onPress={() => router.back()}
        style={{ marginTop: 14, marginBottom: 32 }}
      />

      {/* Fullscreen Image Viewer Modal */}
      <Modal visible={viewerIndex !== null} transparent animationType="fade" onRequestClose={() => setViewerIndex(null)}>
        <View style={styles.viewerBackdrop}>
          <Pressable style={styles.closeViewer} onPress={() => setViewerIndex(null)}>
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>
          {viewerIndex !== null && detail.images[viewerIndex]?.signed_url ? (
            <Image
              source={{ uri: detail.images[viewerIndex]!.signed_url! }}
              resizeMode="contain"
              style={{ width: "100%", height: "80%" }}
            />
          ) : null}
        </View>
      </Modal>

      {/* Request Corrections Modal */}
      <Modal visible={corrModal} transparent animationType="slide" onRequestClose={() => setCorrModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Request Corrections</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginVertical: 10 }}>
              {CORRECTION_FIELD_OPTIONS.map((f) => {
                const selected = corrFields.includes(f);
                return (
                  <Pressable
                    key={f}
                    onPress={() =>
                      setCorrFields((prev) =>
                        prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]
                      )
                    }
                    style={[
                      styles.miniChip,
                      { borderColor: selected ? colors.accent : colors.border, backgroundColor: selected ? colors.accent : "transparent" },
                    ]}
                  >
                    <Text style={{ fontSize: 10, color: selected ? colors.accentForeground : colors.textSecondary }}>
                      {f}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              value={corrExplanation}
              onChangeText={setCorrExplanation}
              placeholder="Explain what needs correction..."
              placeholderTextColor={colors.textMuted}
              multiline
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
            />
            <AnimatedButton title="Send Request" loading={busy} onPress={() => void handleSendCorrections()} style={{ marginTop: 12 }} />
            <AnimatedButton title="Cancel" variant="outline" onPress={() => setCorrModal(false)} style={{ marginTop: 8 }} />
          </View>
        </View>
      </Modal>

      {/* Reject Modal */}
      <Modal visible={rejModal} transparent animationType="slide" onRequestClose={() => setRejModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.secTitle, { color: colors.danger }]}>Reject Submission</Text>
            <ScrollView style={{ maxHeight: 160, marginVertical: 8 }}>
              {REJECTION_REASON_CATEGORIES.map((cat) => {
                const active = rejCategory === cat.value;
                return (
                  <Pressable
                    key={cat.value}
                    onPress={() => setRejCategory(cat.value)}
                    style={{ paddingVertical: 8 }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: active ? "700" : "400", color: active ? colors.accent : colors.textSecondary }}>
                      {active ? "● " : "○ "}
                      {cat.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <TextInput
              value={rejExplanation}
              onChangeText={setRejExplanation}
              placeholder="Written rejection explanation (required)..."
              placeholderTextColor={colors.textMuted}
              multiline
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
            />
            <AnimatedButton title="Confirm Rejection" variant="danger" loading={busy} onPress={() => void handleReject()} style={{ marginTop: 12 }} />
            <AnimatedButton title="Cancel" variant="outline" onPress={() => setRejModal(false)} style={{ marginTop: 8 }} />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  secTitle: { fontSize: 16, fontWeight: "700", marginBottom: 6 },
  miniChip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  input: { borderWidth: 1, borderRadius: 12, padding: 10, minHeight: 72, textAlignVertical: "top" },
  viewerBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.95)", justifyContent: "center", alignItems: "center" },
  closeViewer: { position: "absolute", top: 44, right: 20, zIndex: 10 },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  modalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
});
