import type { ExpoConfig, ConfigContext } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "AgnesFlora",
  slug: "agnesflora",
  version: "1.2.0",
  scheme: "agnesflora",
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  newArchEnabled: true,
  splash: {
    image: "./assets/splash-icon.png",
    resizeMode: "contain",
    backgroundColor: "#0D3B2E",
  },
  android: {
    // PERMANENT Android application ID - NEVER change between releases.
    package: "in.edu.stagnes.agnesflora",
    versionCode: 10,
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#0D3B2E",
    },
    permissions: ["INTERNET", "ACCESS_NETWORK_STATE", "CAMERA", "READ_MEDIA_IMAGES"],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-sqlite",
    [
      "expo-image-picker",
      {
        cameraPermission: "AgnesFlora needs camera access to photograph campus plants.",
        photosPermission: "AgnesFlora needs photo library access to attach plant photographs.",
      },
    ],
    [
      "expo-splash-screen",
      {
        backgroundColor: "#0D3B2E",
        image: "./assets/splash-icon.png",
        imageWidth: 180,
      },
    ],
  ],
  experiments: {
    typedRoutes: false,
  },
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "",
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? "",
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "",
    releaseChannel: process.env.EXPO_PUBLIC_RELEASE_CHANNEL ?? "production",
    eas: {
      // Populate once linked via `eas init`
      projectId: process.env.EAS_PROJECT_ID ?? "",
    },
  },
});
