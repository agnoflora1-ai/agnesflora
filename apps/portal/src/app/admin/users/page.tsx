"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, RefreshCw, UserPlus, X } from "lucide-react";
import type { AppRole } from "@agnesflora/shared-types";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import {
  changeAdminUserRole,
  fetchAdminUsers,
  inviteAdminUser,
  setAdminUserStatus,
} from "@/lib/api";

interface AdminUserRow {
  id: string;
  email: string;
  full_name: string;
  role_code: AppRole;
  department_code?: string | null;
  account_status: string;
  is_active: boolean;
  created_at?: string | null;
}

export default function AdminUsersPage() {
  const { accessToken, profile } = useAuth();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [roleTab, setRoleTab] = useState<"ALL" | "STUDENT" | "TEACHER" | "SUPER_ADMIN" | "INACTIVE">("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Invite modal state
  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"STUDENT" | "TEACHER">("STUDENT");
  const [inviteDept, setInviteDept] = useState("");
  const [invitePassword, setInvitePassword] = useState("");
  const [showInvitePwd, setShowInvitePwd] = useState(false);
  const [copiedPwd, setCopiedPwd] = useState(false);
  const [inviting, setInviting] = useState(false);

  const generateStrongPassword = () => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*";
    const arr = new Uint32Array(12);
    window.crypto.getRandomValues(arr);
    const pwd = Array.from(arr, (v) => alphabet[v % alphabet.length]).join("");
    setInvitePassword(pwd);
    setShowInvitePwd(true);
    setCopiedPwd(false);
  };

  const copyInvitePassword = async () => {
    if (!invitePassword) return;
    try {
      await navigator.clipboard.writeText(invitePassword);
      setCopiedPwd(true);
      setTimeout(() => setCopiedPwd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminUsers(accessToken, search);
      setUsers(res.data as unknown as AdminUserRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load users.");
    } finally {
      setLoading(false);
    }
  }, [accessToken, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setInviting(true);
    setError(null);
    setNotice(null);
    const pwd = invitePassword.trim();
    if (pwd && pwd.length < 8) {
      setError("Initial password must be at least 8 characters.");
      setInviting(false);
      return;
    }
    try {
      await inviteAdminUser(accessToken, {
        email: inviteEmail.trim(),
        full_name: inviteName.trim(),
        role: inviteRole,
        department_code: inviteDept.trim() || undefined,
        initial_password: pwd || undefined,
      });
      setNotice(
        pwd
          ? `Account created for ${inviteEmail.trim()} (${inviteRole}) with initial password. Share it securely — the user can change it anytime under Change Password.`
          : `Email invitation sent to ${inviteEmail.trim()} (${inviteRole}).`
      );
      setInviteEmail("");
      setInviteName("");
      setInviteDept("");
      setInvitePassword("");
      setShowInvitePwd(false);
      setShowInvite(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to invite user.");
    } finally {
      setInviting(false);
    }
  };

  const handleStatus = async (
    user: AdminUserRow,
    action: "activate" | "suspend" | "deactivate"
  ) => {
    if (!accessToken) return;
    let reason: string | undefined;
    if (action !== "activate") {
      const entered = window.prompt(
        `Optional reason to ${action} ${user.full_name} (${user.email}):`,
        ""
      );
      if (entered === null) return;
      reason = entered.trim() || undefined;
    }
    setBusyId(user.id);
    setError(null);
    setNotice(null);
    try {
      await setAdminUserStatus(accessToken, user.id, action, reason);
      setNotice(`Account ${user.email} updated (${action}).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action} user.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRoleChange = async (user: AdminUserRow, nextRole: AppRole) => {
    if (!accessToken || nextRole === user.role_code) return;
    let confirmPromotion = false;
    if (nextRole === "SUPER_ADMIN") {
      const ok = window.confirm(
        `Promote ${user.full_name} (${user.email}) to SUPER_ADMIN? This grants unrestricted administrative access.`
      );
      if (!ok) return;
      confirmPromotion = true;
    } else {
      const ok = window.confirm(
        `Change role for ${user.full_name} from ${user.role_code} to ${nextRole}?`
      );
      if (!ok) return;
    }
    setBusyId(user.id);
    setError(null);
    setNotice(null);
    try {
      await changeAdminUserRole(accessToken, user.id, nextRole, confirmPromotion);
      setNotice(`Role for ${user.email} changed to ${nextRole}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change role.");
    } finally {
      setBusyId(null);
    }
  };

  const visibleUsers = users.filter((u) => {
    if (roleTab === "ALL") return true;
    if (roleTab === "INACTIVE") return !u.is_active;
    return u.role_code === roleTab;
  });

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">Users &amp; Roles</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Provision institutional accounts via secure invite flow, adjust roles, and manage
            account status.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowInvite(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold text-ivory"
        >
          <UserPlus className="h-3.5 w-3.5" /> Invite User
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {(["ALL", "STUDENT", "TEACHER", "SUPER_ADMIN", "INACTIVE"] as const).map((tab) => {
          const cnt =
            tab === "ALL"
              ? users.length
              : tab === "INACTIVE"
                ? users.filter((u) => !u.is_active).length
                : users.filter((u) => u.role_code === tab).length;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setRoleTab(tab)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                roleTab === tab
                  ? "bg-forest text-ivory"
                  : "border border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {tab.replace("_", " ")} ({cnt})
            </button>
          );
        })}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
        className="mt-5 flex flex-wrap gap-2"
      >
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, email, or ID..."
          className="min-w-[240px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm"
        />
        <button
          type="submit"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
        >
          Search
        </button>
      </form>

      {error && (
        <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-4 rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs text-emeraldBrand dark:text-emeraldBrand-dark">
          {notice}
        </div>
      )}

      <div className="mt-5 space-y-3">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading users…</p>
        ) : visibleUsers.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            No matching users found.
          </div>
        ) : (
          visibleUsers.map((u) => {
            const isSelf = profile?.user_id === u.id;
            const busy = busyId === u.id;
            return (
              <div
                key={u.id}
                className="portal-card flex flex-wrap items-center justify-between gap-4 p-5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-base font-semibold">{u.full_name || "Unnamed User"}</p>
                    <StatusBadge status={u.account_status || (u.is_active ? "ACTIVE" : "INACTIVE")} />
                    {isSelf && (
                      <span className="rounded-full border border-[var(--border)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                        YOU
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-[var(--text-secondary)]">{u.email}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                    {u.department_code ? `Dept: ${u.department_code} · ` : ""}
                    Joined: {u.created_at ? new Date(u.created_at).toLocaleDateString() : "—"}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Role for ${u.full_name}`}
                    value={u.role_code}
                    disabled={busy || isSelf}
                    onChange={(e) => void handleRoleChange(u, e.target.value as AppRole)}
                    className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    <option value="STUDENT">STUDENT</option>
                    <option value="TEACHER">TEACHER</option>
                    <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                  </select>

                  {u.is_active ? (
                    <>
                      <button
                        type="button"
                        disabled={busy || isSelf}
                        onClick={() => void handleStatus(u, "suspend")}
                        className="rounded-full border border-amber-500/40 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-500/10 disabled:opacity-40 dark:text-amber-300"
                      >
                        Suspend
                      </button>
                      <button
                        type="button"
                        disabled={busy || isSelf}
                        onClick={() => void handleStatus(u, "deactivate")}
                        className="rounded-full border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-500/10 disabled:opacity-40 dark:text-red-300"
                      >
                        Deactivate
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleStatus(u, "activate")}
                      className="rounded-full bg-forest px-3.5 py-1.5 text-xs font-semibold text-ivory disabled:opacity-40"
                    >
                      Activate
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Invite User Modal */}
      {showInvite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="portal-card w-full max-w-md p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold">Invite User</h2>
              <button
                type="button"
                onClick={() => setShowInvite(false)}
                className="rounded-lg border border-[var(--border)] p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Enter or generate an initial password so the user can sign in right away, or leave it
              blank to send a Supabase email invite. Passwords are hashed by Supabase Auth and never
              stored in the database.
            </p>

            <form onSubmit={(e) => void handleInvite(e)} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">Full Name</label>
                <input
                  required
                  minLength={2}
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Institutional Email</label>
                <input
                  required
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold">Role</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as "STUDENT" | "TEACHER")}
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                  >
                    <option value="STUDENT">STUDENT</option>
                    <option value="TEACHER">TEACHER</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Department (optional)</label>
                  <input
                    value={inviteDept}
                    onChange={(e) => setInviteDept(e.target.value)}
                    placeholder="e.g. BOTANY"
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold">
                    Initial Password <span className="font-normal text-[var(--text-muted)]">(optional, min 8)</span>
                  </label>
                  <button
                    type="button"
                    onClick={generateStrongPassword}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
                  >
                    <RefreshCw className="h-3 w-3" /> Generate
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <div className="relative flex-1">
                    <input
                      type={showInvitePwd ? "text" : "password"}
                      value={invitePassword}
                      onChange={(e) => setInvitePassword(e.target.value)}
                      placeholder="Leave blank to email invite link"
                      className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2 pl-3 pr-9 text-sm font-mono"
                    />
                    <button
                      type="button"
                      aria-label={showInvitePwd ? "Hide password" : "Show password"}
                      onClick={() => setShowInvitePwd((v) => !v)}
                      className="absolute right-2.5 top-2.5 text-[var(--text-muted)]"
                    >
                      {showInvitePwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {invitePassword && (
                    <button
                      type="button"
                      aria-label="Copy password"
                      onClick={() => void copyInvitePassword()}
                      className="rounded-xl border border-[var(--border)] px-3 text-xs font-semibold hover:bg-[var(--surface-elevated)]"
                    >
                      {copiedPwd ? <Check className="h-4 w-4 text-emeraldBrand" /> : <Copy className="h-4 w-4" />}
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Teachers &amp; students can change their password anytime under Change Password.
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowInvite(false)}
                  className="rounded-full border border-[var(--border)] px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={inviting}
                  className="rounded-full bg-forest px-5 py-2 text-xs font-semibold text-ivory disabled:opacity-50"
                >
                  {inviting
                    ? invitePassword.trim()
                      ? "Creating Account…"
                      : "Sending Invite…"
                    : invitePassword.trim()
                      ? "Create Account"
                      : "Send Invite"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
