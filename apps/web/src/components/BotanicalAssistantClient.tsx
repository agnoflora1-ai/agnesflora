"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertTriangle, BookOpen, Leaf, Send, Sparkles } from "lucide-react";
import { API_ENDPOINTS } from "@agnesflora/constants";
import type { APIResponse, BotanicalAssistantAnswer } from "@agnesflora/shared-types";
import { API_BASE_URL } from "@/lib/api";

const EXAMPLES = [
  "What is a pinnate leaf?",
  "Explain the difference between native and exotic plants.",
  "Show me native flowering trees.",
  "What is an inflorescence?",
];

export function BotanicalAssistantClient() {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<BotanicalAssistantAnswer | null>(null);

  const ask = async (qText?: string) => {
    const q = (qText ?? question).trim();
    if (q.length < 2) return;
    setQuestion(q);
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(`${API_BASE_URL}${API_ENDPOINTS.PUBLIC_AI_ASK}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      if (!resp.ok) throw new Error(`Request failed (${resp.status})`);
      const json = (await resp.json()) as APIResponse<BotanicalAssistantAnswer>;
      setAnswer(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not retrieve answer.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="text-center">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
          <Sparkles className="h-3.5 w-3.5" /> Grounded Botanical Q&amp;A
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          Botanical Assistant
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-sm text-[var(--text-secondary)]">
          Answers are retrieved strictly from approved St. Agnes College plant records and the
          verified botanical glossary—every response cites its sources with zero hallucinated
          campus flora.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
        className="glass-panel mt-8 flex items-center gap-2 rounded-full p-2 shadow-glass dark:shadow-glassDark"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about plant morphology, glossary terms, or approved campus species..."
          className="w-full bg-transparent px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || question.trim().length < 2}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory disabled:opacity-40 dark:bg-emeraldBrand-dark dark:text-forest-deep"
        >
          <Send className="h-3.5 w-3.5" /> {loading ? "Searching..." : "Ask"}
        </button>
      </form>

      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {EXAMPLES.map((ex) => (
          <button
            key={ex}
            type="button"
            onClick={() => void ask(ex)}
            className="rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-3.5 py-1.5 text-xs text-[var(--text-secondary)] hover:border-emeraldBrand/40"
          >
            {ex}
          </button>
        ))}
      </div>

      {error && (
        <p className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-center text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}

      {answer && (
        <div className="glass-panel mt-8 rounded-[28px] p-6 sm:p-8">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-emeraldBrand dark:text-emeraldBrand-dark">
            Mode: {answer.mode.replaceAll("_", " ")}
          </p>
          <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-[var(--text-primary)] sm:text-base">
            {answer.answer}
          </div>

          {answer.safety_disclaimer && (
            <p className="mt-5 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {answer.safety_disclaimer}
            </p>
          )}

          {answer.citations.length > 0 && (
            <div className="mt-6 border-t border-[var(--border)] pt-5">
              <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Cited Sources
              </h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {answer.citations.map((cit, i) => (
                  <Link
                    key={`${cit.href}-${i}`}
                    href={cit.href}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]/70 p-4 transition-colors hover:border-emeraldBrand/40"
                  >
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emeraldBrand dark:text-emeraldBrand-dark">
                      {cit.type === "GLOSSARY" ? (
                        <BookOpen className="h-3.5 w-3.5" />
                      ) : (
                        <Leaf className="h-3.5 w-3.5" />
                      )}
                      {cit.title}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                      {cit.snippet}
                    </p>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
