import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { GlossaryEntry } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import {
  createAdminGlossary,
  deleteAdminGlossary,
  fetchAdminGlossary,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { EmptyState } from "@/components/UIElements";

export default function AdminGlossaryScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [entries, setEntries] = useState<GlossaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("Leaf Morphology");
  const [definition, setDefinition] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    try {
      const res = await fetchAdminGlossary(session.access_token);
      setEntries(res.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    if (!session?.access_token || term.trim().length < 2 || definition.trim().length < 10) {
      Alert.alert("Validation", "Term and a definition (10+ characters) are required.");
      return;
    }
    setSaving(true);
    try {
      await createAdminGlossary(session.access_token, {
        term: term.trim(),
        category: category.trim() || "General",
        definition: definition.trim(),
      });
      setOpen(false);
      setTerm("");
      setDefinition("");
      await load();
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Could not add term.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item: GlossaryEntry) => {
    if (!session?.access_token) return;
    Alert.alert("Delete Term?", `Remove "${item.term}" from the public glossary?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteAdminGlossary(session.access_token!, item.id);
            await load();
          } catch (err) {
            Alert.alert("Error", err instanceof Error ? err.message : "Delete failed.");
          }
        },
      },
    ]);
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load();
          }}
        />
      }
    >
      <AnimatedButton title="+ Add Botanical Term" onPress={() => setOpen(true)} style={{ marginBottom: 14 }} />

      {entries.length === 0 ? (
        <BotanicalCard>
          <EmptyState icon="book-outline" title="No Glossary Entries" description="Add educational botanical definitions for the public website." />
        </BotanicalCard>
      ) : (
        entries.map((entry) => (
          <BotanicalCard key={entry.id} style={{ marginBottom: 10 }}>
            <Text style={{ fontSize: 10, fontWeight: "700", color: colors.accent, textTransform: "uppercase" }}>
              {entry.category}
            </Text>
            <Text style={{ fontSize: 18, fontWeight: "700", color: colors.textPrimary, marginTop: 2 }}>
              {entry.term}
            </Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 4 }}>
              {entry.definition}
            </Text>
            <AnimatedButton
              title="Delete"
              variant="danger"
              onPress={() => handleDelete(entry)}
              style={{ marginTop: 10, paddingVertical: 8 }}
            />
          </BotanicalCard>
        ))
      )}

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
            <Text style={{ fontSize: 18, fontWeight: "700", color: colors.textPrimary, marginBottom: 12 }}>
              New Glossary Term
            </Text>
            <TextInput
              value={term}
              onChangeText={setTerm}
              placeholder="Term (e.g., Stipule)"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
            />
            <TextInput
              value={category}
              onChangeText={setCategory}
              placeholder="Category (e.g., Leaf Morphology)"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
            />
            <TextInput
              value={definition}
              onChangeText={setDefinition}
              placeholder="Clear botanical definition..."
              placeholderTextColor={colors.textMuted}
              multiline
              style={[
                styles.input,
                { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, minHeight: 90, textAlignVertical: "top" },
              ]}
            />
            <AnimatedButton title="Save Term" loading={saving} onPress={() => void handleCreate()} />
            <AnimatedButton title="Cancel" variant="outline" onPress={() => setOpen(false)} style={{ marginTop: 8 }} />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 36 },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 10 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
});
