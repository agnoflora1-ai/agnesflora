import React from "react";
import { Redirect, Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/auth/AuthContext";
import { useAppTheme } from "@/theme/ThemeContext";

export default function TeacherTabsLayout() {
  const { status, profile } = useAuth();
  const { colors } = useAppTheme();

  if (status === "SUSPENDED") return <Redirect href="/(auth)/account-suspended" />;
  if (status !== "AUTHENTICATED" || !profile) return <Redirect href="/(auth)/sign-in" />;
  if (profile.role !== "TEACHER" && profile.role !== "SUPER_ADMIN") return <Redirect href="/" />;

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
          title: "Dashboard",
          tabBarIcon: ({ color, size }) => <Ionicons name="grid-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="submissions"
        options={{
          title: "Submissions",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="checkmark-done-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="all-plants"
        options={{
          title: "Collection",
          tabBarIcon: ({ color, size }) => <Ionicons name="leaf-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="students"
        options={{
          title: "Students",
          tabBarIcon: ({ color, size }) => <Ionicons name="people-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, size }) => <Ionicons name="person-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen name="notifications" options={{ href: null, title: "Notifications" }} />
      <Tabs.Screen name="change-password" options={{ href: null, title: "Change Password" }} />
      <Tabs.Screen name="review/[id]" options={{ href: null, title: "Review Submission" }} />
      <Tabs.Screen name="qr/[plantId]" options={{ href: null, title: "QR Code & Label" }} />
      <Tabs.Screen name="qr-analytics" options={{ href: null, title: "QR Analytics & Bulk" }} />
    </Tabs>
  );
}
