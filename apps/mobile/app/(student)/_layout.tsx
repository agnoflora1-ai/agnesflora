import React from "react";
import { Redirect, Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/auth/AuthContext";
import { useAppTheme } from "@/theme/ThemeContext";

export default function StudentTabsLayout() {
  const { status, profile } = useAuth();
  const { colors } = useAppTheme();

  if (status === "SUSPENDED") return <Redirect href="/(auth)/account-suspended" />;
  if (status !== "AUTHENTICATED" || !profile) return <Redirect href="/(auth)/sign-in" />;
  if (profile.role !== "STUDENT") return <Redirect href="/" />;

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.textPrimary,
        headerShadowVisible: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 64,
          paddingBottom: 8,
          paddingTop: 6,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: ({ color, size }) => <Ionicons name="home-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="my-plants"
        options={{
          title: "My Plants",
          tabBarIcon: ({ color, size }) => <Ionicons name="leaf-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="add-plant"
        options={{
          title: "Add Plant",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="add-circle-outline" size={size + 2} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Alerts",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="notifications-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, size }) => <Ionicons name="person-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen name="change-password" options={{ href: null, title: "Change Password" }} />
      <Tabs.Screen name="plants/[id]" options={{ href: null, title: "Plant Details" }} />
      <Tabs.Screen name="qr/[plantId]" options={{ href: null, title: "QR Code & Label" }} />
      <Tabs.Screen name="identify" options={{ href: null, title: "Identify Plant" }} />
    </Tabs>
  );
}
