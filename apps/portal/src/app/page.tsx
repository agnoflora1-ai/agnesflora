"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthContext";

export default function PortalHomeRedirect() {
  const { status, profile } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "LOADING") return;
    if (status !== "AUTHENTICATED" || !profile) {
      router.replace("/login");
      return;
    }
    if (profile.role === "SUPER_ADMIN") router.replace("/admin");
    else if (profile.role === "TEACHER") router.replace("/teacher");
    else router.replace("/student");
  }, [profile, router, status]);

  return (
    <div className="flex min-h-screen items-center justify-center">
      <p className="text-sm text-[var(--text-muted)]">Loading AgnesFlora Portal…</p>
    </div>
  );
}
