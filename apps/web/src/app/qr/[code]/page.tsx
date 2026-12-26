import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function LegacyQRRedirect({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  redirect(`/p/${encodeURIComponent(code)}`);
}
