import React, { useEffect } from "react";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ThemeProvider, useAppTheme } from "@/theme/ThemeContext";
import { AuthProvider } from "@/auth/AuthContext";
import { MaintenanceBanner } from "@/components/MaintenanceBanner";
import { initializeOfflineDatabase } from "@/lib/sqlite";

SplashScreen.preventAutoHideAsync().catch(() => undefined);

function RootNavigator() {
  const { scheme, colors } = useAppTheme();

  useEffect(() => {
    initializeOfflineDatabase()
      .catch(() => undefined)
      .finally(() => {
        SplashScreen.hideAsync().catch(() => undefined);
      });
  }, []);

  return (
    <>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <MaintenanceBanner />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(student)" />
        <Stack.Screen name="(teacher)" />
        <Stack.Screen name="(admin)" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <AuthProvider>
          <RootNavigator />
        </AuthProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
