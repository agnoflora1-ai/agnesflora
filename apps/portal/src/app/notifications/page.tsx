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
  const [filter, setFilter] = useState<"ALL" | "UNREAD">("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchNotifications(accessToken);
      setItems(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load notifications.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const unreadCount = items.filter((n) => !n.is_read).length;
  const visible = filter === "UNREAD" ? items.filter((n) => !n.is_read) : items;

  return (
    <PortalShell allowedRoles={["STUDENT", "TEACHER", "SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">
            Notifications{" "}
            {unreadCount > 0 && (
              <span className="ml-1 rounded-full bg-emeraldBrand px-2.5 py-0.5 align-middle font-mono text-xs font-semibold text-ivory">
                {unreadCount}
              </span>
            )}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">Updates for your account.</p>
        </div>
        <button
          type="button"
          disabled={unreadCount === 0}
          onClick={async () => {
            if (!accessToken) return;
            await markAllRead(accessToken);
            await load();
          }}
          className="rounded-full border border-[var(--border)] px-4 py-2 text-xs font-semibold hover:bg-[var(--surface-elevated)] disabled:opacity-40"
        >
          Mark All Read
        </button>
      </div>

      <div className="mt-4 flex gap-2">
        {(["ALL", "UNREAD"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              filter === f
                ? "bg-forest text-ivory"
                : "border border-[var(--border)] bg-[var(--surface)]"
            }`}
          >
            {f === "ALL" ? `All (${items.length})` : `Unread (${unreadCount})`}
          </button>
        ))}
      </div>

      {error && (
        <p className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}

      <div className="mt-5 space-y-3">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading…</p>
        ) : visible.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            {filter === "UNREAD" ? "All caught up — no unread notifications." : "No notifications yet."}
          </div>
        ) : (
          visible.map((n) => (
            <div
              key={n.id}
              className={`portal-card p-5 ${n.is_read ? "opacity-75" : "border-emeraldBrand/40"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">{n.title}</p>
                {!n.is_read && (
                  <span className="rounded-full bg-emeraldBrand px-2 py-0.5 text-[10px] font-bold text-ivory">
                    NEW
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">{n.body}</p>
              <p className="mt-2 font-mono text-[10px] text-[var(--text-muted)]">
                {n.created_at ? new Date(n.created_at).toLocaleString() : ""}
              </p>
            </div>
          ))
        )}
      </div>
    </PortalShell>
  );
}
