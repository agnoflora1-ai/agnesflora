import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/auth/AuthContext";
import {
  type AdminLocationRecord,
  MobileAPIError,
  createAdminLocation,
  deleteAdminLocation,
  fetchAdminLocations,
  updateAdminLocation,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";

function slugifyCode(val: string): string {
  return val
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}

export default function AdminLocationsScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [zones, setZones] = useState<AdminLocationRecord[]>([]);
  const [edits, setEdits] = useState<
    Record<string, { lat: string; lng: string; block: string }>
  >({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [newCode, setNewCode] = useState("");
  const [newBlock, setNewBlock] = useState("");
  const [newLat, setNewLat] = useState("");
  const [newLng, setNewLng] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    if (!session?.access_token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await fetchAdminLocations(session.access_token);
      setZones(res.data);
      const next: Record<string, { lat: string; lng: string; block: string }> = {};
      for (const z of res.data) {
        next[z.id] = {
          lat: z.latitude != null ? String(z.latitude) : "",
          lng: z.longitude != null ? String(z.longitude) : "",
          block: z.building_or_block ?? "",
        };
      }
      setEdits(next);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Could not load garden zones.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const submitCreate = async (allowNearby: boolean) => {
    if (!session?.access_token) return;
    const code = (newCode.trim() || slugifyCode(newName)).toUpperCase();
    if (newName.trim().length < 2 || code.length < 2) {
      Alert.alert("Validation", "Zone name and code (min 2 chars) are required.");
      return;
    }
    setCreating(true);
    try {
      await createAdminLocation(session.access_token, {
        zone_code: code,
        zone_name: newName.trim(),
        building_or_block: newBlock.trim() || null,
        description: newDesc.trim() || null,
        latitude: newLat.trim() ? Number(newLat) : null,
        longitude: newLng.trim() ? Number(newLng) : null,
        is_public: true,
        allow_nearby_coordinates: allowNearby,
      });
      setNewName("");
      setNewCode("");
      setNewBlock("");
      setNewLat("");
      setNewLng("");
      setNewDesc("");
      Alert.alert("Added", `Garden zone "${code}" created. Campus map updated.`);
      await load();
    } catch (err) {
      if (err instanceof MobileAPIError && err.code === "DUPLICATE_LOCATION_COORDINATES") {
        Alert.alert("Nearby Zone Found", err.message, [
          { text: "Cancel", style: "cancel" },
          { text: "Create Anyway", onPress: () => void submitCreate(true) },
        ]);
      } else {
        Alert.alert("Error", err instanceof Error ? err.message : "Could not add zone.");
      }
    } finally {
      setCreating(false);
    }
  };

  const handleSaveZone = async (z: AdminLocationRecord, allowNearby = false) => {
    if (!session?.access_token) return;
    const draft = edits[z.id];
    if (!draft) return;
    const lat = draft.lat.trim() ? Number(draft.lat) : null;
    const lng = draft.lng.trim() ? Number(draft.lng) : null;
    if (
      (lat != null && (Number.isNaN(lat) || lat < -90 || lat > 90)) ||
      (lng != null && (Number.isNaN(lng) || lng < -180 || lng > 180))
    ) {
      Alert.alert("Invalid GPS", "Latitude: -90..90, Longitude: -180..180.");
      return;
    }
    setBusyId(z.id);
    try {
      await updateAdminLocation(session.access_token, z.id, {
        building_or_block: draft.block.trim() || null,
        latitude: lat,
        longitude: lng,
        clear_coordinates: lat === null && lng === null,
        allow_nearby_coordinates: allowNearby,
      });
      Alert.alert("Saved", `Updated GPS coordinates for "${z.zone_name}".`);
      await load();
    } catch (err) {
      if (err instanceof MobileAPIError && err.code === "DUPLICATE_LOCATION_COORDINATES") {
        Alert.alert("Nearby Zone Found", err.message, [
          { text: "Cancel", style: "cancel" },
          { text: "Save Anyway", onPress: () => void handleSaveZone(z, true) },
        ]);
      } else {
        Alert.alert("Error", err instanceof Error ? err.message : "Save failed.");
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (z: AdminLocationRecord) => {
    if (!session?.access_token) return;
    Alert.alert(
      "Delete Garden Zone?",
      `Delete "${z.zone_name}"? Linked plants stay intact with location cleared.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setBusyId(z.id);
            try {
              await deleteAdminLocation(session.access_token!, z.id);
              await load();
            } catch (err) {
              Alert.alert("Error", err instanceof Error ? err.message : "Delete failed.");
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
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
      <BotanicalCard>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Add Campus Garden Zone</Text>
        <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 10 }}>
          Zones with verified GPS coordinates appear directly on the public /campus-map.
        </Text>
        <TextInput
          value={newName}
          onChangeText={(v) => {
            setNewName(v);
            if (!newCode) setNewCode(slugifyCode(v));
          }}
          placeholder="Zone Name (e.g. Main Quad Garden)"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
        />
        <TextInput
          value={newCode}
          onChangeText={(v) => setNewCode(slugifyCode(v))}
          placeholder="Zone Code (e.g. MAIN_QUAD)"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
        />
        <TextInput
          value={newBlock}
          onChangeText={setNewBlock}
          placeholder="College Block (optional)"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
        />
        <View style={styles.row}>
          <TextInput
            value={newLat}
            onChangeText={setNewLat}
            keyboardType="decimal-pad"
            placeholder="Latitude (e.g. 12.8736)"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { flex: 1, borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
          />
          <TextInput
            value={newLng}
            onChangeText={setNewLng}
            keyboardType="decimal-pad"
            placeholder="Longitude (e.g. 74.8421)"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { flex: 1, borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
          />
        </View>
        <TextInput
          value={newDesc}
          onChangeText={setNewDesc}
          placeholder="Short description (optional)"
          placeholderTextColor={colors.textMuted}
          style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
        />
        <AnimatedButton title="Add Garden Zone" loading={creating} onPress={() => void submitCreate(false)} />
      </BotanicalCard>

      <Text style={[styles.section, { color: colors.textSecondary }]}>
        Existing Zones ({zones.length})
      </Text>

      {zones.length === 0 ? (
        <BotanicalCard>
          <Text style={{ fontSize: 13, color: colors.textMuted }}>
            No garden zones recorded yet. Add one above.
          </Text>
        </BotanicalCard>
      ) : (
        zones.map((z) => {
          const draft = edits[z.id] ?? { lat: "", lng: "", block: "" };
          const hasGps = z.latitude != null && z.longitude != null;
          return (
            <BotanicalCard key={z.id} style={{ marginBottom: 12 }}>
              <View style={styles.headerRow}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                  <Ionicons
                    name="location"
                    size={16}
                    color={hasGps ? colors.success : colors.warning}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: colors.textPrimary }}>
                      {z.zone_name}
                    </Text>
                    <Text style={{ fontSize: 10, fontFamily: "monospace", color: colors.textMuted }}>
                      {z.zone_code}
                    </Text>
                  </View>
                </View>
                <Pressable onPress={() => handleDelete(z)} disabled={busyId === z.id}>
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </Pressable>
              </View>

              <View style={[styles.row, { marginTop: 10 }]}>
                <TextInput
                  value={draft.lat}
                  onChangeText={(v) =>
                    setEdits((p) => ({ ...p, [z.id]: { ...draft, lat: v } }))
                  }
                  keyboardType="decimal-pad"
                  placeholder="Latitude"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.input, { flex: 1, marginBottom: 0, borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
                />
                <TextInput
                  value={draft.lng}
                  onChangeText={(v) =>
                    setEdits((p) => ({ ...p, [z.id]: { ...draft, lng: v } }))
                  }
                  keyboardType="decimal-pad"
                  placeholder="Longitude"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.input, { flex: 1, marginBottom: 0, borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
                />
              </View>
              <TextInput
                value={draft.block}
                onChangeText={(v) =>
                  setEdits((p) => ({ ...p, [z.id]: { ...draft, block: v } }))
                }
                placeholder="College Block"
                placeholderTextColor={colors.textMuted}
                style={[styles.input, { marginTop: 8, borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background }]}
              />
              <AnimatedButton
                title="Save Zone"
                variant="outline"
                loading={busyId === z.id}
                onPress={() => void handleSaveZone(z)}
              />
            </BotanicalCard>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 36 },
  title: { fontSize: 17, fontWeight: "700", marginBottom: 4 },
  section: { fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 1, marginTop: 18, marginBottom: 10 },
  row: { flexDirection: "row", gap: 8 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, marginBottom: 8 },
});
