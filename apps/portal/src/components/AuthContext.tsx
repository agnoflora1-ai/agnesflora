"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { UserProfile } from "@agnesflora/shared-types";
import { fetchMe, PortalAPIError } from "@/lib/api";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase";

type AuthStatus = "LOADING" | "UNAUTHENTICATED" | "AUTHENTICATED" | "SUSPENDED";

interface AuthContextValue {
  status: AuthStatus;
  profile: UserProfile | null;
  accessToken: string | null;
  error: string | null;
  isRecoveryFlow: boolean;
  clearRecoveryFlow: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("LOADING");
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRecoveryFlow, setIsRecoveryFlow] = useState(false);

  const clearRecoveryFlow = useCallback(() => setIsRecoveryFlow(false), []);

  const verifyWithBackend = useCallback(async (token: string) => {
    try {
      const res = await fetchMe(token);
      setProfile(res.data);
      setAccessToken(token);
      setStatus("AUTHENTICATED");
      setError(null);
    } catch (err) {
      if (err instanceof PortalAPIError && err.code === "ACCOUNT_DEACTIVATED") {
        setProfile(null);
        setAccessToken(null);
        setStatus("SUSPENDED");
        setError("Your account has been suspended or deactivated by administrators.");
        return;
      }
      setProfile(null);
      setAccessToken(null);
      setStatus("UNAUTHENTICATED");
      setError(err instanceof Error ? err.message : "Session verification failed.");
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setStatus("UNAUTHENTICATED");
      return;
    }
    const sb = getSupabaseBrowserClient();
    void sb.auth.getSession().then(({ data }) => {
      const tok = data.session?.access_token;
      if (tok) {
        void verifyWithBackend(tok);
      } else {
        setStatus("UNAUTHENTICATED");
      }
    });

    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        setIsRecoveryFlow(true);
      }
      if (session?.access_token) {
        void verifyWithBackend(session.access_token);
      } else {
        setProfile(null);
        setAccessToken(null);
        setStatus("UNAUTHENTICATED");
      }
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [verifyWithBackend]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      setError(null);
      const sb = getSupabaseBrowserClient();
      const { data, error: authErr } = await sb.auth.signInWithPassword({ email, password });
      if (authErr || !data.session?.access_token) {
        throw new Error(authErr?.message ?? "Invalid email or password.");
      }
      await verifyWithBackend(data.session.access_token);
    },
    [verifyWithBackend]
  );

  const signOut = useCallback(async () => {
    if (isSupabaseConfigured) {
      await getSupabaseBrowserClient().auth.signOut();
    }
    setProfile(null);
    setAccessToken(null);
    setStatus("UNAUTHENTICATED");
    setError(null);
    setIsRecoveryFlow(false);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (accessToken) await verifyWithBackend(accessToken);
  }, [accessToken, verifyWithBackend]);

  return (
    <AuthContext.Provider
      value={{
        status,
        profile,
        accessToken,
        error,
        isRecoveryFlow,
        clearRecoveryFlow,
        signIn,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
