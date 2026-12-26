import React from "react";
import { Stack } from "expo-router";
import { useAppTheme } from "@/theme/ThemeContext";

export default function AdminManagementStackLayout() {
  const { colors } = useAppTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.textPrimary,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: "Management" }} />
      <Stack.Screen name="locations" options={{ title: "Garden Zones & GPS" }} />
      <Stack.Screen name="maintenance" options={{ title: "Maintenance & Backups" }} />
      <Stack.Screen name="[module]" options={{ title: "Module Foundation" }} />
    </Stack>
  );
}
