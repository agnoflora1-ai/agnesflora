"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { fetchNotifications, markAllRead } from "@/lib/api";

export default function NotificationsPage() {
  const { accessToken } = useAuth();
  const [items, setItems] = useState<
    Array<{ id: string; title: string; body: string; is_read: boolean; created_at: string }>
  >([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await fetchNotifications(accessToken);
      setItems(res.data);
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <PortalShell allowedRoles={["STUDENT", "TEACHER", "SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Notifications</h1>
          <p className="text-sm text-[var(--text-secondary)]">Updates for your account.</p>
        </div>
        <button
          type="button"
          onClick={async () => {
            if (!accessToken) return;
            await markAllRead(accessToken);
            await load();
          }}
          className="rounded-full border border-[var(--border)] px-4 py-2 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
        >
          Mark All Read
        </button>
      </div>

      <div className="mt-6 space-y-3">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading…</p>
        ) : items.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            No notifications yet.
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`portal-card p-5 ${n.is_read ? "opacity-75" : "border-emeraldBrand/40"}`}
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">{n.title}</p>
                {!n.is_read && (
                  <span className="rounded-full bg-emeraldBrand px-2 py-0.5 text-[10px] font-bold text-ivory">
                    NEW
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">{n.body}</p>
              <p className="mt-2 font-mono text-[10px] text-[var(--text-muted)]">{n.created_at}</p>
            </div>
          ))
        )}
      </div>
    </PortalShell>
  );
}
