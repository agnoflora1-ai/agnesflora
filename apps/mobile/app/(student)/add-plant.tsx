import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as FileSystem from "expo-file-system";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import {
  MEDICINAL_DISCLAIMER,
  PLANT_CATEGORIES,
  PLANT_CATEGORY_LABELS,
  SUBMISSION_IMAGE_TYPES,
} from "@agnesflora/constants";
import type {
  ConservationStatus,
  PlantCategory,
  PlantSubmissionPayload,
  SubmissionImageRecord,
  SubmissionImageType,
} from "@agnesflora/shared-types";
import { plantSubmissionFinalSchema } from "@agnesflora/validation";
import { useAuth } from "@/auth/AuthContext";
import {
  type PublicLocationOption,
  createStudentPlantDraft,
  deleteStudentPlantImage,
  fetchPublicFilterOptions,
  fetchPublicLocations,
  fetchStudentPlantDetail,
  resubmitStudentPlant,
  submitStudentPlant,
  updateStudentPlantDraft,
  uploadStudentPlantImage,
} from "@/lib/api";
import {
  getOfflineDraft,
  markDraftSynced,
  upsertOfflineDraft,
} from "@/lib/sqlite";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";

const DEFAULT_HABITATS = [
  "Tropical",
  "Coastal",
  "Garden",
  "Shade",
  "Full Sun",
  "Semi-shade",
  "Wetland",
  "Grassland",
  "Forest",
];

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

const MAX_BYTES = 10 * 1024 * 1024;
const STEP_TITLES = [
  "Identification",
  "Classification",
  "Description",
  "Habitat",
  "Uses",
  "Location",
  "Photographs",
  "Review",
] as const;

interface LocalPhoto {
  localId: string;
  uri: string;
  name: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  fileSizeBytes: number;
  imageType: SubmissionImageType;
  caption: string;
  status: "pending" | "uploading" | "uploaded" | "failed";
  error?: string;
  serverRecord?: SubmissionImageRecord;
}

function makeUuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function FormField({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  required = false,
  keyboardType = "default",
}: {
  label: string;
  value?: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  multiline?: boolean;
  required?: boolean;
  keyboardType?: "default" | "numeric" | "decimal-pad";
}) {
  const { colors } = useAppTheme();
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {label} {required ? <Text style={{ color: colors.danger }}>*</Text> : "(optional)"}
      </Text>
      <TextInput
        value={value ?? ""}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        keyboardType={keyboardType}
        textAlignVertical={multiline ? "top" : "center"}
        style={[
          styles.input,
          multiline ? { minHeight: 84, paddingTop: 10 } : null,
          {
            color: colors.textPrimary,
            borderColor: colors.border,
            backgroundColor: colors.background,
          },
        ]}
      />
    </View>
  );
}

