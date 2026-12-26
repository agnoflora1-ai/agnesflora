"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Camera, CheckCircle2, Info, Leaf, Search, Sparkles, Upload } from "lucide-react";
import { API_ENDPOINTS } from "@agnesflora/constants";
import type { APIResponse, IdentificationResponseData } from "@agnesflora/shared-types";
import { API_BASE_URL } from "@/lib/api";

const ORGANS = [
  { id: "auto", label: "Auto / Unsure" },
  { id: "leaf", label: "Leaf" },
  { id: "flower", label: "Flower" },
  { id: "fruit", label: "Fruit" },
  { id: "bark", label: "Stem / Bark" },
  { id: "whole_plant", label: "Whole Plant" },
] as const;

export function IdentifyClient() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [organ, setOrgan] = useState<string>("auto");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IdentificationResponseData | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<string | null>(null);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setError(null);
    setResult(null);
    setFeedbackSent(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(picked.type)) {
      setError("Please choose a JPEG, PNG, or WebP photograph.");
      return;
    }
    if (picked.size > 10 * 1024 * 1024) {
      setError("Photograph exceeds the 10 MB limit.");
      return;
    }
    setFile(picked);
    setPreview(URL.createObjectURL(picked));
  };

  const handleSubmit = async () => {
    if (!file) return;
    setLoading(true);
    setError(null);
    setFeedbackSent(null);
    try {
      const form = new FormData();
      form.append("image", file);
      form.append("organ", organ);
      const resp = await fetch(`${API_BASE_URL}${API_ENDPOINTS.PUBLIC_AI_IDENTIFY}`, {
        method: "POST",
        body: form,
      });
      if (!resp.ok) throw new Error(`Request failed (${resp.status})`);
      const json = (await resp.json()) as APIResponse<IdentificationResponseData>;
      setResult(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not analyze photograph.");
    } finally {
      setLoading(false);
    }
  };

  const sendFeedback = async (type: string) => {
    if (!result?.request_id) return;
    try {
      await fetch(
        `${API_BASE_URL}${API_ENDPOINTS.PUBLIC_AI_IDENTIFY_FEEDBACK(result.request_id)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ feedback_type: type }),
        }
      );
      setFeedbackSent(type);
    } catch {
      // Non-blocking feedback
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="text-center">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
          <Sparkles className="h-3.5 w-3.5" /> Botanical Intelligence
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          AI-Assisted Plant Identification
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-sm text-[var(--text-secondary)]">
          Upload a clear photograph of a leaf, flower, fruit, or bark to run real image quality
          checks and match candidates against verified St. Agnes College records when an
          identification provider is configured.
        </p>
      </div>

      <div className="glass-panel mt-8 rounded-[28px] p-6 sm:p-8">
        <div className="mb-5 rounded-2xl border border-emeraldBrand/20 bg-emeraldBrand/5 p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          <Info className="mr-1.5 inline h-3.5 w-3.5 text-emeraldBrand" />
          <strong>Privacy notice:</strong> Public visitor photographs are analyzed in memory and
          are <strong>not</strong> permanently stored by default. Never rely on automated
          suggestions for medicinal use or edibility.
        </div>

        <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border)] bg-[var(--surface-elevated)]/40 p-8 text-center transition-colors hover:border-emeraldBrand/50">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Selected plant" className="max-h-72 rounded-2xl object-contain" />
          ) : (
            <>
              <Upload className="h-9 w-9 text-emeraldBrand" />
              <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
                Click to upload or take a plant photograph
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">JPEG, PNG, or WebP · Max 10 MB</p>
            </>
          )}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={onFileChange}
            className="hidden"
          />
        </label>

        <div className="mt-5">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
            Photograph Focus (Optional Context)
          </p>
          <div className="flex flex-wrap gap-2">
            {ORGANS.map((o) => {
              const active = organ === o.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setOrgan(o.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                      : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]"
                  }`}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <p className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!file || loading}
            onClick={() => void handleSubmit()}
            className="inline-flex items-center gap-2 rounded-full bg-forest px-6 py-3 text-sm font-semibold text-ivory disabled:opacity-40 dark:bg-emeraldBrand-dark dark:text-forest-deep"
          >
            <Camera className="h-4 w-4" />
            {loading ? "Analyzing Photograph..." : "Analyze & Identify"}
          </button>
          {file && (
            <button
              type="button"
              onClick={() => {
                setFile(null);
                setPreview(null);
                setResult(null);
              }}
              className="rounded-full border border-[var(--border)] px-5 py-3 text-xs font-semibold text-[var(--text-secondary)]"
            >
              Remove Photo
            </button>
          )}
        </div>
      </div>

      {result && (
        <div className="mt-8 space-y-5">
          {/* Quality Report */}
          <div className="glass-panel rounded-3xl p-6">
            <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
              Image Quality Assessment
            </h2>
            <p className="mt-1 font-mono text-xs text-[var(--text-muted)]">
              {result.image_quality.width}×{result.image_quality.height}px ·{" "}
              {result.image_quality.mime_type} · Sharpness {result.image_quality.sharpness_score} ·
              Brightness {result.image_quality.brightness_mean}
            </p>
            {result.image_quality.warnings.length === 0 ? (
              <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-emeraldBrand dark:text-emeraldBrand-dark">
                <CheckCircle2 className="h-4 w-4" /> Clear resolution and lighting detected.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {result.image_quality.warnings.map((w, i) => (
                  <li
                    key={`${w.code}-${i}`}
                    className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {w.message}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Outcome & Candidates */}
          <div className="glass-panel rounded-3xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
                Outcome: {result.outcome.replaceAll("_", " ")}
              </h2>
              <span className="rounded-full border border-[var(--border)] px-3 py-1 font-mono text-[10px] text-[var(--text-muted)]">
                Provider: {result.provider} · {result.processing_ms} ms
              </span>
            </div>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">{result.message}</p>

            {result.outcome === "MODEL_UNAVAILABLE" && (
              <Link
                href="/search"
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
              >
                <Search className="h-3.5 w-3.5" /> Continue with Smart Botanical Search
              </Link>
            )}

            {result.candidates.length > 0 && (
              <div className="mt-5 space-y-3">
                {result.candidates.map((c) => (
                  <div
                    key={`${c.rank}-${c.scientific_name}`}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]/70 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-display text-xl font-semibold text-[var(--text-primary)]">
                          #{c.rank} {c.common_name || c.scientific_name}
                        </p>
                        <p className="text-sm italic text-emeraldBrand dark:text-emeraldBrand-dark">
                          {c.scientific_name}
                          {c.family ? ` · ${c.family}` : ""}
                        </p>
                      </div>
                      {typeof c.raw_score === "number" && (
                        <span className="rounded-full bg-emeraldBrand/10 px-3 py-1 font-mono text-xs font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
                          Similarity: {c.raw_score.toFixed(2)}
                        </span>
                      )}
                    </div>
                    {c.explanation && (
                      <p className="mt-2 text-xs text-[var(--text-secondary)]">{c.explanation}</p>
                    )}
                    {c.matched_plant ? (
                      <Link
                        href={`/p/${encodeURIComponent(c.matched_plant.code)}`}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-forest px-3.5 py-1.5 text-[11px] font-semibold text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                      >
                        <Leaf className="h-3 w-3" /> Verified Campus Record ({c.matched_plant.code})
                      </Link>
                    ) : (
                      <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                        External model suggestion — not yet matched to an approved campus plaque.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            <p className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
              {result.disclaimer}
            </p>

            {result.request_id && (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">
                <span className="text-xs text-[var(--text-muted)]">Was this helpful?</span>
                {feedbackSent ? (
                  <span className="text-xs font-semibold text-emeraldBrand">Thank you for your feedback!</span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void sendFeedback("HELPFUL")}
                      className="rounded-full border border-[var(--border)] px-3 py-1 text-xs hover:border-emeraldBrand/50"
                    >
                      Helpful
                    </button>
                    <button
                      type="button"
                      onClick={() => void sendFeedback("INCORRECT")}
                      className="rounded-full border border-[var(--border)] px-3 py-1 text-xs hover:border-red-400"
                    >
                      Incorrect
                    </button>
                    <button
                      type="button"
                      onClick={() => void sendFeedback("NO_MATCH")}
                      className="rounded-full border border-[var(--border)] px-3 py-1 text-xs"
                    >
                      No Match
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
