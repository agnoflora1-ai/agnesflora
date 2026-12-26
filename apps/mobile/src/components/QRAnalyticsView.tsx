import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { PLANT_CATEGORIES } from "@agnesflora/constants";
import type {
  QRAnalyticsOverview,
  QRExportFormat,
  QRLabelTemplate,
  QRScanHistoryItem,
} from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import {
  bulkGenerateQR,
  downloadBulkQRExport,
  downloadQRScanHistoryCSV,
  fetchBulkExportStatus,
  fetchQRAnalyticsOverview,
  fetchQRScanHistory,
  queueBulkQRExportAsync,
  type BulkExportLayoutInput,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { EmptyState } from "@/components/UIElements";

const TEMPLATES: Array<{ id: QRLabelTemplate; label: string }> = [
  { id: "STANDARD", label: "Standard" },
  { id: "COMPACT", label: "Compact" },
  { id: "DETAILED", label: "Detailed" },
  { id: "QR_ONLY", label: "QR Only" },
];

const EXPORT_FORMATS: Array<{ id: QRExportFormat; label: string }> = [
  { id: "PDF_A4", label: "A4 PDF" },
  { id: "PNG", label: "PNG ZIP" },
  { id: "SVG", label: "SVG ZIP" },
  { id: "PDF_INDIVIDUAL", label: "PDF ZIP" },
];

const A4_PRESETS: Array<2 | 4 | 6 | 8 | 10> = [2, 4, 6, 8, 10];

export function QRAnalyticsView({ allowBulkExport = false }: { allowBulkExport?: boolean }) {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [days, setDays] = useState(30);
  const [overview, setOverview] = useState<QRAnalyticsOverview | null>(null);
  const [history, setHistory] = useState<QRScanHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Bulk export options
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [exportFormat, setExportFormat] = useState<QRExportFormat>("PDF_A4");
  const [template, setTemplate] = useState<QRLabelTemplate>("STANDARD");
  const [labelsPerPage, setLabelsPerPage] = useState<2 | 4 | 6 | 8 | 10>(6);
  const [useCustomGrid, setUseCustomGrid] = useState(false);
  const [customCols, setCustomCols] = useState("2");
  const [customRows, setCustomRows] = useState("3");
  const [customMarginMm, setCustomMarginMm] = useState("10");
  const [customHSpacingMm, setCustomHSpacingMm] = useState("6");
  const [customVSpacingMm, setCustomVSpacingMm] = useState("6");
  const [customWidthMm, setCustomWidthMm] = useState("");
  const [customHeightMm, setCustomHeightMm] = useState("");
  const [includePhoto, setIncludePhoto] = useState(false);
  const [includeLocation, setIncludeLocation] = useState(true);
  const [includeDescription, setIncludeDescription] = useState(true);
  const [includeBranding, setIncludeBranding] = useState(true);
  const [exportBusy, setExportBusy] = useState(false);
  const [csvBusy, setCsvBusy] = useState(false);

  // Background async export job status
  const [asyncJob, setAsyncJob] = useState<{
    id: string;
    status: string;
    plant_count: number;
    succeeded_count: number;
    failed_count: number;
    download_url?: string | null;
  } | null>(null);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    try {
      const [ov, hist] = await Promise.all([
        fetchQRAnalyticsOverview(session.access_token, days),
        fetchQRScanHistory(session.access_token, { page: 1, page_size: 20 }),
      ]);
      setOverview(ov.data);
      setHistory(hist.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [days, session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const buildLayoutInput = (): BulkExportLayoutInput => {
    if (!useCustomGrid) {
      return { labels_per_page: labelsPerPage };
    }
    const cols = Math.max(1, Math.min(6, Number(customCols) || 2));
    const rows = Math.max(1, Math.min(10, Number(customRows) || 3));
    const margin = Math.max(4, Math.min(25, Number(customMarginMm) || 10));
    const hGap = Math.max(0, Math.min(25, Number(customHSpacingMm) || 6));
    const vGap = Math.max(0, Math.min(25, Number(customVSpacingMm) || 6));
    const wMm = customWidthMm.trim() ? Number(customWidthMm) : null;
    const hMm = customHeightMm.trim() ? Number(customHeightMm) : null;
    return {
      labels_per_page: null,
      columns: cols,
      rows,
      margin_mm: margin,
      h_spacing_mm: hGap,
      v_spacing_mm: vGap,
      label_width_mm: wMm && wMm >= 30 && wMm <= 200 ? wMm : null,
      label_height_mm: hMm && hMm >= 25 && hMm <= 280 ? hMm : null,
    };
  };

  const handleBulkExportSync = async () => {
    if (!session?.access_token) return;
    setExportBusy(true);
    try {
      const scopeFilter =
        selectedCategory === "ALL"
          ? { all_approved: true }
          : { category: selectedCategory, all_approved: false };
      await bulkGenerateQR(session.access_token, scopeFilter);
      const res = await downloadBulkQRExport(session.access_token, {
        ...scopeFilter,
        export_format: exportFormat,
        template,
        include_photo: includePhoto,
        include_location: includeLocation,
        include_description: includeDescription,
        include_college_branding: includeBranding,
        layout: buildLayoutInput(),
      });
      await Share.share({
        title: `AgnesFlora Bulk QR Export (${exportFormat})`,
        url: res.uri,
        message: `Exported ${res.filename}`,
      });
    } catch (err) {
      Alert.alert("Export Error", err instanceof Error ? err.message : "Could not run export.");
    } finally {
      setExportBusy(false);
    }
  };

  const pollAsyncExport = useCallback(
    async (exportId: string) => {
      if (!session?.access_token) return;
      try {
        const res = await fetchBulkExportStatus(session.access_token, exportId);
        const d = res.data;
        setAsyncJob({
          id: d.id,
          status: d.status,
          plant_count: d.plant_count,
          succeeded_count: d.succeeded_count,
          failed_count: d.failed_items.length,
          download_url: d.download_url,
        });
      } catch (err) {
        Alert.alert("Status Error", err instanceof Error ? err.message : "Could not check job.");
      }
    },
    [session?.access_token]
  );

  const handleQueueAsyncExport = async () => {
    if (!session?.access_token) return;
    setExportBusy(true);
    try {
      const scopeFilter =
        selectedCategory === "ALL"
          ? { all_approved: true }
          : { category: selectedCategory, all_approved: false };
      const res = await queueBulkQRExportAsync(session.access_token, {
        ...scopeFilter,
        export_format: exportFormat,
        template,
        include_photo: includePhoto,
        include_location: includeLocation,
        include_description: includeDescription,
        include_college_branding: includeBranding,
        layout: buildLayoutInput(),
      });
      const job = res.data;
      setAsyncJob({
        id: job.id,
        status: job.status,
        plant_count: job.plant_count,
        succeeded_count: 0,
        failed_count: 0,
      });
      // Poll briefly after queueing so small jobs update immediately
      setTimeout(() => void pollAsyncExport(job.id), 1500);
      Alert.alert(
        "Background Export Queued",
        `Job ${job.id.slice(0, 8)} queued for ${job.plant_count} plant(s). Use Refresh Status below to track progress.`
      );
    } catch (err) {
      Alert.alert("Queue Error", err instanceof Error ? err.message : "Could not queue export.");
    } finally {
      setExportBusy(false);
    }
  };

  const handleShareCSV = async () => {
    if (!session?.access_token) return;
    setCsvBusy(true);
    try {
      const dl = await downloadQRScanHistoryCSV(session.access_token);
      await Share.share({
        title: "AgnesFlora QR Scan Analytics CSV",
        url: dl.uri,
        message: `AgnesFlora QR scan history CSV exported: ${dl.uri}`,
      });
    } catch (err) {
      Alert.alert("CSV Export Failed", err instanceof Error ? err.message : "Try again.");
    } finally {
      setCsvBusy(false);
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
      <View style={styles.chipRow}>
        {[7, 30, 90].map((d) => {
          const active = days === d;
          return (
            <Pressable
              key={d}
              onPress={() => setDays(d)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? colors.accent : colors.surface,
                  borderColor: active ? colors.accent : colors.border,
                },
              ]}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "700",
                  color: active ? colors.accentForeground : colors.textPrimary,
                }}
              >
                Last {d}d
              </Text>
            </Pressable>
          );
        })}
      </View>

      {overview ? (
        <>
          <View style={styles.grid}>
            {[
              { label: "Total Scans", value: overview.total_scans },
              { label: "Today", value: overview.scans_today },
              { label: "This Week", value: overview.scans_this_week },
              { label: "Unique Visits", value: overview.approximate_unique_visits },
              { label: "Page Views", value: overview.page_views },
              { label: "30d Scans", value: overview.scans_this_month },
            ].map((s) => (
              <BotanicalCard key={s.label} style={styles.statCard}>
                <Text style={{ fontSize: 22, fontWeight: "700", color: colors.accent }}>
                  {s.value}
                </Text>
                <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                  {s.label}
                </Text>
              </BotanicalCard>
            ))}
          </View>

          {allowBulkExport ? (
            <BotanicalCard style={{ marginTop: 12 }}>
              <Text style={[styles.secTitle, { color: colors.textPrimary }]}>
                Bulk QR Labels &amp; Custom Exports
              </Text>
              <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 10 }}>
                Filter by category, pick a template &amp; A4 grid (preset or custom), and export
                immediately or queue a chunked background job (up to 500 plants).
              </Text>

              {/* Category selector */}
              <Text style={[styles.subLabel, { color: colors.textMuted }]}>Category Scope</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 10 }}
                contentContainerStyle={{ gap: 6 }}
              >
                {["ALL", ...PLANT_CATEGORIES].map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setSelectedCategory(cat)}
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
                        {cat === "ALL" ? "All Approved" : cat}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Export format */}
              <Text style={[styles.subLabel, { color: colors.textMuted }]}>Export Format</Text>
              <View style={[styles.chipRow, { flexWrap: "wrap", marginBottom: 10 }]}>
                {EXPORT_FORMATS.map((fmt) => {
                  const active = exportFormat === fmt.id;
                  return (
                    <Pressable
                      key={fmt.id}
                      onPress={() => setExportFormat(fmt.id)}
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
                        {fmt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Template selector */}
              <Text style={[styles.subLabel, { color: colors.textMuted }]}>Label Template</Text>
              <View style={[styles.chipRow, { flexWrap: "wrap", marginBottom: 10 }]}>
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
                          fontSize: 11,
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

              {/* A4 Grid Presets + Custom Grid Toggle */}
              {exportFormat === "PDF_A4" ? (
                <View style={{ marginBottom: 10 }}>
                  <View style={styles.toggleRow}>
                    <Text style={[styles.subLabel, { color: colors.textMuted, marginBottom: 0 }]}>
                      Use Custom A4 Grid
                    </Text>
                    <Switch value={useCustomGrid} onValueChange={setUseCustomGrid} />
                  </View>

                  {!useCustomGrid ? (
                    <View style={[styles.chipRow, { marginTop: 8, flexWrap: "wrap" }]}>
                      {A4_PRESETS.map((n) => {
                        const active = labelsPerPage === n;
                        return (
                          <Pressable
                            key={n}
                            onPress={() => setLabelsPerPage(n)}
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
                                fontWeight: "700",
                                color: active ? colors.accentForeground : colors.textPrimary,
                              }}
                            >
                              {n}/page
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : (
                    <View style={styles.customGridWrap}>
                      <View style={styles.inputPair}>
                        <TextInput
                          value={customCols}
                          onChangeText={setCustomCols}
                          keyboardType="number-pad"
                          placeholder="Cols (1-6)"
                          placeholderTextColor={colors.textMuted}
                          style={[
                            styles.miniInput,
                            { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background },
                          ]}
                        />
                        <TextInput
                          value={customRows}
                          onChangeText={setCustomRows}
                          keyboardType="number-pad"
                          placeholder="Rows (1-10)"
                          placeholderTextColor={colors.textMuted}
                          style={[
                            styles.miniInput,
                            { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background },
                          ]}
                        />
                      </View>
                      <View style={styles.inputPair}>
                        <TextInput
                          value={customWidthMm}
                          onChangeText={setCustomWidthMm}
                          keyboardType="decimal-pad"
                          placeholder="Width mm (auto)"
                          placeholderTextColor={colors.textMuted}
                          style={[
                            styles.miniInput,
                            { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background },
                          ]}
                        />
                        <TextInput
                          value={customHeightMm}
                          onChangeText={setCustomHeightMm}
                          keyboardType="decimal-pad"
                          placeholder="Height mm (auto)"
                          placeholderTextColor={colors.textMuted}
                          style={[
                            styles.miniInput,
                            { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background },
                          ]}
                        />
                      </View>
                      <View style={styles.inputPair}>
                        <TextInput
                          value={customMarginMm}
                          onChangeText={setCustomMarginMm}
                          keyboardType="decimal-pad"
                          placeholder="Margin mm"
                          placeholderTextColor={colors.textMuted}
                          style={[
                            styles.miniInput,
                            { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background },
                          ]}
                        />
                        <TextInput
                          value={customHSpacingMm}
                          onChangeText={setCustomHSpacingMm}
                          keyboardType="decimal-pad"
                          placeholder="H gap mm"
                          placeholderTextColor={colors.textMuted}
                          style={[
                            styles.miniInput,
                            { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background },
                          ]}
                        />
                        <TextInput
                          value={customVSpacingMm}
                          onChangeText={setCustomVSpacingMm}
                          keyboardType="decimal-pad"
                          placeholder="V gap mm"
                          placeholderTextColor={colors.textMuted}
                          style={[
                            styles.miniInput,
                            { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background },
                          ]}
                        />
                      </View>
                    </View>
                  )}
                </View>
              ) : null}

              {/* Optional label fields */}
              <View style={{ gap: 6, marginBottom: 12 }}>
                <View style={styles.toggleRow}>
                  <Text style={{ color: colors.textPrimary, fontSize: 12 }}>Include Photos</Text>
                  <Switch value={includePhoto} onValueChange={setIncludePhoto} />
                </View>
                <View style={styles.toggleRow}>
                  <Text style={{ color: colors.textPrimary, fontSize: 12 }}>Include Location</Text>
                  <Switch value={includeLocation} onValueChange={setIncludeLocation} />
                </View>
                <View style={styles.toggleRow}>
                  <Text style={{ color: colors.textPrimary, fontSize: 12 }}>Include Description</Text>
                  <Switch value={includeDescription} onValueChange={setIncludeDescription} />
                </View>
                <View style={styles.toggleRow}>
                  <Text style={{ color: colors.textPrimary, fontSize: 12 }}>College Branding</Text>
                  <Switch value={includeBranding} onValueChange={setIncludeBranding} />
                </View>
              </View>

              <AnimatedButton
                title={`Export ${exportFormat === "PDF_A4" ? "A4 PDF" : `${exportFormat} ZIP`} Now`}
                loading={exportBusy}
                onPress={() => void handleBulkExportSync()}
              />
              <AnimatedButton
                title="Queue Background Job (up to 500 plants)"
                variant="outline"
                loading={exportBusy}
                onPress={() => void handleQueueAsyncExport()}
                style={{ marginTop: 8 }}
              />

              {asyncJob ? (
                <View style={[styles.jobBox, { borderColor: colors.border, backgroundColor: colors.surfaceElevated }]}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: colors.textPrimary }}>
                    Job {asyncJob.id.slice(0, 8)} · {asyncJob.status}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                    Processed {asyncJob.succeeded_count} / {asyncJob.plant_count}
                    {asyncJob.failed_count > 0 ? ` (${asyncJob.failed_count} failed)` : ""}
                  </Text>
                  <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                    <AnimatedButton
                      title="Refresh Status"
                      variant="outline"
                      onPress={() => void pollAsyncExport(asyncJob.id)}
                      style={{ flex: 1, paddingVertical: 8 }}
                    />
                    {asyncJob.download_url ? (
                      <AnimatedButton
                        title="Open File"
                        onPress={() => void Linking.openURL(asyncJob.download_url!)}
                        style={{ flex: 1, paddingVertical: 8 }}
                      />
                    ) : null}
                  </View>
                </View>
              ) : null}
            </BotanicalCard>
          ) : null}

          <BotanicalCard style={{ marginTop: 12 }}>
            <Text style={[styles.secTitle, { color: colors.textPrimary }]}>
              Most Scanned Plants
            </Text>
            {overview.most_scanned_plants.length === 0 ? (
              <EmptyState
                icon="qr-code-outline"
                title="No Scans Yet"
                description="Real public QR scans will appear here."
              />
            ) : (
              overview.most_scanned_plants.map((p) => {
                const max = Math.max(1, overview.most_scanned_plants[0]?.scans ?? 1);
                return (
                  <View key={p.plant_id} style={{ marginTop: 8 }}>
                    <View style={styles.rowBetween}>
                      <Text style={{ fontSize: 13, color: colors.textPrimary, fontWeight: "600" }}>
                        {p.common_name}{" "}
                        <Text
                          style={{
                            fontSize: 10,
                            fontFamily: "monospace",
                            color: colors.textMuted,
                          }}
                        >
                          {p.code}
                        </Text>
                      </Text>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: colors.accent }}>
                        {p.scans}
                      </Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: colors.surfaceElevated }]}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            width: `${Math.max(4, (p.scans / max) * 100)}%`,
                            backgroundColor: colors.accent,
                          },
                        ]}
                      />
                    </View>
                  </View>
                );
              })
            )}
          </BotanicalCard>

          <BotanicalCard style={{ marginTop: 12 }}>
            <View style={styles.rowBetween}>
              <Text style={[styles.secTitle, { color: colors.textPrimary, marginBottom: 0 }]}>
                Recent Scan History
              </Text>
              {allowBulkExport ? (
                <AnimatedButton
                  title="Share CSV"
                  variant="outline"
                  loading={csvBusy}
                  onPress={() => void handleShareCSV()}
                  style={{ paddingVertical: 6, paddingHorizontal: 12 }}
                />
              ) : null}
            </View>
            {history.length === 0 ? (
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 8 }}>
                No scan events recorded yet.
              </Text>
            ) : (
              history.map((h) => (
                <View key={h.id} style={[styles.histRow, { borderTopColor: colors.border }]}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: colors.textPrimary }}>
                    {h.common_name} ({h.plant_code})
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                    {h.event_type} · {h.source} · {h.scanned_at}
                  </Text>
                </View>
              ))
            )}
            <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 10 }}>
              {overview.privacy_note}
            </Text>
          </BotanicalCard>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 36 },
  chipRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  statCard: { width: "31%", minWidth: 100, alignItems: "center", paddingVertical: 14 },
  secTitle: { fontSize: 16, fontWeight: "700", marginBottom: 8 },
  subLabel: { fontSize: 11, fontWeight: "700", textTransform: "uppercase", marginBottom: 6 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  toggleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  customGridWrap: { gap: 8, marginTop: 8 },
  inputPair: { flexDirection: "row", gap: 8 },
  miniInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
  },
  jobBox: { marginTop: 10, borderWidth: 1, borderRadius: 14, padding: 12 },
  barTrack: { height: 7, borderRadius: 999, marginTop: 4, overflow: "hidden" },
  barFill: { height: 7, borderRadius: 999 },
  histRow: { borderTopWidth: 1, paddingVertical: 8 },
});
