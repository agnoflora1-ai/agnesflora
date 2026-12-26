import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { CONSERVATION_STATUS_LABELS } from "@agnesflora/constants";
import type { ConservationStatus, PlantCategory, TeacherPlantSummary } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import { createTeacherPlant, fetchTeacherPlants, updateTeacherPlant } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { StatusPill } from "@/components/StatusPill";
import { EmptyState } from "@/components/UIElements";

export default function TeacherPlantCollectionScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [items, setItems] = useState<TeacherPlantSummary[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TeacherPlantSummary | null>(null);
  const [commonName, setCommonName] = useState("");
  const [scientificName, setScientificName] = useState("");
  const [conservationStatus, setConservationStatus] = useState<ConservationStatus | "">("");
  const [editReason, setEditReason] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!session?.access_token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await fetchTeacherPlants(session.access_token, {
        search: search.trim() || undefined,
      });
      setItems(res.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search, session?.access_token]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => clearTimeout(t);
  }, [load]);

  const openAdd = () => {
    setEditing(null);
    setCommonName("");
    setScientificName("");
    setConservationStatus("");
    setEditReason("");
    setModalOpen(true);
  };

  const openEdit = (plant: TeacherPlantSummary) => {
    setEditing(plant);
    setCommonName(plant.common_name);
    setScientificName(plant.scientific_name);
    setConservationStatus("");
    setEditReason("");
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!session?.access_token || commonName.trim().length < 2 || scientificName.trim().length < 2) {
      Alert.alert("Validation", "Common and scientific names are required.");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateTeacherPlant(session.access_token, editing.id, {
          common_name: commonName.trim(),
          scientific_name: scientificName.trim(),
          conservation_status: conservationStatus || undefined,
          edit_reason: editReason.trim() || undefined,
        });
        Alert.alert(
          "Updated",
          "Plant version recorded. Changes to identification trigger re-verification before public display."
        );
      } else {
        await createTeacherPlant(session.access_token, {
          common_name: commonName.trim(),
          scientific_name: scientificName.trim(),
          category: "OTHER" as PlantCategory,
        });
        Alert.alert("Created", "Direct plant record created as unverified pending explicit approval.");
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={styles.top}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search plant collection..."
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { flex: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.textPrimary }]}
        />
        <AnimatedButton
          title="QR"
          variant="outline"
          onPress={() => router.push("/(teacher)/qr-analytics" as never)}
        />
        <AnimatedButton title="+ Add" onPress={openAdd} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
            />
          }
          ListEmptyComponent={
            <BotanicalCard>
              <EmptyState
                icon="leaf-outline"
                title="No Plants in Collection"
                description="Approved campus flora and directly added teacher records will appear here."
              />
            </BotanicalCard>
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => openEdit(item)}>
              <BotanicalCard>
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 10, fontFamily: "monospace", color: colors.textMuted }}>
                    {item.accession_code}
                  </Text>
                  <StatusPill status={item.approval_status as never} />
                </View>
                <Text style={{ fontSize: 17, fontWeight: "700", color: colors.textPrimary, marginTop: 4 }}>
                  {item.common_name}
                </Text>
                <Text style={{ fontSize: 13, fontStyle: "italic", color: colors.textSecondary }}>
                  {item.scientific_name}
                </Text>
                <Text style={{ fontSize: 11, color: colors.accent, marginTop: 6 }}>
                  Tap to edit (versioned &amp; audited)
                </Text>
                {item.approval_status === "APPROVED" ? (
                  <AnimatedButton
                    title="Manage QR & Label"
                    variant="outline"
                    onPress={() =>
                      router.push(`/(teacher)/qr/${encodeURIComponent(item.id)}` as never)
                    }
                    style={{ marginTop: 8, paddingVertical: 8 }}
                  />
                ) : null}
              </BotanicalCard>
            </Pressable>
          )}
        />
      )}

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={{ fontSize: 18, fontWeight: "700", color: colors.textPrimary, marginBottom: 12 }}>
              {editing ? "Edit Plant Record" : "Add Direct Plant Record"}
            </Text>
            <TextInput
              value={commonName}
              onChangeText={setCommonName}
              placeholder="Common name"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginBottom: 10 }]}
            />
            <TextInput
              value={scientificName}
              onChangeText={setScientificName}
              placeholder="Scientific name"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginBottom: 10 }]}
            />
            {editing ? (
              <>
                <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textSecondary, marginBottom: 6 }}>
                  Conservation Status (optional update)
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                  {(Object.keys(CONSERVATION_STATUS_LABELS) as ConservationStatus[]).map((cs) => {
                    const active = conservationStatus === cs;
                    return (
                      <Pressable
                        key={cs}
                        onPress={() => setConservationStatus(active ? "" : cs)}
                        style={{
                          borderWidth: 1,
                          borderRadius: 999,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          marginRight: 6,
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accent : colors.background,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "600", color: active ? colors.accentForeground : colors.textSecondary }}>
                          {CONSERVATION_STATUS_LABELS[cs]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <TextInput
                  value={editReason}
                  onChangeText={setEditReason}
                  placeholder="Reason for edit (audited)"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginBottom: 10 }]}
                />
              </>
            ) : null}
            <AnimatedButton title="Save" loading={saving} onPress={() => void handleSave()} />
            <AnimatedButton title="Cancel" variant="outline" onPress={() => setModalOpen(false)} style={{ marginTop: 8 }} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", padding: 14, gap: 10, alignItems: "center" },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 14, gap: 12, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  modalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
});
