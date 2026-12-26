"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Leaf } from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { MaintenanceBanner } from "@/components/MaintenanceBanner";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase";

export default function LoginPage() {
  const { signIn, status, error: authError } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await signIn(email.trim(), password);
      router.replace("/");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (!email.trim()) {
      setErr("Enter your institutional email first.");
      return;
    }
    setErr(null);
    setMsg(null);
    try {
      const redirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/reset-password` : undefined;
      const { error } = await getSupabaseBrowserClient().auth.resetPasswordForEmail(
        email.trim(),
        redirectTo ? { redirectTo } : undefined
      );
      if (error) throw error;
      setMsg("Password reset instructions sent if the account exists.");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not send reset email.");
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
              Private Web Portal
            </p>
          </div>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-[var(--text-secondary)]">
          For authorized <strong>Students</strong>, <strong>Teachers</strong>, and{" "}
          <strong>Super Administrators</strong> of St. Agnes College (Autonomous), Mangaluru.
          Public registration is disabled.
        </p>

        {!isSupabaseConfigured && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            Supabase env vars are not set. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.
          </div>
        )}

        {(err || (status === "SUSPENDED" && authError)) && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
            {err || authError}
          </div>
        )}
        {msg && (
          <div className="mt-4 rounded-xl border border-emeraldBrand/30 bg-emeraldBrand/10 p-3 text-xs text-emeraldBrand">
            {msg}
          </div>
        )}

        <form onSubmit={(e) => void handleLogin(e)} className="mt-5 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Institutional Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@stagnescollege.edu.in"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emeraldBrand"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emeraldBrand"
            />
          </div>
          <button
            type="submit"
            disabled={busy || !isSupabaseConfigured}
            className="w-full rounded-full bg-forest py-3 text-sm font-semibold text-ivory disabled:opacity-50"
          >
            {busy ? "Signing In…" : "Sign In"}
          </button>
        </form>

        <button
          type="button"
          onClick={() => void handleReset()}
          className="mt-4 w-full text-center text-xs font-medium text-emeraldBrand hover:underline"
        >
          Forgot Password?
        </button>
      </div>
      </div>
    </div>
  );
}
