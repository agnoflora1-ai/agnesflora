import React from "react";
import { ProfileScreenView } from "@/components/ProfileScreenView";

export default function TeacherProfileScreen() {
  return <ProfileScreenView changePasswordHref="/(teacher)/change-password" />;
}
