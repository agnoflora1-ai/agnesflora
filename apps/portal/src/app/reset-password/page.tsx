"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Eye, EyeOff, KeyRound, Leaf, Loader2, ShieldAlert } from "lucide-react";
import { changePasswordSchema } from "@agnesflora/validation";
import { useAuth } from "@/components/AuthContext";
import { MaintenanceBanner } from "@/components/MaintenanceBanner";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase";

type GateState = "VERIFYING" | "AUTHORIZED" | "DENIED" | "DONE";

export default function ResetPasswordPage() {
  const { isRecoveryFlow, clearRecoveryFlow } = useAuth();
  const [gate, setGate] = useState<GateState>("VERIFYING");
  const [denyReason, setDenyReason] = useState<string>(
    "This page can only be opened through a valid, unexpired password reset link sent to your email by Supabase."
  );

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const verifiedRef = useRef(false);
  const recoveryEventRef = useRef(false);

  useEffect(() => {
    if (isRecoveryFlow) {
      recoveryEventRef.current = true;
    }
  }, [isRecoveryFlow]);

  // Capture initial recovery parameters before history cleanup or Supabase URL processing
  useEffect(() => {
    if (verifiedRef.current) return;
    if (!isSupabaseConfigured) {
      setDenyReason("Authentication service is not configured.");
      setGate("DENIED");
      return;
    }

    const searchParams = new URLSearchParams(window.location.search);
    const hashRaw = window.location.hash.startsWith("#")
      ? window.location.hash.slice(1)
      : window.location.hash;
    const hashParams = new URLSearchParams(hashRaw);

    const errDesc =
      searchParams.get("error_description") || hashParams.get("error_description");
    const errCode = searchParams.get("error") || hashParams.get("error");
    if (errCode || errDesc) {
      window.history.replaceState(null, "", "/reset-password");
      setDenyReason(
        errDesc?.replace(/\+/g, " ") ||
          "This password reset link is invalid, expired, or has already been used."
      );
      setGate("DENIED");
      return;
    }

    const tokenHash = searchParams.get("token_hash");
    const queryType = searchParams.get("type");
    const pkceCode = searchParams.get("code");
    const hashType = hashParams.get("type");
    const hashAccessToken = hashParams.get("access_token");
    const hashRefreshToken = hashParams.get("refresh_token");

    const hasUrlRecoveryPayload = Boolean(
      (tokenHash && queryType === "recovery") ||
        (hashAccessToken && hashRefreshToken && hashType === "recovery") ||
        pkceCode
    );

    // Immediately strip sensitive tokens/codes from the browser URL bar
    if (window.location.search || window.location.hash) {
      window.history.replaceState(null, "", "/reset-password");
    }

    // If AuthProvider already captured a real PASSWORD_RECOVERY event, authorize
    if (isRecoveryFlow) {
      verifiedRef.current = true;
      setGate("AUTHORIZED");
      return;
    }

    // No recovery payload in URL AND no PASSWORD_RECOVERY event -> strictly block!
    if (!hasUrlRecoveryPayload) {
      // Wait briefly in case AuthProvider's onAuthStateChange fires asynchronously
      const timer = window.setTimeout(() => {
        if (!verifiedRef.current) {
          setGate("DENIED");
        }
      }, 600);
      return () => window.clearTimeout(timer);
    }

    let cancelled = false;
    const sb = getSupabaseBrowserClient();

    (async () => {
      try {
        if (tokenHash && queryType === "recovery") {
          const { data, error: otpErr } = await sb.auth.verifyOtp({
            token_hash: tokenHash,
            type: "recovery",
          });
          if (otpErr || !data.session) {
            throw new Error(otpErr?.message || "Invalid or expired recovery link.");
          }
        } else if (hashAccessToken && hashRefreshToken && hashType === "recovery") {
          const { data, error: sessErr } = await sb.auth.setSession({
            access_token: hashAccessToken,
            refresh_token: hashRefreshToken,
          });
          if (sessErr || !data.session) {
            throw new Error(sessErr?.message || "Invalid or expired recovery session.");
          }
        } else if (pkceCode) {
          const { data, error: exErr } = await sb.auth.exchangeCodeForSession(pkceCode);
          if (exErr || !data.session) {
            // Only accept an already-exchanged session if Supabase explicitly fired PASSWORD_RECOVERY
            await new Promise((resolve) => window.setTimeout(resolve, 150));
            if (!recoveryEventRef.current) {
              throw new Error(exErr?.message || "Invalid or expired recovery link.");
            }
          }
        }

        if (!cancelled) {
          verifiedRef.current = true;
          setGate("AUTHORIZED");
        }
      } catch (err) {
        if (!cancelled) {
          setDenyReason(
            err instanceof Error
              ? err.message
              : "This password reset link is invalid, expired, or has already been used."
          );
          setGate("DENIED");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isRecoveryFlow]);

  // If Supabase fires PASSWORD_RECOVERY slightly after mount, unlock immediately
  useEffect(() => {
    if (isRecoveryFlow && gate === "VERIFYING") {
      verifiedRef.current = true;
      setGate("AUTHORIZED");
    }
  }, [isRecoveryFlow, gate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = changePasswordSchema.safeParse({
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please enter a valid password.");
      return;
    }

    setBusy(true);
    try {
      const sb = getSupabaseBrowserClient();
      // Double-check we still hold a live verified recovery session
      const { data: sessData } = await sb.auth.getSession();
      if (!sessData.session) {
        setDenyReason("Your password reset session has expired. Please request a new email link.");
        clearRecoveryFlow();
        setGate("DENIED");
        return;
      }

      const { error: updateErr } = await sb.auth.updateUser({
        password: parsed.data.new_password,
      });
      if (updateErr) {
        setError(updateErr.message || "Could not update password.");
        return;
      }

      // Invalidate the temporary recovery session immediately so link/page cannot be reused
      setNewPassword("");
      setConfirmPassword("");
      clearRecoveryFlow();
      await sb.auth.signOut();
      setGate("DONE");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <MaintenanceBanner />
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="portal-card w-full max-w-md p-8 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-forest text-ivory">
              <Leaf className="h-5 w-5" />
            </span>
            <div>
              <h1 className="font-display text-3xl font-semibold leading-none">AgnesFlora</h1>
              <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Password Recovery
              </p>
            </div>
          </div>

          {gate === "VERIFYING" && (
            <div className="mt-8 flex flex-col items-center py-6 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-emeraldBrand" />
              <p className="mt-3 text-sm font-medium">Verifying recovery link…</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Checking your secure Supabase email token.
              </p>
            </div>
          )}

          {gate === "DENIED" && (
            <div className="mt-6 space-y-4">
              <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-center">
                <ShieldAlert className="mx-auto h-9 w-9 text-red-600 dark:text-red-400" />
                <h2 className="mt-2 font-display text-2xl font-semibold text-red-800 dark:text-red-200">
                  Access Restricted
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-red-700 dark:text-red-300">
                  {denyReason}
                </p>
              </div>
              <Link
                href="/login"
                className="block w-full rounded-full bg-forest py-3 text-center text-sm font-semibold text-ivory hover:bg-emeraldBrand"
              >
                Back to Sign In
              </Link>
              <p className="text-center text-[11px] text-[var(--text-muted)]">
                Need a fresh link? Enter your email on Sign In and tap{" "}
                <strong>Forgot Password?</strong>
              </p>
            </div>
          )}

          {gate === "AUTHORIZED" && (
            <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
              <div className="flex items-center gap-2 rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs text-emeraldBrand dark:text-emeraldBrand-dark">
                <KeyRound className="h-4 w-4 shrink-0" />
                <span>Recovery link verified. Set your new password below.</span>
              </div>

              {error && (
                <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
                  {error}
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
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2.5 pl-3.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-emeraldBrand"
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
                    className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2.5 pl-3.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-emeraldBrand"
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
                className="w-full rounded-full bg-forest py-3 text-sm font-semibold text-ivory hover:bg-emeraldBrand disabled:opacity-50"
              >
                {busy ? "Saving New Password…" : "Reset Password"}
              </button>
            </form>
          )}

          {gate === "DONE" && (
            <div className="mt-6 space-y-4 text-center">
              <div className="rounded-2xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-5">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emeraldBrand dark:text-emeraldBrand-dark" />
                <h2 className="mt-2 font-display text-2xl font-semibold">Password Updated</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Your password has been reset securely and this recovery link can no longer be
                  used. Please sign in with your new password.
                </p>
              </div>
              <Link
                href="/login"
                className="block w-full rounded-full bg-forest py-3 text-center text-sm font-semibold text-ivory hover:bg-emeraldBrand"
              >
                Go to Sign In
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
