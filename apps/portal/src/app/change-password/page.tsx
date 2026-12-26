"use client";

import React, { useState } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { changePasswordSchema } from "@agnesflora/validation";
import { PortalShell } from "@/components/PortalShell";
import { getSupabaseBrowserClient } from "@/lib/supabase";

export default function ChangePasswordPage() {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const parsed = changePasswordSchema.safeParse({
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please enter a valid password.");
      return;
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Authentication service is not configured.");
      return;
    }

    setBusy(true);
    try {
      const { error: updateErr } = await supabase.auth.updateUser({
        password: parsed.data.new_password,
      });
      if (updateErr) {
        setError(updateErr.message || "Could not update password.");
        return;
      }
      setNewPassword("");
      setConfirmPassword("");
      setSuccess("Your password has been updated securely.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PortalShell allowedRoles={["STUDENT", "TEACHER", "SUPER_ADMIN"]}>
      <div className="mx-auto max-w-lg">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-forest text-ivory">
            <KeyRound className="h-5 w-5" />
          </span>
          <div>
            <h1 className="font-display text-3xl font-semibold">Change Password</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Update your account password anytime. Passwords are hashed directly by Supabase Auth.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="portal-card mt-6 space-y-4 p-6">
          {error && (
            <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
          {success && (
            <p className="rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs text-emeraldBrand dark:text-emeraldBrand-dark">
              {success}
            </p>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold">New Password</label>
            <div className="relative">
              <input
                type={showNew ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2.5 pl-3.5 pr-10 text-sm"
              />
              <button
                type="button"
                aria-label={showNew ? "Hide password" : "Show password"}
                onClick={() => setShowNew((v) => !v)}
                className="absolute right-3 top-2.5 text-[var(--text-muted)]"
              >
                {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Confirm New Password</label>
            <div className="relative">
              <input
                type={showConfirm ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2.5 pl-3.5 pr-10 text-sm"
              />
              <button
                type="button"
                aria-label={showConfirm ? "Hide password" : "Show password"}
                onClick={() => setShowConfirm((v) => !v)}
                className="absolute right-3 top-2.5 text-[var(--text-muted)]"
              >
                {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-full bg-forest py-2.5 text-sm font-semibold text-ivory hover:bg-emeraldBrand disabled:opacity-50"
          >
            {busy ? "Updating…" : "Update Password"}
          </button>
        </form>
      </div>
    </PortalShell>
  );
}
