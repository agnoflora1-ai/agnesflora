import React from "react";
import { ProfileScreenView } from "@/components/ProfileScreenView";

export default function AdminProfileScreen() {
  return <ProfileScreenView changePasswordHref="/(admin)/change-password" />;
}
