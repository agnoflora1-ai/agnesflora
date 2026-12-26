"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { fetchAdminAIAnalytics } from "@/lib/api";

interface AIAnalyticsPayload {
  collection_insights?: {
    total_approved_plants?: number;
    unique_families?: number;
    unique_genera?: number;
    missing_taxonomy?: number;
    missing_photos?: number;
    missing_descriptions?: number;
    native_count?: number;
    exotic_count?: number;
  };
  ai_usage_insights?: {
    provider?: string;
    model_configured?: boolean;
    total_requests?: number;
    high_or_moderate?: number;
    low_confidence?: number;
    model_unavailable?: number;
    errors?: number;
    avg_processing_ms?: number;
  };
  search_insights?: {
    total_queries?: number;
    zero_match_queries?: number;
    top_zero_matches?: Array<{ query: string; count: number }>;
  };
  open_data_quality_issues?: number;
}

export default function AdminIntelligencePage() {
  const { accessToken } = useAuth();
  const [data, setData] = useState<AIAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    fetchAdminAIAnalytics(accessToken)
      .then((res) => setData(res.data as AIAnalyticsPayload))
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load botanical intelligence.")
      )
      .finally(() => setLoading(false));
  }, [accessToken]);

  const col = data?.collection_insights;
  const ai = data?.ai_usage_insights;
  const srch = data?.search_insights;

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <h1 className="font-display text-4xl font-semibold">AI &amp; Data Quality Insights</h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Live metrics derived from approved plants, search queries, and botanical identification
        provider status.
      </p>

      {error && (
        <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <p className="mt-8 text-sm text-[var(--text-muted)]">Loading analytics…</p>
      ) : (
        <div className="mt-6 space-y-6">
          {/* Open Data Quality Banner */}
          <div className="portal-card flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Open Data Quality Issues
              </p>
              <p className="mt-1 font-display text-3xl font-semibold">
                {data?.open_data_quality_issues ?? 0}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-[var(--text-secondary)]">
                Identification Provider:{" "}
                <strong className="font-mono">{ai?.provider ?? "none"}</strong>
              </span>
              <StatusBadge status={ai?.model_configured ? "ACTIVE" : "DEGRADED"} />
            </div>
          </div>

          {/* Collection Insights */}
          <section className="portal-card p-6">
            <h2 className="font-display text-2xl font-semibold">Collection Insights</h2>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Approved Plants", value: col?.total_approved_plants ?? 0 },
                { label: "Unique Families", value: col?.unique_families ?? 0 },
                { label: "Unique Genera", value: col?.unique_genera ?? 0 },
                { label: "Native / Exotic", value: `${col?.native_count ?? 0} / ${col?.exotic_count ?? 0}` },
                { label: "Missing Taxonomy", value: col?.missing_taxonomy ?? 0 },
                { label: "Missing Photos", value: col?.missing_photos ?? 0 },
                { label: "Missing Descriptions", value: col?.missing_descriptions ?? 0 },
              ].map((m) => (
                <div
                  key={m.label}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 text-center"
                >
                  <p className="font-display text-2xl font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
                    {m.value}
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">{m.label}</p>
                </div>
              ))}
            </div>
          </section>

          {/* AI Usage */}
          <section className="portal-card p-6">
            <h2 className="font-display text-2xl font-semibold">AI Identification Usage</h2>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                { label: "Total Requests", value: ai?.total_requests ?? 0 },
                { label: "High / Moderate", value: ai?.high_or_moderate ?? 0 },
                { label: "Low Confidence", value: ai?.low_confidence ?? 0 },
                { label: "Model Unavailable", value: ai?.model_unavailable ?? 0 },
                { label: "Avg Latency (ms)", value: ai?.avg_processing_ms ?? 0 },
              ].map((m) => (
                <div
                  key={m.label}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 text-center"
                >
                  <p className="font-display text-2xl font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
                    {m.value}
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">{m.label}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Search Insights */}
          <section className="portal-card p-6">
            <h2 className="font-display text-2xl font-semibold">Search Activity</h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Total logged queries: <strong>{srch?.total_queries ?? 0}</strong> · Zero-match
              queries: <strong>{srch?.zero_match_queries ?? 0}</strong>
            </p>
            {(srch?.top_zero_matches ?? []).length === 0 ? (
              <p className="mt-3 text-sm text-[var(--text-muted)]">No zero-match queries logged.</p>
            ) : (
              <div className="mt-4 space-y-2">
                {srch?.top_zero_matches?.map((item) => (
                  <div
                    key={item.query}
                    className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-xs"
                  >
                    <span className="font-medium">&ldquo;{item.query}&rdquo;</span>
                    <span className="font-mono text-[var(--text-muted)]">{item.count}x</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </PortalShell>
  );
}
