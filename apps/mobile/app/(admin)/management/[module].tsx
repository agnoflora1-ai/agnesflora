import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import type {
  AdminCategoryRecord,
  AdminTaxonomyRecord,
  ServiceHealthItem,
  WebsiteConfiguration,
} from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import {
  createAdminCategory,
  createAdminTaxonomy,
  fetchAdminAuditLogs,
  fetchAdminCategories,
  fetchAdminSettings,
  fetchAdminSystemHealth,
  fetchAdminTaxonomy,
  fetchAdminWebsiteConfig,
  toggleAdminCategory,
  updateAdminWebsiteConfig,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { NotificationsScreenView } from "@/components/NotificationsScreenView";

export default function AdminModuleDetailScreen() {
  const { module } = useLocalSearchParams<{ module: string }>();
  const { session } = useAuth();
  const { colors } = useAppTheme();

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Module-specific real states
  const [categories, setCategories] = useState<AdminCategoryRecord[]>([]);
  const [catCode, setCatCode] = useState("");
  const [catName, setCatName] = useState("");

  const [taxonomy, setTaxonomy] = useState<AdminTaxonomyRecord[]>([]);
  const [taxFamily, setTaxFamily] = useState("");
  const [taxGenus, setTaxGenus] = useState("");
  const [taxSpecies, setTaxSpecies] = useState("");

  const [webCfg, setWebCfg] = useState<WebsiteConfiguration | null>(null);
  const [settings, setSettings] = useState<Array<{ key: string; description: string | null }>>([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{ id: string; action: string; entity_type: string; created_at: string }>
  >([]);
  const [health, setHealth] = useState<ServiceHealthItem[]>([]);

  const load = useCallback(async () => {
    if (!session?.access_token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      if (module === "categories") {
        setCategories((await fetchAdminCategories(session.access_token)).data);
      } else if (module === "taxonomy") {
        setTaxonomy((await fetchAdminTaxonomy(session.access_token)).data);
      } else if (module === "website-config") {
        setWebCfg((await fetchAdminWebsiteConfig(session.access_token)).data);
      } else if (module === "settings") {
        setSettings((await fetchAdminSettings(session.access_token)).data);
      } else if (module === "audit-logs") {
        setAuditLogs((await fetchAdminAuditLogs(session.access_token)).data);
      } else if (module === "system-health") {
        setHealth((await fetchAdminSystemHealth(session.access_token)).data);
      }
    } catch (err) {
      Alert.alert("Load Error", err instanceof Error ? err.message : "Failed to load module.");
    } finally {
      setLoading(false);
    }
  }, [module, session?.access_token]);

  useEffect(() => {
    if (module !== "notifications" && module !== "app-releases") {
      void load();
    } else {
      setLoading(false);
    }
  }, [load, module]);

  if (module === "notifications") {
    return <NotificationsScreenView />;
  }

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
    >
      {module === "categories" && (
        <>
          <BotanicalCard style={{ marginBottom: 14 }}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Add Category</Text>
            <TextInput value={catCode} onChangeText={(v) => setCatCode(v.toUpperCase())} placeholder="CODE (e.g. BAMBOO)" placeholderTextColor={colors.textMuted} style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginTop: 8 }]} />
            <TextInput value={catName} onChangeText={setCatName} placeholder="Display Name" placeholderTextColor={colors.textMuted} style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginTop: 8 }]} />
            <AnimatedButton
              title="Create Category"
              loading={busy}
              onPress={async () => {
                if (!session?.access_token || !catCode.trim() || !catName.trim()) return;
                setBusy(true);
                try {
                  await createAdminCategory(session.access_token, { code: catCode.trim(), display_name: catName.trim() });
                  setCatCode("");
                  setCatName("");
                  await load();
                } catch (err) {
                  Alert.alert("Error", err instanceof Error ? err.message : "Failed.");
                } finally {
                  setBusy(false);
                }
              }}
              style={{ marginTop: 10 }}
            />
          </BotanicalCard>
          {categories.map((c) => (
            <BotanicalCard key={c.id} style={{ marginBottom: 10 }}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: colors.textPrimary }}>{c.display_name}</Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted }}>{c.code} · {c.plant_count} plants</Text>
                </View>
                <Switch
                  value={c.is_active}
                  onValueChange={(v) =>
                    void (session?.access_token && toggleAdminCategory(session.access_token, c.id, v).then(load))
                  }
                />
              </View>
            </BotanicalCard>
          ))}
        </>
      )}

      {module === "taxonomy" && (
        <>
          <BotanicalCard style={{ marginBottom: 14 }}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Add Reference Taxonomy</Text>
            <TextInput value={taxFamily} onChangeText={setTaxFamily} placeholder="Family" placeholderTextColor={colors.textMuted} style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginTop: 8 }]} />
            <TextInput value={taxGenus} onChangeText={setTaxGenus} placeholder="Genus" placeholderTextColor={colors.textMuted} style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginTop: 8 }]} />
            <TextInput value={taxSpecies} onChangeText={setTaxSpecies} placeholder="Species" placeholderTextColor={colors.textMuted} style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginTop: 8 }]} />
            <AnimatedButton
              title="Add Reference"
              loading={busy}
              onPress={async () => {
                if (!session?.access_token || !taxFamily.trim() || !taxGenus.trim() || !taxSpecies.trim()) return;
                setBusy(true);
                try {
                  await createAdminTaxonomy(session.access_token, {
                    kingdom: "Plantae",
                    family: taxFamily.trim(),
                    genus: taxGenus.trim(),
                    species: taxSpecies.trim(),
                  });
                  setTaxFamily("");
                  setTaxGenus("");
                  setTaxSpecies("");
                  await load();
                } catch (err) {
                  Alert.alert("Error", err instanceof Error ? err.message : "Failed.");
                } finally {
                  setBusy(false);
                }
              }}
              style={{ marginTop: 10 }}
            />
          </BotanicalCard>
          {taxonomy.map((t) => (
            <BotanicalCard key={t.id} style={{ marginBottom: 10 }}>
              <Text style={{ fontSize: 15, fontStyle: "italic", fontWeight: "700", color: colors.textPrimary }}>
                {t.scientific_name}
              </Text>
              <Text style={{ fontSize: 12, color: colors.textMuted }}>Family: {t.family}</Text>
            </BotanicalCard>
          ))}
        </>
      )}

      {module === "website-config" && webCfg && (
        <BotanicalCard>
          <Text style={[styles.title, { color: colors.textPrimary }]}>Public Website Configuration</Text>
          <TextInput
            value={webCfg.public_title}
            onChangeText={(v) => setWebCfg({ ...webCfg, public_title: v })}
            placeholder="Public Title"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginTop: 10 }]}
          />
          <TextInput
            value={webCfg.homepage_announcement ?? ""}
            onChangeText={(v) => setWebCfg({ ...webCfg, homepage_announcement: v })}
            placeholder="Homepage Announcement"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.background, marginTop: 8 }]}
          />
          <View style={[styles.rowBetween, { marginTop: 12 }]}>
            <Text style={{ fontSize: 14, color: colors.textPrimary }}>Public Search Enabled</Text>
            <Switch
              value={webCfg.public_search_enabled}
              onValueChange={(v) => setWebCfg({ ...webCfg, public_search_enabled: v })}
            />
          </View>
          <View style={[styles.rowBetween, { marginTop: 8 }]}>
            <Text style={{ fontSize: 14, color: colors.textPrimary }}>Maintenance Mode</Text>
            <Switch
              value={webCfg.maintenance_mode}
              onValueChange={(v) => setWebCfg({ ...webCfg, maintenance_mode: v })}
            />
          </View>
          <AnimatedButton
            title="Save Website Configuration"
            loading={busy}
            onPress={async () => {
              if (!session?.access_token) return;
              setBusy(true);
              try {
                await updateAdminWebsiteConfig(session.access_token, webCfg);
                Alert.alert("Saved", "Public website configuration updated & cache invalidated.");
              } catch (err) {
                Alert.alert("Error", err instanceof Error ? err.message : "Failed.");
              } finally {
                setBusy(false);
              }
            }}
            style={{ marginTop: 14 }}
          />
        </BotanicalCard>
      )}

      {module === "settings" && (
        settings.map((s) => (
          <BotanicalCard key={s.key} style={{ marginBottom: 10 }}>
            <Text style={{ fontSize: 13, fontFamily: "monospace", fontWeight: "700", color: colors.accent }}>
              {s.key}
            </Text>
            {s.description ? (
              <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>{s.description}</Text>
            ) : null}
          </BotanicalCard>
        ))
      )}

      {module === "audit-logs" && (
        auditLogs.length === 0 ? (
          <BotanicalCard>
            <Text style={{ fontSize: 13, color: colors.textMuted }}>No audit logs recorded yet.</Text>
          </BotanicalCard>
        ) : (
          auditLogs.map((l) => (
            <BotanicalCard key={l.id} style={{ marginBottom: 10 }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: colors.textPrimary }}>{l.action}</Text>
              <Text style={{ fontSize: 11, color: colors.textSecondary }}>{l.entity_type}</Text>
              <Text style={{ fontSize: 10, color: colors.textMuted }}>{l.created_at}</Text>
            </BotanicalCard>
          ))
        )
      )}

      {module === "system-health" && (
        <>
          <AnimatedButton title="Refresh Health Check" variant="outline" onPress={() => void load()} style={{ marginBottom: 12 }} />
          {health.map((svc) => (
            <BotanicalCard key={svc.service} style={{ marginBottom: 10 }}>
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: colors.textPrimary }}>{svc.service}</Text>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "700",
                    color:
                      svc.status === "HEALTHY"
                        ? colors.success
                        : svc.status === "DEGRADED"
                          ? colors.warning
                          : colors.danger,
                  }}
                >
                  {svc.status}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 4 }}>
                {svc.detail ?? "—"}
                {svc.latency_ms != null ? ` · ${svc.latency_ms} ms` : ""}
              </Text>
            </BotanicalCard>
          ))}
        </>
      )}

      {module === "app-releases" && (
        <BotanicalCard>
          <Text style={[styles.title, { color: colors.textPrimary }]}>Android APK Releases</Text>
          <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 6, lineHeight: 19 }}>
            APK storage metadata and signed-URL delivery endpoints are already operational. The full
            upload &amp; publishing interface is scheduled for Phase 10. Never replace the Android
            signing keystore between releases.
          </Text>
        </BotanicalCard>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 32 },
  title: { fontSize: 17, fontWeight: "700" },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
});
