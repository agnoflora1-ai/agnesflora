"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Leaf } from "lucide-react";

function StaticBotanicalFallback() {
  return (
    <div className="flex h-[320px] w-full items-center justify-center sm:h-[400px] lg:h-[460px]">
      <div className="relative flex h-64 w-64 flex-col items-center justify-center rounded-full border border-emeraldBrand/25 bg-gradient-to-br from-emeraldBrand/15 via-sage-soft/20 to-ivory/10 text-center">
        <div className="absolute inset-4 rounded-full border border-dashed border-sage/40" />
        <Leaf className="mb-3 h-14 w-14 text-emeraldBrand dark:text-emeraldBrand-dark" strokeWidth={1.3} />
        <span className="font-display text-2xl tracking-wide text-[var(--text-primary)]">
          AgnesFlora
        </span>
        <span className="mt-1 font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
          Living Herbarium
        </span>
      </div>
    </div>
  );
}

const BotanicalHeroScene = dynamic(() => import("./BotanicalHeroScene"), {
  ssr: false,
  loading: () => <StaticBotanicalFallback />,
});

export function BotanicalHeroCanvas() {
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const checkWebGL = () => {
      try {
        const canvas = document.createElement("canvas");
        return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
      } catch {
        return false;
      }
    };
    setFallback(mq.matches || !checkWebGL());
    const handler = (event: MediaQueryListEvent) => setFallback(event.matches || !checkWebGL());
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  if (fallback) {
    return <StaticBotanicalFallback />;
  }

  return <BotanicalHeroScene onContextLost={() => setFallback(true)} />;
}
