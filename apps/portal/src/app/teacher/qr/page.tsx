"use client";

import React from "react";
import { PortalShell } from "@/components/PortalShell";
import { QRBulkConsole } from "@/components/QRBulkConsole";

export default function TeacherQRPage() {
  return (
    <PortalShell allowedRoles={["TEACHER", "SUPER_ADMIN"]}>
      <h1 className="mb-6 font-display text-4xl font-semibold">QR Labels &amp; Analytics</h1>
      <QRBulkConsole />
    </PortalShell>
  );
}
