import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import type {
  AppUpdateCheckResponse,
  NotificationPreferences,
  ThemePreference,
  UserProfile,
} from "@agnesflora/shared-types";
import { ENV } from "@/config/env";
import {
  checkForApkUpdate,
  fetchVerifiedProfile,
  MobileAPIError,
  updateMyProfile,
} from "@/lib/api";
import { getSupabaseClient } from "@/lib/supabase";

export type AuthStatus =
  | "INITIALIZING"
  | "UNAUTHENTICATED"
  | "AUTHENTICATED"
  | "SUSPENDED"
  | "ERROR";

interface AuthContextValue {
  status: AuthStatus;
  loading: boolean;
  session: Session | null;
  profile: UserProfile | null;
  authError: string | null;
  updateInfo: AppUpdateCheckResponse | null;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  requestPasswordReset: (email: string) => Promise<{ ok: boolean; error?: string }>;
  changePassword: (newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  saveProfilePreferences: (updates: {
    full_name?: string;
    phone?: string;
    academic_year?: string;
    theme_preference?: ThemePreference;
    notification_preferences?: NotificationPreferences;
  }) => Promise<{ ok: boolean; error?: string }>;
  checkForUpdates: () => Promise<AppUpdateCheckResponse | null>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  status: "INITIALIZING",
  loading: true,
  session: null,
  profile: null,
  authError: null,
  updateInfo: null,
  isConfigured: ENV.isSupabaseConfigured,
  signIn: async () => ({ ok: false, error: "Auth not initialized" }),
  requestPasswordReset: async () => ({ ok: false, error: "Auth not initialized" }),
  changePassword: async () => ({ ok: false, error: "Auth not initialized" }),
  saveProfilePreferences: async () => ({ ok: false, error: "Auth not initialized" }),
  checkForUpdates: async () => null,
  signOut: async () => undefined,
  refreshProfile: async () => undefined,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("INITIALIZING");
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateCheckResponse | null>(null);

  const checkUpdatesWithToken = useCallback(async (accessToken: string) => {
    try {
      const res = await checkForApkUpdate(accessToken);
      setUpdateInfo(res.data);
      return res.data;
    } catch {
      return null;
    }
  }, []);

  const verifySessionWithBackend = useCallback(
    async (activeSession: Session | null) => {
      if (!activeSession?.access_token) {
        setProfile(null);
        setAuthError(null);
        setUpdateInfo(null);
        setStatus("UNAUTHENTICATED");
        return;
      }

      try {
        const res = await fetchVerifiedProfile(activeSession.access_token);
        setProfile(res.data);
        setAuthError(null);
        setStatus("AUTHENTICATED");
        // Non-blocking version check on startup / session restore.
        void checkUpdatesWithToken(activeSession.access_token);
      } catch (err) {
        if (err instanceof MobileAPIError) {
          if (err.code === "ACCOUNT_DEACTIVATED") {
            setProfile(null);
            setAuthError(err.message);
            setStatus("SUSPENDED");
            return;
          }
          if (err.status === 401 && err.code === "TOKEN_EXPIRED") {
            // Attempt one silent Supabase refresh before clearing session.
            const supabase = getSupabaseClient();
            if (supabase) {
              const refreshed = await supabase.auth.refreshSession();
              if (refreshed.data.session?.access_token) {
                setSession(refreshed.data.session);
                const retry = await fetchVerifiedProfile(refreshed.data.session.access_token);
                setProfile(retry.data);
                setAuthError(null);
                setStatus("AUTHENTICATED");
                void checkUpdatesWithToken(refreshed.data.session.access_token);
                return;
              }
              await supabase.auth.signOut().catch(() => undefined);
            }
            setSession(null);
            setProfile(null);
            setAuthError("Your session expired. Please sign in again.");
            setStatus("UNAUTHENTICATED");
            return;
          }
          if (err.status === 401) {
            setProfile(null);
            setAuthError(err.message);
            setStatus("UNAUTHENTICATED");
            return;
          }
        }
        // Never fabricate a role on network or backend failure.
        setProfile(null);
        setAuthError(
          err instanceof Error
            ? err.message
            : "Unable to verify account role with the AgnesFlora backend."
        );
        setStatus("ERROR");
      }
    },
    [checkUpdatesWithToken]
  );

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setStatus("UNAUTHENTICATED");
      return;
    }

    let mounted = true;
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!mounted) return;
        setSession(data.session);
        await verifySessionWithBackend(data.session);
      })
      .catch(() => {
        if (mounted) setStatus("UNAUTHENTICATED");
      });

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      await verifySessionWithBackend(nextSession);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [verifySessionWithBackend]);

  const signIn = async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return {
        ok: false,
        error:
          "Supabase credentials are not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in apps/mobile/.env.",
      };
    }
    setAuthError(null);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      return { ok: false, error: error.message };
    }
    setSession(data.session);
    await verifySessionWithBackend(data.session);
    return { ok: true };
  };

  const requestPasswordReset = async (email: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return { ok: false, error: "Supabase Auth is not configured in this environment." };
    }
    const portalUrl = (process.env.EXPO_PUBLIC_PORTAL_URL ?? "").replace(/\/$/, "");
    const { error } = await supabase.auth.resetPasswordForEmail(
      email,
      portalUrl ? { redirectTo: `${portalUrl}/reset-password` } : undefined
    );
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  };

  const changePassword = async (newPassword: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return { ok: false, error: "Supabase Auth is not configured in this environment." };
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  };

  const saveProfilePreferences = async (updates: {
    full_name?: string;
    phone?: string;
    academic_year?: string;
    theme_preference?: ThemePreference;
    notification_preferences?: NotificationPreferences;
  }) => {
    if (!session?.access_token) {
      return { ok: false, error: "Not authenticated." };
    }
    try {
      const res = await updateMyProfile(session.access_token, updates);
      setProfile(res.data);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to save profile preferences.",
      };
    }
  };

  const checkForUpdates = async () => {
    if (!session?.access_token) return null;
    return checkUpdatesWithToken(session.access_token);
  };

  const signOut = async () => {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut().catch(() => undefined);
    }
    setSession(null);
    setProfile(null);
    setAuthError(null);
    setUpdateInfo(null);
    setStatus("UNAUTHENTICATED");
  };

  const refreshProfile = async () => {
    await verifySessionWithBackend(session);
  };

  return (
    <AuthContext.Provider
      value={{
        status,
        loading: status === "INITIALIZING",
        session,
        profile,
        authError,
        updateInfo,
        isConfigured: ENV.isSupabaseConfigured,
        signIn,
        requestPasswordReset,
        changePassword,
        saveProfilePreferences,
        checkForUpdates,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
