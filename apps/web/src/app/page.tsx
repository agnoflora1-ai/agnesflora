import React from "react";
import { fetchHomepageData, getBackendReadiness } from "@/lib/api";
import { HomeExperience } from "@/components/HomeExperience";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [homepageRes, readiness] = await Promise.all([
    fetchHomepageData(),
    getBackendReadiness(),
  ]);

  return (
    <HomeExperience
      homepage={homepageRes.data}
      backendStatus={{
        reachable: readiness.reachable,
        overall: readiness.data?.status ?? "unreachable",
        supabase: readiness.data?.dependencies.supabase_postgresql.status ?? "unreachable",
        redis: readiness.data?.dependencies.upstash_redis.status ?? "unreachable",
      }}
    />
  );
}