export default function AddPlantWizardScreen() {
  const { editId, localDraftId } = useLocalSearchParams<{
    editId?: string;
    localDraftId?: string;
  }>();
  const { profile, session } = useAuth();
  const { colors } = useAppTheme();

  const [step, setStep] = useState(0);
  const [clientDraftId, setClientDraftId] = useState<string>(() => localDraftId || makeUuid());
  const [serverPlantId, setServerPlantId] = useState<string | null>(editId ?? null);
  const [serverStatus, setServerStatus] = useState<string>("DRAFT");
  const [submittedResult, setSubmittedResult] = useState<{ code: string; status: string } | null>(null);

  const [form, setForm] = useState<PlantSubmissionPayload>({
    common_name: "",
    scientific_name: "",
    category: "OTHER",
    origin_type: "UNKNOWN",
    conservation_status: "UNKNOWN",
  });
  const [latText, setLatText] = useState("");
  const [lngText, setLngText] = useState("");
  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const [locations, setLocations] = useState<PublicLocationOption[]>([]);
  const [selectedZoneCode, setSelectedZoneCode] = useState<string>("__NEW__");
  const [familyOptions, setFamilyOptions] = useState<string[]>([]);
  const [habitatOptions, setHabitatOptions] = useState<string[]>(DEFAULT_HABITATS);
  const [loadingInit, setLoadingInit] = useState(Boolean(editId || localDraftId));
  const [saving, setSaving] = useState(false);
  const [autosaveNote, setAutosaveNote] = useState<string | null>(null);
  const uploadingRef = useRef(false);

  const progressStyle = useAnimatedStyle(() => ({
    width: withTiming(`${((step + 1) / STEP_TITLES.length) * 100}%`, { duration: 260 }),
  }));

  // Load existing server or local draft
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (editId && session?.access_token) {
          const res = await fetchStudentPlantDetail(session.access_token, editId);
          if (!active) return;
          const d = res.data;
          setServerPlantId(d.id);
          setServerStatus(d.status);
          if (d.client_draft_id) setClientDraftId(d.client_draft_id);
          setForm(d.payload);
          if (d.payload.latitude != null) setLatText(String(d.payload.latitude));
          if (d.payload.longitude != null) setLngText(String(d.payload.longitude));
          setPhotos(
            d.images.map((img) => ({
              localId: img.id,
              uri: img.signed_url ?? "",
              name: img.original_filename ?? "photo.jpg",
              mimeType: img.mime_type,
              fileSizeBytes: img.file_size_bytes,
              imageType: img.image_type,
              caption: img.caption ?? "",
              status: "uploaded",
              serverRecord: img,
            }))
          );
        } else if (localDraftId) {
          const local = await getOfflineDraft(localDraftId);
          if (!active || !local) return;
          const p = local.payload as unknown as PlantSubmissionPayload;
          setClientDraftId(local.client_draft_id);
          setForm({
            ...p,
            common_name: p.common_name ?? "",
            scientific_name: p.scientific_name ?? "",
          });
          if (p.latitude != null) setLatText(String(p.latitude));
          if (p.longitude != null) setLngText(String(p.longitude));
        }
      } catch (err) {
        Alert.alert("Load Failed", err instanceof Error ? err.message : "Could not load draft.");
      } finally {
        if (active) setLoadingInit(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [editId, localDraftId, session?.access_token]);

  useEffect(() => {
    let active = true;
    fetchPublicLocations()
      .then((res) => {
        if (active && res.data?.length) setLocations(res.data);
      })
      .catch(() => undefined);
    fetchPublicFilterOptions()
      .then((res) => {
        if (!active) return;
        if (res.data?.families) setFamilyOptions(res.data.families);
        const merged = Array.from(
          new Set([...(res.data?.habitats ?? []), ...DEFAULT_HABITATS])
        ).sort();
        setHabitatOptions(merged);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handlePickZone = (zoneCode: string) => {
    setSelectedZoneCode(zoneCode);
    if (zoneCode === "__NEW__") {
      setField("college_block", "");
      setField("garden_area", "");
      return;
    }
    const found = locations.find((z) => z.zone_code === zoneCode);
    if (found) {
      setField("garden_area", found.zone_name);
      setField("college_block", found.building_or_block ?? "");
      if (found.latitude != null && !latText.trim()) setLatText(String(found.latitude));
      if (found.longitude != null && !lngText.trim()) setLngText(String(found.longitude));
    }
  };

  const nearbyExistingZone = useMemo(() => {
    if (selectedZoneCode !== "__NEW__") return null;
    const lat = Number(latText);
    const lng = Number(lngText);
    if (!latText.trim() || !lngText.trim() || Number.isNaN(lat) || Number.isNaN(lng)) return null;
    for (const z of locations) {
      if (z.latitude == null || z.longitude == null) continue;
      const dist = distanceMeters(lat, lng, z.latitude, z.longitude);
      if (dist <= 15) return { zone: z, dist: Math.round(dist) };
    }
    return null;
  }, [selectedZoneCode, latText, lngText, locations]);

  const parsedPayload = useMemo<PlantSubmissionPayload>(() => {
    const lat = latText.trim() ? Number(latText.trim()) : null;
    const lng = lngText.trim() ? Number(lngText.trim()) : null;
    return {
      ...form,
      latitude: lat !== null && Number.isFinite(lat) ? lat : null,
      longitude: lng !== null && Number.isFinite(lng) ? lng : null,
    };
  }, [form, latText, lngText]);

  // Debounced SQLite autosave (never marks offline draft as submitted!)
  useEffect(() => {
    if (loadingInit || submittedResult || !profile?.user_id) return;
    if (!parsedPayload.common_name && !parsedPayload.scientific_name && !parsedPayload.general_description) {
      return;
    }
    const timer = setTimeout(() => {
      upsertOfflineDraft({
        client_draft_id: clientDraftId,
        owner_id: profile.user_id,
        payload: parsedPayload as unknown as Record<string, unknown>,
        sync_status: "PENDING",
        retry_count: 0,
        updated_at: new Date().toISOString(),
      })
        .then(() => setAutosaveNote("Autosaved locally on device"))
        .catch(() => undefined);
    }, 900);
    return () => clearTimeout(timer);
  }, [clientDraftId, loadingInit, parsedPayload, profile?.user_id, submittedResult]);

  const setField = <K extends keyof PlantSubmissionPayload>(key: K, value: PlantSubmissionPayload[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const ensureServerDraft = async (): Promise<string> => {
    if (!session?.access_token) {
      throw new Error("You must be signed in to save to the server.");
    }
    if (serverPlantId) {
      await updateStudentPlantDraft(session.access_token, serverPlantId, parsedPayload);
      return serverPlantId;
    }
    const res = await createStudentPlantDraft(
      session.access_token,
      parsedPayload,
      clientDraftId
    );
    setServerPlantId(res.data.id);
    setServerStatus(res.data.status);
    await markDraftSynced(clientDraftId);
    return res.data.id;
  };

  const processAndAddAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    try {
      // Compress oversized photos without destroying quality (max width 1600px, JPEG 0.82)
      const info = await FileSystem.getInfoAsync(asset.uri);
      const rawSize = info.exists && "size" in info ? Number(info.size ?? 0) : 0;
      let finalUri = asset.uri;
      let finalMime: "image/jpeg" | "image/png" | "image/webp" = "image/jpeg";
      let finalSize = rawSize;

      if (rawSize > 1.8 * 1024 * 1024 || (asset.width ?? 0) > 1800) {
        const manipulated = await ImageManipulator.manipulateAsync(
          asset.uri,
          [{ resize: { width: Math.min(1600, asset.width || 1600) } }],
          { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG }
        );
        finalUri = manipulated.uri;
        finalMime = "image/jpeg";
        const newInfo = await FileSystem.getInfoAsync(finalUri);
        finalSize = newInfo.exists && "size" in newInfo ? Number(newInfo.size ?? 0) : rawSize;
      } else if (asset.mimeType === "image/png") {
        finalMime = "image/png";
      } else if (asset.mimeType === "image/webp") {
        finalMime = "image/webp";
      }

      if (finalSize > MAX_BYTES) {
        Alert.alert("Photo Too Large", "Each photograph must be 10 MB or smaller after compression.");
        return;
      }

      const ext = finalMime === "image/png" ? "png" : finalMime === "image/webp" ? "webp" : "jpg";
      setPhotos((prev) => [
        ...prev,
        {
          localId: makeUuid(),
          uri: finalUri,
          name: asset.fileName ?? `plant-${Date.now()}.${ext}`,
          mimeType: finalMime,
          fileSizeBytes: finalSize,
          imageType: "WHOLE_PLANT",
          caption: "",
          status: "pending",
        },
      ]);
    } catch (err) {
      Alert.alert("Photo Error", err instanceof Error ? err.message : "Could not process photo.");
    }
  };

  const pickPhoto = async (mode: "camera" | "gallery") => {
    const perm =
      mode === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission Required", `Please allow ${mode} permission to attach photographs.`);
      return;
    }
    const result =
      mode === "camera"
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ["images"],
            allowsMultipleSelection: true,
            quality: 0.9,
          });
    if (result.canceled) return;
    for (const asset of result.assets) {
      await processAndAddAsset(asset);
    }
  };

  const uploadSinglePhoto = async (photo: LocalPhoto, targetPlantId: string) => {
    if (!session?.access_token) return;
    setPhotos((prev) =>
      prev.map((p) => (p.localId === photo.localId ? { ...p, status: "uploading", error: undefined } : p))
    );
    try {
      const res = await uploadStudentPlantImage(session.access_token, targetPlantId, {
        uri: photo.uri,
        name: photo.name,
        mimeType: photo.mimeType,
        imageType: photo.imageType,
        caption: photo.caption,
      });
      setPhotos((prev) =>
        prev.map((p) =>
          p.localId === photo.localId
            ? { ...p, status: "uploaded", serverRecord: res.data, error: undefined }
            : p
        )
      );
    } catch (err) {
      setPhotos((prev) =>
        prev.map((p) =>
          p.localId === photo.localId
            ? { ...p, status: "failed", error: err instanceof Error ? err.message : "Upload failed" }
            : p
        )
      );
      throw err;
    }
  };

  const uploadAllPendingPhotos = async (targetPlantId: string) => {
    if (uploadingRef.current) return;
    uploadingRef.current = true;
    try {
      for (const photo of photos) {
        if (photo.status === "pending" || photo.status === "failed") {
          await uploadSinglePhoto(photo, targetPlantId);
        }
      }
    } finally {
      uploadingRef.current = false;
    }
  };

  const handleSaveDraft = async () => {
    setSaving(true);
    try {
      if (profile?.user_id) {
        await upsertOfflineDraft({
          client_draft_id: clientDraftId,
          owner_id: profile.user_id,
          payload: parsedPayload as unknown as Record<string, unknown>,
          sync_status: "PENDING",
          retry_count: 0,
          updated_at: new Date().toISOString(),
        });
      }
      const id = await ensureServerDraft();
      await uploadAllPendingPhotos(id);
      Alert.alert("Draft Saved", "Your plant draft has been safely saved on the server.");
    } catch (err) {
      Alert.alert(
        "Saved Locally Only",
        `Could not sync to server (${err instanceof Error ? err.message : "offline"}). Your draft remains safe in SQLite.`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = () => {
    const check = plantSubmissionFinalSchema.safeParse(parsedPayload);
    if (!check.success) {
      Alert.alert("Missing Required Info", check.error.issues[0]?.message ?? "Check Step 1.");
      setStep(0);
      return;
    }

    Alert.alert(
      serverStatus === "REJECTED" ? "Resubmit Plant Record?" : "Submit for Faculty Verification?",
      "Once submitted, you cannot edit this record unless faculty requests revisions.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: serverStatus === "REJECTED" ? "Resubmit" : "Submit",
          onPress: async () => {
            if (!session?.access_token) return;
            setSaving(true);
            try {
              const id = await ensureServerDraft();
              await uploadAllPendingPhotos(id);
              const res =
                serverStatus === "REJECTED"
                  ? await resubmitStudentPlant(session.access_token, id)
                  : await submitStudentPlant(session.access_token, id);
              await markDraftSynced(clientDraftId);
              setSubmittedResult({
                code: res.data.submission_code,
                status: res.data.status,
              });
            } catch (err) {
              Alert.alert(
                "Submission Failed",
                err instanceof Error ? err.message : "Please retry when online."
              );
            } finally {
              setSaving(false);
            }
          },
        },
      ]
    );
  };

  const removePhoto = async (photo: LocalPhoto) => {
    if (photo.serverRecord && serverPlantId && session?.access_token) {
      await deleteStudentPlantImage(session.access_token, serverPlantId, photo.serverRecord.id).catch(
        () => undefined
      );
    }
    setPhotos((prev) => prev.filter((p) => p.localId !== photo.localId));
  };

  if (loadingInit) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (submittedResult) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: 22 }]}>
        <BotanicalCard>
          <View style={{ alignItems: "center" }}>
            <Ionicons name="checkmark-circle" size={56} color={colors.success} />
            <Text style={[styles.successTitle, { color: colors.textPrimary }]}>
              Submitted for Verification
            </Text>
            <Text style={[styles.codeBadge, { color: colors.accent }]}>
              Plant ID: {submittedResult.code}
            </Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, textAlign: "center", marginTop: 8 }}>
              Status: {submittedResult.status}. You will be notified once faculty reviews your record.
            </Text>
            <AnimatedButton
              title="View My Plants"
              onPress={() => router.replace("/(student)/my-plants")}
              style={{ width: "100%", marginTop: 18 }}
            />
          </View>
        </BotanicalCard>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: colors.background }}
    >
      {/* Progress Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={styles.headerTop}>
          <Text style={[styles.stepCounter, { color: colors.accent }]}>
            Step {step + 1} of {STEP_TITLES.length} · {STEP_TITLES[step]}
          </Text>
          {autosaveNote ? (
            <Text style={{ fontSize: 10, color: colors.textMuted }}>{autosaveNote}</Text>
          ) : null}
        </View>
        <View style={[styles.track, { backgroundColor: colors.surfaceElevated }]}>
          <Animated.View style={[styles.fill, { backgroundColor: colors.accent }, progressStyle]} />
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <BotanicalCard>
          {step === 0 && (
            <>
              <FormField label="Common Name" required value={form.common_name} onChangeText={(v) => setField("common_name", v)} placeholder="e.g. Neem" />
              <FormField label="Scientific Name" required value={form.scientific_name} onChangeText={(v) => setField("scientific_name", v)} placeholder="e.g. Azadirachta indica" />
              <FormField label="Kannada Name" value={form.kannada_name} onChangeText={(v) => setField("kannada_name", v)} />
              <FormField label="Malayalam Name" value={form.malayalam_name} onChangeText={(v) => setField("malayalam_name", v)} />
              <FormField label="Hindi Name" value={form.hindi_name} onChangeText={(v) => setField("hindi_name", v)} />
              <FormField label="Other English / Local Names" value={form.other_names} onChangeText={(v) => setField("other_names", v)} />
              <Text style={[styles.label, { color: colors.textSecondary }]}>Plant Category</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                {PLANT_CATEGORIES.map((cat: PlantCategory) => {
                  const active = form.category === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setField("category", cat)}
                      style={[
                        styles.chip,
                        {
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accent : colors.background,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "600", color: active ? colors.accentForeground : colors.textSecondary }}>
                        {PLANT_CATEGORY_LABELS[cat]}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <FormField label="Growth Type" value={form.growth_type} onChangeText={(v) => setField("growth_type", v)} placeholder="Tree, Shrub, Climber, Herb..." />
            </>
          )}

          {step === 1 && (
            <>
              <Text style={[styles.helper, { color: colors.textMuted }]}>
                Enter verified taxonomy manually. Do not guess or invent scientific classifications.
              </Text>
              <FormField label="Kingdom" value={form.kingdom} onChangeText={(v) => setField("kingdom", v)} placeholder="Plantae" />
              <FormField label="Division" value={form.division} onChangeText={(v) => setField("division", v)} />
              <FormField label="Class" value={form.class_name} onChangeText={(v) => setField("class_name", v)} />
              <FormField label="Order" value={form.order_name} onChangeText={(v) => setField("order_name", v)} />
              <FormField label="Family" value={form.family} onChangeText={(v) => setField("family", v)} placeholder="Pick below or type new" />
              {familyOptions.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: -8, marginBottom: 12 }}>
                  {familyOptions.slice(0, 15).map((fam) => {
                    const active = (form.family ?? "").toLowerCase() === fam.toLowerCase();
                    return (
                      <Pressable
                        key={fam}
                        onPress={() => setField("family", fam)}
                        style={[
                          styles.chip,
                          {
                            borderColor: active ? colors.accent : colors.border,
                            backgroundColor: active ? colors.accent : colors.background,
                          },
                        ]}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "600", color: active ? colors.accentForeground : colors.textSecondary }}>
                          {fam}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
              <FormField label="Genus" value={form.genus} onChangeText={(v) => setField("genus", v)} />
              <FormField label="Species" value={form.species} onChangeText={(v) => setField("species", v)} />
            </>
          )}

          {step === 2 && (
            <>
              <FormField label="General Description" multiline value={form.general_description} onChangeText={(v) => setField("general_description", v)} />
              <FormField label="Leaf Characteristics" multiline value={form.leaf_characteristics} onChangeText={(v) => setField("leaf_characteristics", v)} />
              <FormField label="Flower Characteristics" multiline value={form.flower_characteristics} onChangeText={(v) => setField("flower_characteristics", v)} />
              <FormField label="Fruit Characteristics" multiline value={form.fruit_characteristics} onChangeText={(v) => setField("fruit_characteristics", v)} />
              <FormField label="Stem Characteristics" multiline value={form.stem_characteristics} onChangeText={(v) => setField("stem_characteristics", v)} />
              <FormField label="Root Characteristics" multiline value={form.root_characteristics} onChangeText={(v) => setField("root_characteristics", v)} />
              <FormField label="Flowering Season" value={form.flowering_season} onChangeText={(v) => setField("flowering_season", v)} />
              <FormField label="Special Identifying Characteristics" multiline value={form.special_characteristics} onChangeText={(v) => setField("special_characteristics", v)} />
            </>
          )}

          {step === 3 && (
            <>
              <FormField label="Habitat" value={form.habitat} onChangeText={(v) => setField("habitat", v)} placeholder="Pick below or type new" />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: -8, marginBottom: 14 }}>
                {habitatOptions.slice(0, 15).map((h) => {
                  const active = (form.habitat ?? "").toLowerCase() === h.toLowerCase();
                  return (
                    <Pressable
                      key={h}
                      onPress={() => setField("habitat", h)}
                      style={[
                        styles.chip,
                        {
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accent : colors.background,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "600", color: active ? colors.accentForeground : colors.textSecondary }}>
                        {h}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <FormField label="Native Region" value={form.native_region} onChangeText={(v) => setField("native_region", v)} />
              <Text style={[styles.label, { color: colors.textSecondary }]}>Origin Classification</Text>
              <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
                {(["NATIVE", "EXOTIC", "UNKNOWN"] as const).map((o) => {
                  const active = form.origin_type === o;
                  return (
                    <Pressable
                      key={o}
                      onPress={() => setField("origin_type", o)}
                      style={[
                        styles.chip,
                        { flex: 1, alignItems: "center", borderColor: active ? colors.accent : colors.border, backgroundColor: active ? colors.accent : colors.background },
                      ]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "700", color: active ? colors.accentForeground : colors.textSecondary }}>
                        {o}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <FormField label="Sunlight Requirements" value={form.sunlight_requirements} onChangeText={(v) => setField("sunlight_requirements", v)} />
              <FormField label="Watering Requirements" value={form.watering_requirements} onChangeText={(v) => setField("watering_requirements", v)} />
              <FormField label="Soil Type" value={form.soil_type} onChangeText={(v) => setField("soil_type", v)} />
              <FormField label="Growing Conditions" multiline value={form.growing_conditions} onChangeText={(v) => setField("growing_conditions", v)} />
              <Text style={[styles.label, { color: colors.textSecondary }]}>Conservation Status</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {(["UNKNOWN", "LEAST_CONCERN", "NEAR_THREATENED", "VULNERABLE", "ENDANGERED", "CRITICALLY_ENDANGERED", "CULTIVATED"] as ConservationStatus[]).map((cs) => {
                  const active = form.conservation_status === cs;
                  return (
                    <Pressable
                      key={cs}
                      onPress={() => setField("conservation_status", cs)}
                      style={[styles.chip, { borderColor: active ? colors.accent : colors.border, backgroundColor: active ? colors.accent : colors.background }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "600", color: active ? colors.accentForeground : colors.textSecondary }}>
                        {cs}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          )}

          {step === 4 && (
            <>
              <View style={[styles.disclaimer, { borderColor: colors.warning }]}>
                <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
                <Text style={{ flex: 1, fontSize: 11, lineHeight: 16, color: colors.textSecondary }}>
                  {MEDICINAL_DISCLAIMER}
                </Text>
              </View>
              <FormField label="Medicinal Uses" multiline value={form.medicinal_uses} onChangeText={(v) => setField("medicinal_uses", v)} />
              <FormField label="Ornamental Uses" multiline value={form.ornamental_uses} onChangeText={(v) => setField("ornamental_uses", v)} />
              <FormField label="Culinary Uses" multiline value={form.culinary_uses} onChangeText={(v) => setField("culinary_uses", v)} />
              <FormField label="Ecological Importance" multiline value={form.ecological_importance} onChangeText={(v) => setField("ecological_importance", v)} />
              <FormField label="Other Uses" multiline value={form.other_uses} onChangeText={(v) => setField("other_uses", v)} />
              <FormField label="Interesting Facts" multiline value={form.interesting_facts} onChangeText={(v) => setField("interesting_facts", v)} />
              <FormField label="Toxicity Information" multiline value={form.toxicity_info} onChangeText={(v) => setField("toxicity_info", v)} />
            </>
          )}

          {step === 5 && (
            <>
              <Text style={[styles.helper, { color: colors.textMuted }]}>
                Pick an existing campus zone to avoid duplicates, or choose + New Location to add one.
              </Text>
              {locations.length > 0 && (
                <>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Campus Garden Zone</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                    {locations.map((z) => {
                      const active = selectedZoneCode === z.zone_code;
                      return (
                        <Pressable
                          key={z.zone_code}
                          onPress={() => handlePickZone(z.zone_code)}
                          style={[
                            styles.chip,
                            {
                              borderColor: active ? colors.accent : colors.border,
                              backgroundColor: active ? colors.accent : colors.background,
                            },
                          ]}
                        >
                          <Text style={{ fontSize: 11, fontWeight: "600", color: active ? colors.accentForeground : colors.textSecondary }}>
                            {z.zone_name}
                          </Text>
                        </Pressable>
                      );
                    })}
                    <Pressable
                      onPress={() => handlePickZone("__NEW__")}
                      style={[
                        styles.chip,
                        {
                          borderColor: selectedZoneCode === "__NEW__" ? colors.accent : colors.border,
                          backgroundColor: selectedZoneCode === "__NEW__" ? colors.accent : colors.background,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "700", color: selectedZoneCode === "__NEW__" ? colors.accentForeground : colors.accent }}>
                        + New Location
                      </Text>
                    </Pressable>
                  </ScrollView>
                </>
              )}
              {(locations.length === 0 || selectedZoneCode === "__NEW__") && (
                <>
                  <FormField label="New College Block" value={form.college_block} onChangeText={(v) => setField("college_block", v)} />
                  <FormField label="New Garden / Campus Area" value={form.garden_area} onChangeText={(v) => setField("garden_area", v)} />
                </>
              )}
              {nearbyExistingZone && (
                <View style={[styles.disclaimer, { borderColor: colors.warning, marginBottom: 12 }]}>
                  <Ionicons name="location-outline" size={18} color={colors.warning} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                      Zone &ldquo;{nearbyExistingZone.zone.zone_name}&rdquo; is ~{nearbyExistingZone.dist} m away.
                    </Text>
                    <Pressable onPress={() => handlePickZone(nearbyExistingZone.zone.zone_code)} style={{ marginTop: 4 }}>
                      <Text style={{ fontSize: 11, fontWeight: "700", color: colors.accent }}>
                        Use existing zone →
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}
              <FormField label="Specific Location Description" multiline value={form.location_description} onChangeText={(v) => setField("location_description", v)} />
              <FormField label="Latitude" keyboardType="decimal-pad" value={latText} onChangeText={setLatText} placeholder="e.g. 12.8781" />
              <FormField label="Longitude" keyboardType="decimal-pad" value={lngText} onChangeText={setLngText} placeholder="e.g. 74.8555" />
            </>
          )}

          {step === 6 && (
            <>
              <Text style={[styles.helper, { color: colors.textMuted }]}>
                JPEG, PNG, or WebP · Max 10 MB each. Large images are compressed automatically.
              </Text>
              <View style={{ flexDirection: "row", gap: 10, marginBottom: 14 }}>
                <AnimatedButton title="Camera" variant="outline" onPress={() => void pickPhoto("camera")} style={{ flex: 1 }} />
                <AnimatedButton title="Gallery" variant="outline" onPress={() => void pickPhoto("gallery")} style={{ flex: 1 }} />
              </View>

              {photos.map((photo) => (
                <View key={photo.localId} style={[styles.photoRow, { borderColor: colors.border }]}>
                  {photo.uri ? <Image source={{ uri: photo.uri }} style={styles.photoThumb} /> : null}
                  <View style={{ flex: 1, gap: 6 }}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      {SUBMISSION_IMAGE_TYPES.map((t) => {
                        const active = photo.imageType === t.value;
                        return (
                          <Pressable
                            key={t.value}
                            onPress={() =>
                              setPhotos((prev) =>
                                prev.map((p) =>
                                  p.localId === photo.localId ? { ...p, imageType: t.value } : p
                                )
                              )
                            }
                            style={[
                              styles.miniChip,
                              {
                                borderColor: active ? colors.accent : colors.border,
                                backgroundColor: active ? colors.accent : "transparent",
                              },
                            ]}
                          >
                            <Text style={{ fontSize: 10, fontWeight: "700", color: active ? colors.accentForeground : colors.textSecondary }}>
                              {t.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                    <TextInput
                      value={photo.caption}
                      onChangeText={(txt) =>
                        setPhotos((prev) =>
                          prev.map((p) => (p.localId === photo.localId ? { ...p, caption: txt } : p))
                        )
                      }
                      placeholder="Caption (optional)"
                      placeholderTextColor={colors.textMuted}
                      style={[styles.captionInput, { borderColor: colors.border, color: colors.textPrimary }]}
                    />
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <Text style={{ fontSize: 11, color: photo.status === "failed" ? colors.danger : photo.status === "uploaded" ? colors.success : colors.textMuted }}>
                        {photo.status === "uploaded"
                          ? "Uploaded"
                          : photo.status === "uploading"
                            ? "Uploading..."
                            : photo.status === "failed"
                              ? `Failed: ${photo.error}`
                              : `Ready (${(photo.fileSizeBytes / 1024).toFixed(0)} KB)`}
                      </Text>
                      <View style={{ flexDirection: "row", gap: 12 }}>
                        {photo.status === "failed" && serverPlantId ? (
                          <Pressable onPress={() => void uploadSinglePhoto(photo, serverPlantId)}>
                            <Text style={{ fontSize: 11, fontWeight: "700", color: colors.accent }}>Retry</Text>
                          </Pressable>
                        ) : null}
                        <Pressable onPress={() => void removePhoto(photo)}>
                          <Text style={{ fontSize: 11, fontWeight: "700", color: colors.danger }}>Remove</Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                </View>
              ))}
            </>
          )}

          {step === 7 && (
            <View style={{ gap: 10 }}>
              <Text style={[styles.reviewTitle, { color: colors.textPrimary }]}>Review Submission</Text>
              {[
                { label: "Basic Identification", s: 0, text: `${parsedPayload.common_name || "—"} (${parsedPayload.scientific_name || "—"}) · ${parsedPayload.category}` },
                { label: "Classification", s: 1, text: `Family: ${parsedPayload.family || "—"} · Genus: ${parsedPayload.genus || "—"}` },
                { label: "Description", s: 2, text: parsedPayload.general_description || "Optional notes not provided." },
                { label: "Habitat", s: 3, text: `${parsedPayload.habitat || "—"} · ${parsedPayload.origin_type || "UNKNOWN"}` },
                { label: "Uses", s: 4, text: parsedPayload.medicinal_uses || parsedPayload.ecological_importance || "Optional notes not provided." },
                { label: "Campus Location", s: 5, text: `${parsedPayload.college_block || "—"} · ${parsedPayload.garden_area || "—"}` },
                { label: "Photographs", s: 6, text: `${photos.length} photo(s) attached` },
              ].map((sec) => (
                <View key={sec.label} style={[styles.reviewItem, { borderColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textMuted, textTransform: "uppercase" }}>
                      {sec.label}
                    </Text>
                    <Text style={{ fontSize: 13, color: colors.textPrimary, marginTop: 2 }} numberOfLines={2}>
                      {sec.text}
                    </Text>
                  </View>
                  <Pressable onPress={() => setStep(sec.s)}>
                    <Text style={{ fontSize: 12, fontWeight: "700", color: colors.accent }}>Edit</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </BotanicalCard>

        {/* Navigation Footer */}
        <View style={styles.navRow}>
          {step > 0 ? (
            <AnimatedButton
              title="Previous"
              variant="outline"
              onPress={() => setStep((s) => Math.max(0, s - 1))}
              style={{ flex: 1 }}
            />
          ) : null}
          {step < STEP_TITLES.length - 1 ? (
            <AnimatedButton
              title="Next"
              onPress={() => setStep((s) => Math.min(STEP_TITLES.length - 1, s + 1))}
              style={{ flex: 1 }}
            />
          ) : (
            <AnimatedButton
              title={serverStatus === "REJECTED" ? "Resubmit" : "Submit for Verification"}
              loading={saving}
              onPress={handleSubmit}
              style={{ flex: 1 }}
            />
          )}
        </View>

        <AnimatedButton
          title="Save as Draft"
          variant="outline"
          loading={saving}
          onPress={() => void handleSaveDraft()}
          style={{ marginTop: 10, marginBottom: 32 }}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: { borderBottomWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  headerTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  stepCounter: { fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.4 },
  track: { height: 6, borderRadius: 999, overflow: "hidden" },
  fill: { height: 6, borderRadius: 999 },
  scroll: { padding: 16 },
  label: { fontSize: 11, fontWeight: "700", textTransform: "uppercase", marginBottom: 5 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  helper: { fontSize: 12, lineHeight: 17, marginBottom: 14 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, marginRight: 6 },
  miniChip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4, marginRight: 5 },
  disclaimer: { flexDirection: "row", gap: 8, borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 14 },
  photoRow: { flexDirection: "row", gap: 10, borderWidth: 1, borderRadius: 14, padding: 10, marginBottom: 10 },
  photoThumb: { width: 70, height: 70, borderRadius: 10 },
  captionInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, fontSize: 12 },
  reviewTitle: { fontSize: 18, fontWeight: "700", marginBottom: 4 },
  reviewItem: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 12, padding: 12 },
  navRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  successTitle: { fontSize: 22, fontWeight: "700", marginTop: 10 },
  codeBadge: { fontSize: 16, fontWeight: "700", fontFamily: "monospace", marginTop: 6 },
});
