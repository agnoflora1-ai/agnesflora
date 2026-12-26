import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { AdminUserRecord, AppRole } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import {
  adminChangeUserRole,
  adminSetUserStatus,
  createAdminUser,
  fetchAdminUsers,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { EmptyState, RoleBadge } from "@/components/UIElements";

const ROLE_FILTERS: Array<{ label: string; value: AppRole | "" }> = [
  { label: "All", value: "" },
  { label: "Students", value: "STUDENT" },
  { label: "Teachers", value: "TEACHER" },
  { label: "Admins", value: "SUPER_ADMIN" },
];

export default function AdminUsersScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<AppRole | "">("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [newRole, setNewRole] = useState<"STUDENT" | "TEACHER">("STUDENT");
  const [dept, setDept] = useState("");
  const [regId, setRegId] = useState("");
  const [initialPassword, setInitialPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const generatePassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*";
    let pw = "";
    for (let i = 0; i < 14; i += 1) {
      pw += chars[Math.floor(Math.random() * chars.length)] ?? "A";
    }
    setInitialPassword(pw);
  };

  const [selected, setSelected] = useState<AdminUserRecord | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    if (!session?.access_token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await fetchAdminUsers(session.access_token, {
        search: search.trim() || undefined,
        role: roleFilter,
      });
      setUsers(res.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [roleFilter, search, session?.access_token]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => clearTimeout(t);
  }, [load]);

  const handleCreate = async () => {
    if (!session?.access_token || !email.trim() || !fullName.trim()) {
      Alert.alert("Validation", "Email and full name are required.");
      return;
    }
    const trimmedPw = initialPassword.trim();
    if (trimmedPw && trimmedPw.length < 8) {
      Alert.alert("Weak Password", "Initial password must be at least 8 characters (or leave blank for email invite).");
      return;
    }
    setBusy(true);
    try {
      await createAdminUser(session.access_token, {
        email: email.trim(),
        full_name: fullName.trim(),
        role: newRole,
        department_code: dept.trim() || undefined,
        register_number: regId.trim() || undefined,
        initial_password: trimmedPw || undefined,
      });
      setCreateOpen(false);
      setEmail("");
      setFullName("");
      setDept("");
      setRegId("");
      setInitialPassword("");
      Alert.alert(
        trimmedPw ? "Account Created" : "Invited",
        trimmedPw
          ? `User created with the initial password you set. They can change it anytime from Profile → Change Password.`
          : "Account provisioned via secure Supabase invite email."
      );
      await load();
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Could not create user.");
    } finally {
      setBusy(false);
    }
  };

  const handleStatus = async (action: "activate" | "suspend" | "deactivate") => {
    if (!session?.access_token || !selected) return;
    setBusy(true);
    try {
      await adminSetUserStatus(session.access_token, selected.id, action, reason.trim());
      setSelected(null);
      setReason("");
      await load();
    } catch (err) {
      Alert.alert("Blocked", err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleChangeRole = (targetRole: AppRole) => {
    if (!session?.access_token || !selected) return;
    const isPromoAdmin = targetRole === "SUPER_ADMIN";
    Alert.alert(
      "Confirm Role Change",
      `Change ${selected.full_name} to ${targetRole}?${isPromoAdmin ? " This grants full system-wide administrative control." : ""}`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Confirm",
          onPress: async () => {
            setBusy(true);
            try {
              await adminChangeUserRole(session.access_token!, selected.id, {
                new_role: targetRole,
                confirm_promotion: isPromoAdmin,
                reason: reason.trim() || undefined,
              });
              setSelected(null);
              await load();
            } catch (err) {
              Alert.alert("Blocked", err instanceof Error ? err.message : "Role change failed.");
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={styles.top}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search name, email, or ID..."
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { flex: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.textPrimary }]}
        />
        <AnimatedButton title="+ Invite" onPress={() => setCreateOpen(true)} />
      </View>

      <View style={styles.filters}>
        {ROLE_FILTERS.map((f) => {
          const active = roleFilter === f.value;
          return (
            <Pressable
              key={f.label}
              onPress={() => setRoleFilter(f.value)}
              style={[
                styles.chip,
                { borderColor: active ? colors.accent : colors.border, backgroundColor: active ? colors.accent : colors.surface },
              ]}
            >
              <Text style={{ fontSize: 11, fontWeight: "700", color: active ? colors.accentForeground : colors.textSecondary }}>
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {loading ? (
        <View style={styles.center}><ActivityIndicator color={colors.accent} /></View>
      ) : (
        <FlatList
          data={users}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
          ListEmptyComponent={
            <BotanicalCard>
              <EmptyState icon="people-outline" title="No Users Found" description="Provision students or teachers with the + Invite button." />
            </BotanicalCard>
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => setSelected(item)}>
              <BotanicalCard>
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 16, fontWeight: "700", color: colors.textPrimary }}>{item.full_name}</Text>
                  <Text style={{ fontSize: 10, fontWeight: "700", color: item.is_active ? colors.success : colors.danger }}>
                    {item.account_status}
                  </Text>
                </View>
                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>{item.email}</Text>
                <View style={{ marginTop: 8, flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <RoleBadge role={item.role_code} />
                  {item.department_code ? (
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>{item.department_code}</Text>
                  ) : null}
                </View>
              </BotanicalCard>
            </Pressable>
          )}
        />
      )}

      {/* Invite User Modal */}
      <Modal visible={createOpen} transparent animationType="slide" onRequestClose={() => setCreateOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={{ fontSize: 18, fontWeight: "700", color: colors.textPrimary, marginBottom: 10 }}>
              Invite Authorized User
            </Text>
            <TextInput value={fullName} onChangeText={setFullName} placeholder="Full Name" placeholderTextColor={colors.textMuted} style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginBottom: 8 }]} />
            <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Institutional Email" placeholderTextColor={colors.textMuted} style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginBottom: 8 }]} />
            <TextInput value={dept} onChangeText={setDept} placeholder="Department Code (optional)" placeholderTextColor={colors.textMuted} style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginBottom: 8 }]} />
            <TextInput value={regId} onChangeText={setRegId} placeholder="Student / Staff ID (optional)" placeholderTextColor={colors.textMuted} style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginBottom: 8 }]} />
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 10, alignItems: "center" }}>
              <TextInput
                value={initialPassword}
                onChangeText={setInitialPassword}
                autoCapitalize="none"
                placeholder="Initial Password (optional, min 8)"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { flex: 1, borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
              />
              <Pressable onPress={generatePassword} style={[styles.chip, { borderColor: colors.accent, paddingVertical: 10 }]}>
                <Text style={{ fontSize: 11, fontWeight: "700", color: colors.accent }}>Generate</Text>
              </Pressable>
            </View>
            {initialPassword ? (
              <Text selectable style={{ fontSize: 11, color: colors.textSecondary, marginBottom: 8 }}>
                Generated (long-press to copy): {initialPassword}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
              {(["STUDENT", "TEACHER"] as const).map((r) => (
                <Pressable key={r} onPress={() => setNewRole(r)} style={[styles.chip, { flex: 1, alignItems: "center", borderColor: newRole === r ? colors.accent : colors.border, backgroundColor: newRole === r ? colors.accent : "transparent" }]}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: newRole === r ? colors.accentForeground : colors.textPrimary }}>{r}</Text>
                </Pressable>
              ))}
            </View>
            <AnimatedButton title={initialPassword.trim() ? "Create Account" : "Send Secure Invite"} loading={busy} onPress={() => void handleCreate()} />
            <AnimatedButton title="Cancel" variant="outline" onPress={() => setCreateOpen(false)} style={{ marginTop: 8 }} />
          </View>
        </View>
      </Modal>

      {/* Manage User Modal */}
      <Modal visible={selected !== null} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={{ fontSize: 19, fontWeight: "700", color: colors.textPrimary }}>{selected?.full_name}</Text>
            <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 10 }}>{selected?.email} · {selected?.role_code}</Text>
            <TextInput value={reason} onChangeText={setReason} placeholder="Admin reason (logged in audit trail)" placeholderTextColor={colors.textMuted} style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginBottom: 10 }]} />
            <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textMuted, marginBottom: 6 }}>CHANGE ROLE</Text>
            <View style={{ flexDirection: "row", gap: 6, marginBottom: 12 }}>
              {(["STUDENT", "TEACHER", "SUPER_ADMIN"] as AppRole[]).map((r) => (
                <Pressable key={r} onPress={() => handleChangeRole(r)} style={[styles.chip, { flex: 1, alignItems: "center", borderColor: colors.border }]}>
                  <Text style={{ fontSize: 10, fontWeight: "700", color: colors.textPrimary }}>{r}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <AnimatedButton title="Activate" variant="outline" loading={busy} onPress={() => void handleStatus("activate")} style={{ flex: 1 }} />
              <AnimatedButton title="Suspend" variant="danger" loading={busy} onPress={() => void handleStatus("suspend")} style={{ flex: 1 }} />
            </View>
            <AnimatedButton title="Deactivate" variant="danger" loading={busy} onPress={() => void handleStatus("deactivate")} style={{ marginTop: 8 }} />
            <AnimatedButton title="Close" variant="outline" onPress={() => setSelected(null)} style={{ marginTop: 8 }} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", padding: 14, paddingBottom: 8, gap: 10, alignItems: "center" },
  filters: { flexDirection: "row", paddingHorizontal: 14, gap: 6, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 14, gap: 10, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  modalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
});
