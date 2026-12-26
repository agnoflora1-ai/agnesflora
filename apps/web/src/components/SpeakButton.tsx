"use client";

import React, { useEffect, useState } from "react";
import { Square, Volume2 } from "lucide-react";

export function SpeakButton({
  text,
  label = "Listen",
  rate = 0.92,
  lang = "en-IN",
  compact = false,
  className = "",
}: {
  text: string;
  label?: string;
  rate?: number;
  lang?: string;
  compact?: boolean;
  className?: string;
}) {
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    setSupported(typeof window !== "undefined" && "speechSynthesis" in window);
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  if (!supported || !text.trim()) return null;

  const handleToggle = () => {
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = rate;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(utter);
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleToggle}
        title={speaking ? "Stop audio" : label}
        aria-label={speaking ? "Stop audio" : label}
        className={`inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface-glass)] text-emeraldBrand transition-colors hover:border-emeraldBrand/50 hover:bg-emeraldBrand/10 dark:text-emeraldBrand-dark ${className}`}
      >
        {speaking ? <Square className="h-3 w-3 fill-current" /> : <Volume2 className="h-3.5 w-3.5" />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-glass)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-emeraldBrand/40 ${className}`}
    >
      {speaking ? (
        <Square className="h-3.5 w-3.5 fill-current text-emeraldBrand dark:text-emeraldBrand-dark" />
      ) : (
        <Volume2 className="h-3.5 w-3.5 text-emeraldBrand dark:text-emeraldBrand-dark" />
      )}
      {speaking ? "Stop" : label}
    </button>
  );
}
