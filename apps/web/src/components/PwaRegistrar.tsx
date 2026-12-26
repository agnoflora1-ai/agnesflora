"use client";

import { useEffect } from "react";

/**
 * Registers the AgnesFlora service worker silently for offline reading
 * and home-screen installability. Never forces or displays an install prompt.
 */
export function PwaRegistrar() {
  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      typeof window === "undefined" ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }

    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Service worker registration is progressive enhancement only.
    });
  }, []);

  return null;
}
