import React from "react";
import { useLocalSearchParams } from "expo-router";
import { QRManagementView } from "@/components/QRManagementView";

export default function AdminPlantQRScreen() {
  const { plantId } = useLocalSearchParams<{ plantId: string }>();
  return <QRManagementView plantId={String(plantId ?? "")} />;
}
