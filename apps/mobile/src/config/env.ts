import Constants from "expo-constants";
import type { ReleaseChannel } from "@agnesflora/shared-types";

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;

const rawApi = process.env.EXPO_PUBLIC_API_BASE_URL || extra.apiBaseUrl || "";
const rawSupabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || extra.supabaseUrl || "";
const rawSupabaseAnon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || extra.supabaseAnonKey || "";
const rawChannel = (process.env.EXPO_PUBLIC_RELEASE_CHANNEL ||
  extra.releaseChannel ||
  "production") as ReleaseChannel;

export const ENV = {
  apiBaseUrl: rawApi.replace(/\/$/, ""),
  supabaseUrl: rawSupabaseUrl,
  supabaseAnonKey: rawSupabaseAnon,
  releaseChannel: rawChannel,
  androidVersionCode: Constants.expoConfig?.android?.versionCode ?? 1,
  versionName: Constants.expoConfig?.version ?? "0.1.0",
  isSupabaseConfigured:
    Boolean(rawSupabaseUrl) &&
    !rawSupabaseUrl.includes("YOUR_PROJECT_REF") &&
    Boolean(rawSupabaseAnon) &&
    !rawSupabaseAnon.includes("YOUR_SUPABASE_ANON_KEY"),
  isApiConfigured: Boolean(rawApi),
} as const;
