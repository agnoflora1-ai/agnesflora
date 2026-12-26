"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Flame,
  GraduationCap,
  HelpCircle,
  Leaf,
  RotateCcw,
  Share2,
  Sparkles,
  XCircle,
} from "lucide-react";
import { PLANT_CATEGORY_LABELS } from "@agnesflora/constants";
import type { PublicPlantSummary } from "@agnesflora/shared-types";
import { SpeakButton } from "@/components/SpeakButton";

type QuizMode = "mixed" | "photo" | "scientific";
type QuestionKind = "photo" | "common_to_scientific" | "scientific_to_common" | "family";

interface QuizQuestion {
  id: string;
  kind: QuestionKind;
  prompt: string;
  subprompt?: string;
  imageUrl?: string | null;
  target: PublicPlantSummary;
  options: Array<{ id: string; label: string; italic?: boolean }>;
  correctId: string;
}

const BEST_SCORE_KEY = "agnesflora:quiz-best";

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

function buildQuestions(
  plants: PublicPlantSummary[],
  mode: QuizMode,
  requestedCount: number
): QuizQuestion[] {
  if (plants.length < 4) return [];

  const withPhotos = plants.filter((p) => Boolean(p.primary_image_url));
  const pool = mode === "photo" ? withPhotos : plants;
  if (pool.length < 4) return [];

  const selected = shuffle(pool).slice(0, Math.min(requestedCount, pool.length));
  const families = Array.from(
    new Set(plants.map((p) => p.family?.trim()).filter((f): f is string => Boolean(f)))
  );

  return selected.map((target, idx) => {
    const allowedKinds: QuestionKind[] = [];
    if (mode === "photo") {
      allowedKinds.push("photo");
    } else if (mode === "scientific") {
      allowedKinds.push("common_to_scientific", "scientific_to_common");
    } else {
      if (target.primary_image_url) allowedKinds.push("photo");
      allowedKinds.push("common_to_scientific", "scientific_to_common");
      if (target.family && families.length >= 4) allowedKinds.push("family");
    }

    const kind = allowedKinds[idx % allowedKinds.length] ?? "common_to_scientific";

    if (kind === "photo") {
      const distractors = shuffle(
        plants.filter((p) => p.id !== target.id && p.common_name !== target.common_name)
      ).slice(0, 3);
      const options = shuffle([target, ...distractors]).map((p) => ({
        id: p.id,
        label: p.common_name,
      }));
      return {
        id: `${target.id}-photo-${idx}`,
        kind,
        prompt: "Which campus species is shown in this photograph?",
        subprompt: target.location_name ? `Spotted near ${target.location_name}` : undefined,
        imageUrl: target.primary_image_url,
        target,
        options,
        correctId: target.id,
      };
    }

    if (kind === "scientific_to_common") {
      const distractors = shuffle(
        plants.filter((p) => p.id !== target.id && p.common_name !== target.common_name)
      ).slice(0, 3);
      const options = shuffle([target, ...distractors]).map((p) => ({
        id: p.id,
        label: p.common_name,
      }));
      return {
        id: `${target.id}-sci2com-${idx}`,
        kind,
        prompt: target.scientific_name,
        subprompt: "Which common name matches this scientific name?",
        imageUrl: null,
        target,
        options,
        correctId: target.id,
      };
    }

    if (kind === "family" && target.family && families.length >= 4) {
      const wrongFamilies = shuffle(families.filter((f) => f !== target.family)).slice(0, 3);
      const options = shuffle([target.family, ...wrongFamilies]).map((fam) => ({
        id: fam,
        label: fam,
      }));
      return {
        id: `${target.id}-fam-${idx}`,
        kind,
        prompt: `Which botanical family does ${target.common_name} belong to?`,
        subprompt: target.scientific_name,
        imageUrl: null,
        target,
        options,
        correctId: target.family,
      };
    }

    // Default: common_to_scientific
    const distractors = shuffle(
      plants.filter((p) => p.id !== target.id && p.scientific_name !== target.scientific_name)
    ).slice(0, 3);
    const options = shuffle([target, ...distractors]).map((p) => ({
      id: p.id,
      label: p.scientific_name,
      italic: true,
    }));
    return {
      id: `${target.id}-com2sci-${idx}`,
      kind: "common_to_scientific",
      prompt: `What is the scientific name of ${target.common_name}?`,
      subprompt: PLANT_CATEGORY_LABELS[target.category],
      imageUrl: null,
      target,
      options,
      correctId: target.id,
    };
  });
}

