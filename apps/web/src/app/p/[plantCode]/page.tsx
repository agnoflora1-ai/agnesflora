import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Archive, ArrowLeft, QrCode, ShieldAlert } from "lucide-react";
import type { PublicPlantDetail } from "@agnesflora/shared-types";
import { APIRequestError, resolvePublicQRStatus, SITE_URL } from "@/lib/api";
import { PlantDetailView } from "@/components/PlantDetailView";
import { QRScanBeacon } from "@/components/QRScanBeacon";

export const dynamic = "force-dynamic";

function isFullPlantDetail(plant: unknown): plant is PublicPlantDetail {
  return Boolean(plant && typeof plant === "object" && "slug" in plant);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ plantCode: string }>;
}): Promise<Metadata> {
  const { plantCode } = await params;
  try {
    const { data } = await resolvePublicQRStatus(plantCode);
    if (data.status === "ACTIVE" && isFullPlantDetail(data.plant)) {
      return {
        title: `${data.plant.common_name} (${data.code})`,
        description:
          data.plant.summary ||
          `Verified campus botanical plaque for ${data.plant.common_name} at St. Agnes College.`,
        alternates: { canonical: `/p/${data.code}` },
        openGraph: {
          title: `${data.plant.common_name} — ${data.plant.scientific_name}`,
          url: `${SITE_URL}/p/${data.code}`,
          images: data.plant.primary_image_url ? [data.plant.primary_image_url] : undefined,
        },
      };
    }
    return {
      title: `Campus Plaque ${data.code}`,
      alternates: { canonical: `/p/${data.code}` },
    };
  } catch {
    return { title: `QR Plaque ${plantCode}` };
  }
}

export default async function PermanentQRPlantPage({
  params,
}: {
  params: Promise<{ plantCode: string }>;
}) {
  const { plantCode } = await params;

  try {
    const { data } = await resolvePublicQRStatus(plantCode);

    if (data.status === "ACTIVE" && isFullPlantDetail(data.plant)) {
      return (
        <div>
          <QRScanBeacon plantCode={data.code} />
          <div className="mx-auto mt-6 max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-emeraldBrand/30 bg-emeraldBrand/10 px-4 py-1.5 text-xs font-medium text-emeraldBrand dark:text-emeraldBrand-dark">
              <QrCode className="h-3.5 w-3.5" />
              Verified Campus QR Plaque · <span className="font-mono">{data.code}</span>
            </div>
          </div>
          <PlantDetailView plant={data.plant} qrBadgeCode={data.code} />
        </div>
      );
    }

    if (data.status === "ARCHIVED") {
      const archivedPlant = data.plant;
      return (
        <div className="mx-auto max-w-2xl px-4 py-20 text-center">
          <div className="glass-panel rounded-3xl p-10">
            <Archive className="mx-auto h-10 w-10 text-amber-600 dark:text-amber-400" />
            <h1 className="mt-4 font-display text-3xl font-semibold text-[var(--text-primary)]">
              Specimen Archived
            </h1>
            <p className="mt-2 font-mono text-xs text-[var(--text-muted)]">
              Permanent ID: {data.code}
            </p>
            {archivedPlant ? (
              <div className="mt-4">
                <p className="text-lg font-semibold text-[var(--text-primary)]">
                  {archivedPlant.common_name}
                </p>
                <p className="text-sm italic text-[var(--text-secondary)]">
                  {archivedPlant.scientific_name}
                </p>
              </div>
            ) : null}
            <p className="mt-4 text-sm leading-relaxed text-[var(--text-secondary)]">
              {data.message ||
                "This plant record has been archived. Its permanent identifier is preserved and never reassigned."}
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link
                href="/explore"
                className="inline-flex items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-sm font-medium text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
              >
                <ArrowLeft className="h-4 w-4" /> Explore Living Flora
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <div className="glass-panel rounded-3xl p-10">
          <ShieldAlert className="mx-auto h-10 w-10 text-amber-600 dark:text-amber-400" />
          <h1 className="mt-4 font-display text-3xl font-semibold text-[var(--text-primary)]">
            QR Plaque Temporarily Disabled
          </h1>
          <p className="mt-2 font-mono text-xs text-[var(--text-muted)]">Code: {data.code}</p>
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
            {data.message ||
              "Administrators have temporarily disabled this QR plaque mapping while records are verified."}
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link
              href="/explore"
              className="inline-flex items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-sm font-medium text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
            >
              <ArrowLeft className="h-4 w-4" /> Explore All Plants
            </Link>
          </div>
        </div>
      </div>
    );
  } catch (err) {
    const code = err instanceof APIRequestError ? err.code : "QR_UNAVAILABLE";
    const message =
      err instanceof APIRequestError
        ? err.message
        : "This campus plaque code could not be resolved right now.";

    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <div className="glass-panel rounded-3xl p-10">
          <QrCode className="mx-auto h-10 w-10 text-emeraldBrand dark:text-emeraldBrand-dark" />
          <h1 className="mt-4 font-display text-3xl font-semibold text-[var(--text-primary)]">
            Plaque Record Unavailable
          </h1>
          <p className="mt-2 font-mono text-xs text-[var(--text-muted)]">Code: {plantCode}</p>
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
            {message} Only approved and published plants are accessible through public QR links.
          </p>
          <p className="mt-2 font-mono text-[11px] text-[var(--text-muted)]">{code}</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link
              href="/explore"
              className="inline-flex items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-sm font-medium text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
            >
              <ArrowLeft className="h-4 w-4" /> Explore All Plants
            </Link>
            <Link
              href="/search"
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] px-5 py-2.5 text-sm font-medium text-[var(--text-primary)]"
            >
              Search Flora
            </Link>
          </div>
        </div>
      </div>
    );
  }
}
