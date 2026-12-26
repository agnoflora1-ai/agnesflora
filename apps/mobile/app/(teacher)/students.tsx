import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { TeacherStudentContributor } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import { fetchTeacherStudentContributions, fetchTeacherStudents } from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { StatusPill } from "@/components/StatusPill";
import { EmptyState } from "@/components/UIElements";

export default function TeacherStudentsScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [students, setStudents] = useState<TeacherStudentContributor[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selected, setSelected] = useState<TeacherStudentContributor | null>(null);
  const [contribs, setContribs] = useState<
    Array<{ id: string; submission_code: string; common_name: string; scientific_name: string; status: string }>
  >([]);

  const load = useCallback(async () => {
    if (!session?.access_token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await fetchTeacherStudents(session.access_token);
      setStudents(res.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const openStudent = async (st: TeacherStudentContributor) => {
    setSelected(st);
    setContribs([]);
    if (!session?.access_token) return;
    try {
      const res = await fetchTeacherStudentContributions(session.access_token, st.student_id);
      setContribs(res.data);
    } catch {
      setContribs([]);
    }
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <FlatList
        data={students}
        keyExtractor={(item) => item.student_id}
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
              icon="people-outline"
              title="No Student Contributors Yet"
              description="Authorized student accounts and their contribution metrics will appear here."
            />
          </BotanicalCard>
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => void openStudent(item)}>
            <BotanicalCard>
              <Text style={{ fontSize: 17, fontWeight: "700", color: colors.textPrimary }}>
                {item.full_name}
              </Text>
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                {item.register_number ?? "ID unset"} · {item.department_code ?? "No dept"}{" "}
                {item.academic_year ? `· ${item.academic_year}` : ""}
              </Text>
              <View style={styles.metrics}>
                <Text style={{ fontSize: 12, color: colors.textPrimary }}>
                  Total: {item.total_submissions}
                </Text>
                <Text style={{ fontSize: 12, color: colors.success }}>
                  Approved: {item.approved_count}
                </Text>
                <Text style={{ fontSize: 12, color: colors.warning }}>
                  Pending: {item.pending_count}
                </Text>
              </View>
            </BotanicalCard>
          </Pressable>
        )}
      />

      <Modal visible={selected !== null} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={{ fontSize: 20, fontWeight: "700", color: colors.textPrimary }}>
              {selected?.full_name}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textMuted, marginBottom: 12 }}>
              Contribution History (read-only)
            </Text>
            <ScrollView style={{ maxHeight: 320 }}>
              {contribs.length === 0 ? (
                <Text style={{ fontSize: 13, color: colors.textSecondary }}>
                  No submissions recorded.
                </Text>
              ) : (
                contribs.map((c) => (
                  <View key={c.id} style={[styles.cRow, { borderTopColor: colors.border }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: "700", color: colors.textPrimary }}>
                        {c.common_name}
                      </Text>
                      <Text style={{ fontSize: 11, fontStyle: "italic", color: colors.textSecondary }}>
                        {c.scientific_name} · {c.submission_code}
                      </Text>
                    </View>
                    <StatusPill status={c.status as never} />
                  </View>
                ))
              )}
            </ScrollView>
            <AnimatedButton title="Close" variant="outline" onPress={() => setSelected(null)} style={{ marginTop: 14 }} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 14, gap: 12, paddingBottom: 32 },
  metrics: { flexDirection: "row", gap: 14, marginTop: 10 },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  modalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  cRow: { flexDirection: "row", alignItems: "center", borderTopWidth: 1, paddingVertical: 10 },
});
