import React from "react";
import { ProfileScreenView } from "@/components/ProfileScreenView";

export default function StudentProfileScreen() {
  return <ProfileScreenView changePasswordHref="/(student)/change-password" />;
}
