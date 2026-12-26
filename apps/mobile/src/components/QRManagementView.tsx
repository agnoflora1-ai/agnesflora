import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { PlantQRRecord, QRLabelTemplate } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import {
  disablePlantQR,
  downloadPlantLabelPDF,
  downloadPlantQRFile,
  fetchPlantProfilePreview,
  fetchPlantQR,
  generatePlantQR,
  restorePlantQR,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { saveExportedFileToDevice } from "@/lib/saveFile";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";

const TEMPLATES: Array<{ id: QRLabelTemplate; label: string }> = [
  { id: "STANDARD", label: "Standard" },
  { id: "COMPACT", label: "Compact" },
  { id: "DETAILED", label: "Detailed" },
  { id: "QR_ONLY", label: "QR Only" },
];

export function QRManagementView({ plantId }: { plantId: string }) {
  const { session, profile } = useAuth();
  const { colors } = useAppTheme();

  const [record, setRecord] = useState<PlantQRRecord | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [template, setTemplate] = useState<QRLabelTemplate>("STANDARD");
  const [includePhoto, setIncludePhoto] = useState(true);
  const [includeLocation, setIncludeLocation] = useState(true);
  const [includeDescription, setIncludeDescription] = useState(true);
  const [includeBranding, setIncludeBranding] = useState(true);

  const load = useCallback(async () => {
    if (!session?.access_token || !plantId) return;
    setLoading(true);
    try {
      const res = await fetchPlantQR(session.access_token, plantId);
      setRecord(res.data);
      setError(null);
      if (res.data.exists) {
        const dl = await downloadPlantQRFile(session.access_token, plantId, "png");
        setPreviewUri(`${dl.uri}?t=${Date.now()}`);
      } else {
        setPreviewUri(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load QR record.");
    } finally {
      setLoading(false);
    }
  }, [plantId, session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleGenerate = async (regenerate = false) => {
    if (!session?.access_token) return;
    setBusy(true);
    try {
      const res = await generatePlantQR(session.access_token, plantId, {
        error_correction: "H",
        regenerate_asset: regenerate,
      });
      setRecord(res.data);
      const dl = await downloadPlantQRFile(session.access_token, plantId, "png");
      setPreviewUri(`${dl.uri}?t=${Date.now()}`);
      Alert.alert(
        res.data.newly_created ? "QR Generated" : "Existing QR Loaded",
        `Permanent ID: ${res.data.code}\nURL: ${res.data.permanent_url}`
      );
    } catch (err) {
      Alert.alert("QR Error", err instanceof Error ? err.message : "Generation failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (format: "png" | "svg") => {
    if (!session?.access_token) return;
    setBusy(true);
    try {
      const dl = await downloadPlantQRFile(session.access_token, plantId, format);
      const codePart = record?.code || record?.permanent_code || plantId;
      const mime = format === "png" ? "image/png" : "image/svg+xml";
      await saveExportedFileToDevice(dl.uri, `agnesflora_${codePart}.${format}`, mime);
    } catch (err) {
      Alert.alert("Download Failed", err instanceof Error ? err.message : "Try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleGeneratePDF = async () => {
    if (!session?.access_token) return;
    setBusy(true);
    try {
      const dl = await downloadPlantLabelPDF(session.access_token, plantId, {
        template,
        include_photo: includePhoto,
        include_location: includeLocation,
        include_description: includeDescription,
        include_college_branding: includeBranding,
      });
      const codePart = record?.code || record?.permanent_code || plantId;
      await saveExportedFileToDevice(
        dl.uri,
        `agnesflora_${codePart}_${template.toLowerCase()}.pdf`,
        "application/pdf"
      );
    } catch (err) {
      Alert.alert("PDF Error", err instanceof Error ? err.message : "Could not generate label PDF.");
    } finally {
      setBusy(false);
    }
  };

  const handleShareUrl = async () => {
    if (!record?.permanent_url) return;
    try {
      const msg = `${record.plant.common_name} (${record.code}) — AgnesFlora\n${record.permanent_url}`;
      await Share.share(
        Platform.OS === "android"
          ? { title: record.plant.common_name, message: msg }
          : { title: record.plant.common_name, message: msg, url: record.permanent_url }
      );
    } catch (err) {
      Alert.alert("Share Failed", err instanceof Error ? err.message : "Could not share URL.");
    }
  };

  const handleOpenUrl = async () => {
    if (!record?.permanent_url) return;
    try {
      await Linking.openURL(record.permanent_url);
    } catch {
      Alert.alert("Open Failed", `Could not open:\n${record.permanent_url}`);
    }
  };

  const handlePreviewReadiness = async () => {
    if (!session?.access_token) return;
    setBusy(true);
    try {
      const codeOrId = record?.code || record?.permanent_code || plantId;
      const res = await fetchPlantProfilePreview(session.access_token, codeOrId);
      const d = res.data;
      Alert.alert(
        `Public Profile Readiness: ${d.completeness_score}%`,
        d.missing_fields.length === 0
          ? `All public sections are populated!\nPath: ${d.public_url_path}`
          : `Path: ${d.public_url_path}\n\nMissing public fields:\n• ${d.missing_fields.join("\n• ")}`
      );
    } catch (err) {
      Alert.alert("Preview Error", err instanceof Error ? err.message : "Could not load preview.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDisable = () => {
    if (!session?.access_token || !record?.exists) return;
    const isDisabled = record.status === "DISABLED";
    Alert.alert(
      isDisabled ? "Restore QR Mapping?" : "Disable QR Mapping?",
      isDisabled
        ? "Restore this permanent QR plaque mapping so visitors can scan it again."
        : "Temporarily disable this QR mapping without releasing its permanent ID.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: isDisabled ? "Restore" : "Disable",
          style: isDisabled ? "default" : "destructive",
          onPress: async () => {
            setBusy(true);
            try {
              if (isDisabled) {
                await restorePlantQR(session.access_token!, plantId);
              } else {
                await disablePlantQR(
                  session.access_token!,
                  plantId,
                  "Disabled by Super Admin from mobile control centre."
                );
              }
              await load();
            } catch (err) {
              Alert.alert("Error", err instanceof Error ? err.message : "Update failed.");
            } finally {
              setBusy(false);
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

  if (error || !record) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: 20 }]}>
        <Ionicons name="qr-code-outline" size={40} color={colors.textMuted} />
        <Text style={{ color: colors.danger, textAlign: "center", marginTop: 10 }}>
          {error ?? "QR record unavailable."}
        </Text>
        <AnimatedButton title="Retry" variant="outline" onPress={() => void load()} style={{ marginTop: 14 }} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <BotanicalCard>
        <View style={styles.rowBetween}>
          <Text style={[styles.code, { color: colors.textMuted }]}>
            {record.code || record.permanent_code || record.plant.accession_code}
          </Text>
          {record.exists ? (
            <View
              style={[
                styles.badge,
                { backgroundColor: record.status === "DISABLED" ? "#FDECEC" : "#E5F3EC" },
              ]}
            >
              <Text
                style={{
                  fontSize: 10,
                  fontWeight: "700",
                  color: record.status === "DISABLED" ? colors.danger : colors.success,
                }}
              >
                {record.status ?? "ACTIVE"}
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{record.plant.common_name}</Text>
        <Text style={[styles.sci, { color: colors.accent }]}>{record.plant.scientific_name}</Text>

        {previewUri ? (
          <View style={styles.qrWrap}>
            <Image source={{ uri: previewUri }} style={styles.qrImage} resizeMode="contain" />
            <Text style={{ fontSize: 11, fontWeight: "700", color: colors.accent, marginTop: 6 }}>
              SCAN TO DISCOVER
            </Text>
          </View>
        ) : (
          <View style={[styles.qrPlaceholder, { borderColor: colors.border }]}>
            <Ionicons name="qr-code-outline" size={56} color={colors.textMuted} />
            <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 8 }}>
              No permanent QR generated yet.
            </Text>
          </View>
        )}

        {record.permanent_url ? (
          <Text style={[styles.urlText, { color: colors.textSecondary }]} selectable>
            {record.permanent_url}
          </Text>
        ) : null}

        <View style={{ gap: 8, marginTop: 14 }}>
          {!record.exists ? (
            <AnimatedButton
              title="Generate Permanent QR"
              loading={busy}
              onPress={() => void handleGenerate(false)}
            />
          ) : (
            <>
              <View style={styles.btnRow}>
                <AnimatedButton
                  title="Download PNG"
                  loading={busy}
                  onPress={() => void handleDownload("png")}
                  style={{ flex: 1 }}
                />
                <AnimatedButton
                  title="Download SVG"
                  variant="outline"
                  loading={busy}
                  onPress={() => void handleDownload("svg")}
                  style={{ flex: 1 }}
                />
              </View>
              <View style={styles.btnRow}>
                <AnimatedButton
                  title="Share URL"
                  variant="outline"
                  onPress={() => void handleShareUrl()}
                  style={{ flex: 1 }}
                />
                <AnimatedButton
                  title="Open Link"
                  variant="outline"
                  onPress={() => void handleOpenUrl()}
                  style={{ flex: 1 }}
                />
              </View>
              <AnimatedButton
                title="Check Public Profile Readiness"
                variant="outline"
                loading={busy}
                onPress={() => void handlePreviewReadiness()}
              />
            </>
          )}
        </View>
      </BotanicalCard>

      {record.exists ? (
        <BotanicalCard style={{ marginTop: 12 }}>
          <Text style={[styles.secTitle, { color: colors.textPrimary }]}>
            Printable Label Designer
          </Text>
          <View style={styles.chipRow}>
            {TEMPLATES.map((t) => {
              const active = template === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setTemplate(t.id)}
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
                      fontSize: 12,
                      fontWeight: "600",
                      color: active ? colors.accentForeground : colors.textPrimary,
                    }}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ gap: 8, marginTop: 12 }}>
            <View style={styles.toggleRow}>
              <Text style={{ color: colors.textPrimary, fontSize: 13 }}>Include Plant Photo</Text>
              <Switch value={includePhoto} onValueChange={setIncludePhoto} />
            </View>
            <View style={styles.toggleRow}>
              <Text style={{ color: colors.textPrimary, fontSize: 13 }}>Include Campus Location</Text>
              <Switch value={includeLocation} onValueChange={setIncludeLocation} />
            </View>
            <View style={styles.toggleRow}>
              <Text style={{ color: colors.textPrimary, fontSize: 13 }}>Include Description</Text>
              <Switch value={includeDescription} onValueChange={setIncludeDescription} />
            </View>
            <View style={styles.toggleRow}>
              <Text style={{ color: colors.textPrimary, fontSize: 13 }}>Include College Branding</Text>
              <Switch value={includeBranding} onValueChange={setIncludeBranding} />
            </View>
          </View>

          <View style={[styles.secTitleRow, { marginTop: 14 }]}>
            <Text style={{ fontSize: 11, fontWeight: "700", color: colors.textMuted, textTransform: "uppercase" }}>
              Live Print Label Preview ({template})
            </Text>
          </View>
          {template === "QR_ONLY" ? (
            <View style={styles.liveCard}>
              {previewUri ? (
                <Image source={{ uri: previewUri }} style={styles.liveQrOnly} resizeMode="contain" />
              ) : (
                <Ionicons name="qr-code-outline" size={64} color="#0D3B2E" />
              )}
              <Text style={styles.liveQrOnlyCode}>
                {record.code || record.permanent_code || record.plant.accession_code}
              </Text>
              {record.permanent_url ? (
                <Text style={styles.liveQrOnlyUrl} numberOfLines={1}>
                  {record.permanent_url.replace(/^https?:\/\//, "")}
                </Text>
              ) : null}
            </View>
          ) : (
            <View style={styles.liveCard}>
              <View style={styles.liveHeader}>
                <View style={{ flex: 1 }}>
                  {includeBranding ? (
                    <>
                      <Text style={styles.liveBrand}>AgnesFlora</Text>
                      <Text style={styles.liveSubBrand} numberOfLines={1}>
                        St. Agnes College (Autonomous), Mangaluru
                      </Text>
                    </>
                  ) : null}
                </View>
                <Text style={styles.liveHeaderCode}>
                  {record.code || record.permanent_code || record.plant.accession_code}
                </Text>
              </View>
              <View style={styles.liveBody}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text
                    style={[
                      styles.liveCommon,
                      template === "COMPACT" && { fontSize: 14 },
                    ]}
                    numberOfLines={2}
                  >
                    {record.plant.common_name}
                  </Text>
                  <Text style={styles.liveSci} numberOfLines={2}>
                    {record.plant.scientific_name}
                  </Text>
                  {template !== "COMPACT" ? (
                    <Text style={styles.liveMeta} numberOfLines={1}>
                      Category: {record.plant.category}
                    </Text>
                  ) : null}
                  {template === "DETAILED" && includeDescription ? (
                    <Text style={styles.liveDesc} numberOfLines={3}>
                      Educational description from the verified campus record will appear here.
                    </Text>
                  ) : null}
                  {includePhoto && template !== "COMPACT" ? (
                    <View style={styles.livePhotoTag}>
                      <Ionicons name="image-outline" size={11} color="#1B6B4F" />
                      <Text style={{ fontSize: 9, color: "#1B6B4F", fontWeight: "600" }}>
                        Primary photo slot
                      </Text>
                    </View>
                  ) : null}
                  {includeLocation ? (
                    <Text style={styles.liveLoc} numberOfLines={1}>
                      Location: Verified campus zone (when set)
                    </Text>
                  ) : null}
                </View>
                <View style={{ alignItems: "center" }}>
                  {previewUri ? (
                    <Image
                      source={{ uri: previewUri }}
                      style={[
                        styles.liveQr,
                        template === "COMPACT" && { width: 72, height: 72 },
                      ]}
                      resizeMode="contain"
                    />
                  ) : (
                    <View style={styles.liveQrEmpty}>
                      <Ionicons name="qr-code-outline" size={40} color="#0D3B2E" />
                    </View>
                  )}
                  <Text style={styles.liveScanText}>SCAN TO DISCOVER</Text>
                </View>
              </View>
            </View>
          )}
          <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 6, marginBottom: 4 }}>
            Layout preview mirrors the server-generated ReportLab PDF template; exact typography
            and margins are finalized in the exported PDF.
          </Text>

          <AnimatedButton
            title="Save PDF Label to Device"
            loading={busy}
            onPress={() => void handleGeneratePDF()}
            style={{ marginTop: 14 }}
          />
          <AnimatedButton
            title="Refresh QR Asset Cache"
            variant="outline"
            loading={busy}
            onPress={() => void handleGenerate(true)}
            style={{ marginTop: 8 }}
          />
          {profile?.role === "SUPER_ADMIN" ? (
            <AnimatedButton
              title={record.status === "DISABLED" ? "Restore QR Mapping" : "Disable QR Mapping"}
              variant={record.status === "DISABLED" ? "outline" : "danger"}
              loading={busy}
              onPress={handleToggleDisable}
              style={{ marginTop: 8 }}
            />
          ) : null}
        </BotanicalCard>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 36 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  code: { fontSize: 12, fontFamily: "monospace", fontWeight: "700" },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  title: { fontSize: 22, fontWeight: "700", marginTop: 6 },
  sci: { fontSize: 14, fontStyle: "italic", marginTop: 2 },
  qrWrap: {
    alignItems: "center",
    marginTop: 16,
    padding: 16,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
  },
  qrImage: { width: 210, height: 210 },
  qrPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
    paddingVertical: 36,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 16,
  },
  urlText: { fontSize: 11, fontFamily: "monospace", textAlign: "center", marginTop: 10 },
  btnRow: { flexDirection: "row", gap: 8 },
  secTitle: { fontSize: 16, fontWeight: "700", marginBottom: 10 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  toggleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  secTitleRow: { marginBottom: 6 },
  liveCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#7FA18C",
    overflow: "hidden",
  },
  liveHeader: {
    backgroundColor: "#0D3B2E",
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  liveBrand: { color: "#F8F6F0", fontSize: 12, fontWeight: "700" },
  liveSubBrand: { color: "#C9DACF", fontSize: 8 },
  liveHeaderCode: { color: "#F8F6F0", fontSize: 10, fontFamily: "monospace", fontWeight: "700" },
  liveBody: {
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  liveCommon: { color: "#0D241C", fontSize: 16, fontWeight: "700" },
  liveSci: { color: "#1B6B4F", fontSize: 12, fontStyle: "italic", marginTop: 2 },
  liveMeta: { color: "#4E685D", fontSize: 9, marginTop: 4 },
  liveDesc: { color: "#0D241C", fontSize: 9, marginTop: 4, lineHeight: 12 },
  livePhotoTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    backgroundColor: "#E5F3EC",
    alignSelf: "flex-start",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  liveLoc: { color: "#4E685D", fontSize: 8.5, marginTop: 6 },
  liveQr: { width: 88, height: 88 },
  liveQrEmpty: {
    width: 88,
    height: 88,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F4F1E8",
    borderRadius: 8,
  },
  liveScanText: { color: "#1B6B4F", fontSize: 7, fontWeight: "700", marginTop: 2 },
  liveQrOnly: { width: 120, height: 120, alignSelf: "center", marginTop: 12 },
  liveQrOnlyCode: {
    textAlign: "center",
    color: "#0D241C",
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
    marginTop: 6,
  },
  liveQrOnlyUrl: {
    textAlign: "center",
    color: "#4E685D",
    fontSize: 9,
    marginTop: 2,
    marginBottom: 12,
    paddingHorizontal: 10,
  },
});
