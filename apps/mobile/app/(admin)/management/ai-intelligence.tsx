import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { AdminAIAnalytics, DataQualityIssue } from "@agnesflora/shared-types";
import { useAuth } from "@/auth/AuthContext";
import {
  fetchAdminAIAnalytics,
  fetchAdminDataQuality,
  resolveAdminDataQualityIssue,
} from "@/lib/api";
import { useAppTheme } from "@/theme/ThemeContext";
import { BotanicalCard } from "@/components/BotanicalCard";
import { AnimatedButton } from "@/components/AnimatedButton";
import { EmptyState } from "@/components/UIElements";

export default function AdminAIIntelligenceScreen() {
  const { session } = useAuth();
  const { colors } = useAppTheme();
  const [analytics, setAnalytics] = useState<AdminAIAnalytics | null>(null);
  const [issues, setIssues] = useState<DataQualityIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    try {
      const [aRes, dqRes] = await Promise.all([
        fetchAdminAIAnalytics(session.access_token),
        fetchAdminDataQuality(session.access_token),
      ]);
      setAnalytics(aRes.data);
      setIssues(dqRes.data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleResolve = async (issueId: string) => {
    if (!session?.access_token) return;
    try {
      await resolveAdminDataQualityIssue(session.access_token, issueId);
      setIssues((prev) => prev.filter((i) => i.id !== issueId));
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Could not resolve issue.");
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
      {analytics ? (
        <>
          <BotanicalCard>
            <Text style={[styles.title, { color: colors.textPrimary }]}>Collection Insights</Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 6 }}>
              Approved: {analytics.collection_insights.total_approved_plants} · Families:{" "}
              {analytics.collection_insights.unique_families} · Genera:{" "}
              {analytics.collection_insights.unique_genera}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 4 }}>
              Missing taxonomy: {analytics.collection_insights.missing_taxonomy} · Missing photos:{" "}
              {analytics.collection_insights.missing_photos} · Missing descriptions:{" "}
              {analytics.collection_insights.missing_descriptions}
            </Text>
          </BotanicalCard>

          <BotanicalCard style={{ marginTop: 12 }}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              AI Identification Usage
            </Text>
            <Text style={{ fontSize: 12, color: colors.accent, fontWeight: "700", marginTop: 4 }}>
              Provider: {analytics.ai_usage_insights.provider} (
              {analytics.ai_usage_insights.model_configured ? "Configured" : "Not Configured"})
            </Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 6 }}>
              Total Requests: {analytics.ai_usage_insights.total_requests} · Avg:{" "}
              {analytics.ai_usage_insights.avg_processing_ms} ms
            </Text>
            <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 4 }}>
              High/Moderate: {analytics.ai_usage_insights.high_or_moderate} · Low:{" "}
              {analytics.ai_usage_insights.low_confidence} · Unavailable:{" "}
              {analytics.ai_usage_insights.model_unavailable} · Errors:{" "}
              {analytics.ai_usage_insights.errors}
            </Text>
          </BotanicalCard>

          <BotanicalCard style={{ marginTop: 12 }}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              Search Insights
            </Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 6 }}>
              Queries: {analytics.search_insights.total_queries} · Zero-match:{" "}
              {analytics.search_insights.zero_match_queries}
            </Text>
            {analytics.search_insights.top_zero_matches.map((zm) => (
              <Text key={zm.query} style={{ fontSize: 12, color: colors.textMuted, marginTop: 3 }}>
                • &ldquo;{zm.query}&rdquo; ({zm.count})
              </Text>
            ))}
          </BotanicalCard>
        </>
      ) : null}

      <Text style={[styles.secHeader, { color: colors.textPrimary }]}>
        Data-Quality Issues ({issues.length})
      </Text>
      {issues.length === 0 ? (
        <BotanicalCard>
          <EmptyState
            icon="checkmark-circle-outline"
            title="No Issues Detected"
            description="All botanical records passed the rule-based quality checks."
          />
        </BotanicalCard>
      ) : (
        issues.slice(0, 40).map((issue) => (
          <BotanicalCard key={issue.id} style={{ marginBottom: 10 }}>
            <Text style={{ fontSize: 10, fontWeight: "700", color: colors.warning }}>
              {issue.severity} · {issue.issue_code}
            </Text>
            <Text style={{ fontSize: 14, fontWeight: "700", color: colors.textPrimary, marginTop: 2 }}>
              {issue.message}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>
              {issue.recommendation}
            </Text>
            <AnimatedButton
              title="Mark Resolved"
              variant="outline"
              onPress={() => void handleResolve(issue.id)}
              style={{ marginTop: 10, paddingVertical: 8 }}
            />
          </BotanicalCard>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 36 },
  title: { fontSize: 17, fontWeight: "700" },
  secHeader: { fontSize: 18, fontWeight: "700", marginTop: 18, marginBottom: 10 },
});