export function QuizClient({ plants }: { plants: PublicPlantSummary[] }) {
  const [stage, setStage] = useState<"setup" | "playing" | "summary">("setup");
  const [mode, setMode] = useState<QuizMode>("mixed");
  const [count, setCount] = useState<number>(5);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [bestPercent, setBestPercent] = useState<number | null>(null);
  const [history, setHistory] = useState<
    Array<{ question: QuizQuestion; chosenId: string; correct: boolean }>
  >([]);
  const [copiedShare, setCopiedShare] = useState(false);

  const photoCount = useMemo(
    () => plants.filter((p) => Boolean(p.primary_image_url)).length,
    [plants]
  );
  const canRunPhotoMode = photoCount >= 4;
  const maxPool = mode === "photo" ? photoCount : plants.length;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(BEST_SCORE_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
          setBestPercent(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const currentQuestion = questions[currentIdx] ?? null;

  const startQuiz = useCallback(
    (overrideMode?: QuizMode) => {
      const chosenMode = overrideMode ?? mode;
      const generated = buildQuestions(plants, chosenMode, count);
      if (generated.length === 0) return;
      setQuestions(generated);
      setCurrentIdx(0);
      setSelectedOption(null);
      setScore(0);
      setStreak(0);
      setBestStreak(0);
      setHistory([]);
      setStage("playing");
    },
    [plants, mode, count]
  );

  const handleAnswer = useCallback(
    (optionId: string) => {
      if (!currentQuestion || selectedOption !== null) return;
      const isCorrect = optionId === currentQuestion.correctId;
      setSelectedOption(optionId);
      setHistory((prev) => [...prev, { question: currentQuestion, chosenId: optionId, correct: isCorrect }]);
      if (isCorrect) {
        setScore((s) => s + 1);
        setStreak((st) => {
          const next = st + 1;
          setBestStreak((bs) => Math.max(bs, next));
          return next;
        });
      } else {
        setStreak(0);
      }
    },
    [currentQuestion, selectedOption]
  );

  const handleNext = useCallback(() => {
    if (currentIdx + 1 >= questions.length) {
      const pct = Math.round((score / Math.max(questions.length, 1)) * 100);
      setBestPercent((prev) => {
        const next = prev === null ? pct : Math.max(prev, pct);
        try {
          window.localStorage.setItem(BEST_SCORE_KEY, String(next));
        } catch {
          // ignore
        }
        return next;
      });
      setStage("summary");
      return;
    }
    setCurrentIdx((i) => i + 1);
    setSelectedOption(null);
  }, [currentIdx, questions.length, score]);

  // Keyboard shortcuts (1-4 to answer, Enter/Space to advance)
  useEffect(() => {
    if (stage !== "playing" || !currentQuestion) return;
    const onKey = (e: KeyboardEvent) => {
      if (["1", "2", "3", "4"].includes(e.key) && selectedOption === null) {
        const opt = currentQuestion.options[Number(e.key) - 1];
        if (opt) handleAnswer(opt.id);
      } else if ((e.key === "Enter" || e.key === " ") && selectedOption !== null) {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stage, currentQuestion, selectedOption, handleAnswer, handleNext]);

  const handleShareScore = async () => {
    const pct = Math.round((score / Math.max(questions.length, 1)) * 100);
    const shareUrl =
      typeof window !== "undefined" ? `${window.location.origin}/quiz` : "";
    const text = `I scored ${score}/${questions.length} (${pct}%) on the AgnesFlora Botanical Quiz at St. Agnes College! Can you beat it?`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: "AgnesFlora Botanical Quiz", text, url: shareUrl });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${shareUrl}`.trim());
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2200);
    } catch {
      // ignore
    }
  };

  if (plants.length < 4) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
        <div className="glass-panel rounded-[32px] p-10 shadow-glass dark:shadow-glassDark">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emeraldBrand/15 text-emeraldBrand dark:text-emeraldBrand-dark">
            <GraduationCap className="h-8 w-8" strokeWidth={1.5} />
          </span>
          <h1 className="mt-5 font-display text-4xl font-semibold text-[var(--text-primary)]">
            Botanical Quiz Coming Soon
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
            The interactive quiz generates every question automatically from real,
            faculty-approved campus plants. Publish at least <strong>4 approved plants</strong>{" "}
            to unlock live quizzes for college events and visiting school groups.
          </p>
          <p className="mt-2 font-mono text-xs text-[var(--text-muted)]">
            Currently approved: {plants.length} / 4
          </p>
          <Link
            href="/explore"
            className="mt-7 inline-flex items-center gap-2 rounded-full bg-forest px-6 py-2.5 text-sm font-semibold text-ivory hover:opacity-90 dark:bg-emeraldBrand-dark dark:text-forest-deep"
          >
            Explore Campus Flora <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    );
  }

  // SETUP SCREEN
  if (stage === "setup") {
    const modeOptions: Array<{
      id: QuizMode;
      title: string;
      desc: string;
      disabled?: boolean;
      badge?: string;
    }> = [
      {
        id: "mixed",
        title: "Mixed Challenge",
        desc: "Photos, scientific names, and botanical families from across campus.",
        badge: "Recommended",
      },
      {
        id: "photo",
        title: "Photo Identification",
        desc: "Identify approved campus species directly from real field photographs.",
        disabled: !canRunPhotoMode,
        badge: canRunPhotoMode ? `${photoCount} photos` : "Needs 4 photos",
      },
      {
        id: "scientific",
        title: "Scientific Names",
        desc: "Match common names and italicized Latin binomials accurately.",
        badge: "Botany Focus",
      },
    ];

    const lengthOptions = [5, 10, 15].filter((n) => n <= maxPool || n === 5);

    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emeraldBrand/30 bg-emeraldBrand/10 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-emeraldBrand dark:text-emeraldBrand-dark">
            <Sparkles className="h-3.5 w-3.5" /> Interactive Campus Learning
          </span>
          <h1 className="mt-4 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-6xl">
            Botanical Quiz
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            Every question is auto-generated from <strong>{plants.length}</strong> real,
            faculty-approved plants growing across St. Agnes College. Perfect for
            campus fests, botany revisions, and visiting school groups.
          </p>
          {bestPercent !== null && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-3.5 py-1 text-xs font-medium text-[var(--text-secondary)]">
              <Award className="h-3.5 w-3.5 text-emeraldBrand dark:text-emeraldBrand-dark" />
              Your best score on this device: <strong>{bestPercent}%</strong>
            </p>
          )}
        </div>

        <div className="glass-panel mt-10 rounded-[32px] p-6 shadow-glass dark:shadow-glassDark sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
            1. Choose Quiz Mode
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {modeOptions.map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={opt.disabled}
                  onClick={() => setMode(opt.id)}
                  className={`rounded-2xl border p-4 text-left transition-all ${
                    opt.disabled
                      ? "cursor-not-allowed border-[var(--border)] opacity-50"
                      : active
                      ? "border-emeraldBrand bg-emeraldBrand/10 ring-1 ring-emeraldBrand dark:border-emeraldBrand-dark"
                      : "border-[var(--border)] bg-[var(--surface)]/70 hover:border-emeraldBrand/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-xl font-semibold text-[var(--text-primary)]">
                      {opt.title}
                    </span>
                  </div>
                  {opt.badge && (
                    <span className="mt-1 inline-block rounded-full bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-emeraldBrand dark:text-emeraldBrand-dark">
                      {opt.badge}
                    </span>
                  )}
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>

          <p className="mt-8 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
            2. Number of Questions
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {lengthOptions.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setCount(n)}
                className={`rounded-full border px-5 py-2 text-sm font-semibold transition-colors ${
                  count === n
                    ? "border-forest bg-forest text-ivory dark:border-emeraldBrand-dark dark:bg-emeraldBrand-dark dark:text-forest-deep"
                    : "border-[var(--border)] bg-[var(--surface)]/70 text-[var(--text-secondary)] hover:border-emeraldBrand/40"
                }`}
              >
                {n > maxPool ? `All (${maxPool})` : `${n} Questions`}
              </button>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-6">
            <p className="text-xs text-[var(--text-muted)]">
              Tip: Use keys <kbd className="rounded border border-[var(--border)] px-1.5 py-0.5 font-mono text-[10px]">1</kbd>–<kbd className="rounded border border-[var(--border)] px-1.5 py-0.5 font-mono text-[10px]">4</kbd> to answer and <kbd className="rounded border border-[var(--border)] px-1.5 py-0.5 font-mono text-[10px]">Enter</kbd> for next — great on a projector.
            </p>
            <button
              type="button"
              onClick={() => startQuiz()}
              className="inline-flex items-center gap-2 rounded-full bg-forest px-7 py-3 text-sm font-semibold text-ivory shadow-sm transition-transform hover:scale-[1.02] hover:opacity-95 dark:bg-emeraldBrand-dark dark:text-forest-deep"
            >
              Start Quiz <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // SUMMARY SCREEN
  if (stage === "summary") {
    const total = questions.length;
    const pct = Math.round((score / Math.max(total, 1)) * 100);
    const tier =
      pct >= 90
        ? "Master Botanist"
        : pct >= 70
        ? "Campus Naturalist"
        : pct >= 50
        ? "Budding Explorer"
        : "Keep Exploring!";

    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="glass-panel rounded-[32px] p-8 text-center shadow-glass dark:shadow-glassDark">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emeraldBrand/15 text-emeraldBrand dark:text-emeraldBrand-dark">
            <Award className="h-8 w-8" strokeWidth={1.6} />
          </span>
          <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.2em] text-emeraldBrand dark:text-emeraldBrand-dark">
            {tier}
          </p>
          <h1 className="mt-1 font-display text-5xl font-semibold text-[var(--text-primary)]">
            {score} / {total}
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Accuracy: <strong>{pct}%</strong>
            {bestStreak > 1 ? ` · Best streak: ${bestStreak} in a row` : ""}
            {bestPercent !== null ? ` · Device best: ${bestPercent}%` : ""}
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => startQuiz()}
              className="inline-flex items-center gap-2 rounded-full bg-forest px-6 py-2.5 text-sm font-semibold text-ivory hover:opacity-90 dark:bg-emeraldBrand-dark dark:text-forest-deep"
            >
              <RotateCcw className="h-4 w-4" /> Play Again
            </button>
            <button
              type="button"
              onClick={() => setStage("setup")}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:border-emeraldBrand/40"
            >
              Change Mode
            </button>
            <button
              type="button"
              onClick={handleShareScore}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:border-emeraldBrand/40"
            >
              {copiedShare ? (
                <>
                  <Check className="h-4 w-4 text-emeraldBrand" /> Copied Score
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4 text-emeraldBrand dark:text-emeraldBrand-dark" /> Share Score
                </>
              )}
            </button>
          </div>
        </div>

        {/* Review List */}
        <h2 className="mt-10 font-display text-3xl font-semibold text-[var(--text-primary)]">
          Review Answers
        </h2>
        <div className="mt-4 space-y-3">
          {history.map(({ question, correct }, i) => (
            <div
              key={question.id}
              className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4"
            >
              <div className="flex items-start gap-3">
                {correct ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emeraldBrand dark:text-emeraldBrand-dark" />
                ) : (
                  <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
                )}
                <div>
                  <p className="text-xs font-mono text-[var(--text-muted)]">Q{i + 1}</p>
                  <p className="font-display text-xl font-semibold text-[var(--text-primary)]">
                    {question.target.common_name}
                  </p>
                  <p className="text-xs italic text-emeraldBrand dark:text-emeraldBrand-dark">
                    {question.target.scientific_name}
                    {question.target.family ? ` · ${question.target.family}` : ""}
                  </p>
                </div>
              </div>
              <Link
                href={`/plants/${question.target.slug}`}
                className="rounded-full border border-[var(--border)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-emeraldBrand/40"
              >
                View Profile →
              </Link>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // PLAYING SCREEN
  if (!currentQuestion) return null;
  const progressPct = Math.round(((currentIdx + (selectedOption ? 1 : 0)) / questions.length) * 100);
  const isAnswered = selectedOption !== null;
  const isCurrentCorrect = selectedOption === currentQuestion.correctId;

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      {/* Top Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">
          Question {currentIdx + 1} of {questions.length}
        </span>
        <div className="flex items-center gap-3 text-xs font-semibold">
          {streak >= 2 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-3 py-1 text-amber-700 dark:text-amber-300">
              <Flame className="h-3.5 w-3.5" /> {streak} streak
            </span>
          )}
          <span className="rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-3 py-1 font-mono text-[var(--text-primary)]">
            Score: {score}
          </span>
          <button
            type="button"
            onClick={() => setStage("setup")}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            Quit
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)]">
        <div
          className="h-full rounded-full bg-emeraldBrand transition-all duration-300 dark:bg-emeraldBrand-dark"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Question Card */}
      <div className="glass-panel mt-6 overflow-hidden rounded-[32px] p-6 shadow-glass dark:shadow-glassDark sm:p-8">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-elevated)] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-emeraldBrand dark:text-emeraldBrand-dark">
          <HelpCircle className="h-3 w-3" />
          {currentQuestion.kind === "photo"
            ? "Photo Identification"
            : currentQuestion.kind === "family"
            ? "Botanical Family"
            : currentQuestion.kind === "scientific_to_common"
            ? "Latin → Common Name"
            : "Common → Scientific Name"}
        </span>

        {currentQuestion.imageUrl && (
          <div className="mt-5 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={currentQuestion.imageUrl}
              alt="Identify this campus plant"
              className="mx-auto max-h-[340px] w-full object-contain sm:object-cover"
            />
          </div>
        )}

        <h2
          className={`mt-5 font-display text-3xl font-semibold leading-snug text-[var(--text-primary)] sm:text-4xl ${
            currentQuestion.kind === "scientific_to_common" ? "italic" : ""
          }`}
        >
          {currentQuestion.prompt}
        </h2>
        {currentQuestion.subprompt && (
          <p
            className={`mt-1.5 text-sm text-[var(--text-muted)] ${
              currentQuestion.kind === "family" ? "italic" : ""
            }`}
          >
            {currentQuestion.subprompt}
          </p>
        )}

        {/* Answer Options */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {currentQuestion.options.map((opt, idx) => {
            const chosen = selectedOption === opt.id;
            const correct = opt.id === currentQuestion.correctId;

            let classes =
              "border-[var(--border)] bg-[var(--surface)]/80 hover:border-emeraldBrand/50 hover:bg-emeraldBrand/5";
            if (isAnswered) {
              if (correct) {
                classes =
                  "border-emeraldBrand bg-emeraldBrand/15 text-[var(--text-primary)] ring-1 ring-emeraldBrand dark:border-emeraldBrand-dark";
              } else if (chosen && !correct) {
                classes =
                  "border-red-500/70 bg-red-500/10 text-red-800 dark:text-red-200";
              } else {
                classes = "border-[var(--border)] opacity-60";
              }
            }

            return (
              <button
                key={opt.id}
                type="button"
                disabled={isAnswered}
                onClick={() => handleAnswer(opt.id)}
                className={`flex items-center justify-between gap-3 rounded-2xl border p-4 text-left transition-all ${classes}`}
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border)] font-mono text-xs text-[var(--text-muted)]">
                    {idx + 1}
                  </span>
                  <span
                    className={`text-sm font-semibold sm:text-base ${opt.italic ? "italic" : ""}`}
                  >
                    {opt.label}
                  </span>
                </div>
                {isAnswered && correct && (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emeraldBrand dark:text-emeraldBrand-dark" />
                )}
                {isAnswered && chosen && !correct && (
                  <XCircle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
                )}
              </button>
            );
          })}
        </div>

        {/* Feedback Reveal + Next Button */}
        {isAnswered && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface-elevated)]/80 p-4">
            <div className="flex items-start gap-3">
              <Leaf
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  isCurrentCorrect
                    ? "text-emeraldBrand dark:text-emeraldBrand-dark"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              />
              <div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {isCurrentCorrect ? "Correct!" : "Not quite!"} — {currentQuestion.target.common_name}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span className="italic">{currentQuestion.target.scientific_name}</span>
                  <SpeakButton
                    compact
                    text={currentQuestion.target.scientific_name}
                    label="Pronounce scientific name"
                    rate={0.8}
                    lang="en-US"
                  />
                  {currentQuestion.target.family && <span>· Family {currentQuestion.target.family}</span>}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleNext}
              className="inline-flex items-center gap-1.5 rounded-full bg-forest px-5 py-2 text-xs font-semibold text-ivory hover:opacity-90 dark:bg-emeraldBrand-dark dark:text-forest-deep"
            >
              {currentIdx + 1 >= questions.length ? "See Results" : "Next Question"}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
