"use client";

import { useEffect, useRef } from "react";
import { API_ENDPOINTS } from "@agnesflora/constants";
import { API_BASE_URL } from "@/lib/api";

/**
 * Privacy-safe client beacon that records a real QR_SCAN once per browser session
 * and a PAGE_VIEW on subsequent refreshes — preventing double-counting SSR prefetches
 * or manual reloads. Zero PII is collected or transmitted.
 */
export function QRScanBeacon({ plantCode }: { plantCode: string }) {
  const sentRef = useRef(false);

  useEffect(() => {
    if (sentRef.current || !plantCode) return;
    sentRef.current = true;

    const storageKey = `agnesflora_qr_scanned_${plantCode}`;
    let eventType: "QR_SCAN" | "PAGE_VIEW" = "QR_SCAN";
    try {
      if (window.sessionStorage.getItem(storageKey)) {
        eventType = "PAGE_VIEW";
      } else {
        window.sessionStorage.setItem(storageKey, "1");
      }
    } catch {
      // sessionStorage unavailable (private browsing restrictions) — backend deduplicates by window
    }

    const endpoint = `${API_BASE_URL}${API_ENDPOINTS.QR_PUBLIC_SCAN(plantCode)}`;
    void fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "WEB", event_type: eventType }),
      keepalive: true,
    }).catch(() => {
      // Non-blocking telemetry failure must never impact public visitor experience.
    });
  }, [plantCode]);

  return null;
}
