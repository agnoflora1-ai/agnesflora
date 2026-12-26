import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BookOpen } from "lucide-react";
import { fetchPublicGlossaryTerm } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ term: string }>;
}): Promise<Metadata> {
  const { term } = await params;
  const entry = await fetchPublicGlossaryTerm(term);
  if (!entry) return { title: "Glossary Term Not Found" };
  return {
    title: `${entry.term} — Botanical Glossary`,
    description: entry.definition,
    alternates: { canonical: `/glossary/${entry.slug}` },
  };
}

export default async function GlossaryTermPage({
  params,
}: {
  params: Promise<{ term: string }>;
}) {
  const { term } = await params;
  const entry = await fetchPublicGlossaryTerm(term);
  if (!entry) notFound();

  return (
    <article className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
      <Link
        href="/glossary"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-emeraldBrand hover:underline dark:text-emeraldBrand-dark"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Glossary
      </Link>

      <div className="glass-panel mt-6 rounded-[28px] p-8 sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full bg-emeraldBrand/10 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-emeraldBrand dark:text-emeraldBrand-dark">
          <BookOpen className="h-3.5 w-3.5" /> {entry.category}
        </div>
        <h1 className="mt-4 font-display text-4xl font-semibold text-[var(--text-primary)] sm:text-5xl">
          {entry.term}
        </h1>
        <p className="mt-5 text-base leading-relaxed text-[var(--text-secondary)]">
          {entry.definition}
        </p>

        {entry.related_terms && entry.related_terms.length > 0 && (
          <div className="mt-8 border-t border-[var(--border)] pt-6">
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Related Terminology
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {entry.related_terms.map((rel) => (
                <Link
                  key={rel}
                  href={`/glossary/${encodeURIComponent(rel.toLowerCase())}`}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-semibold capitalize text-[var(--text-primary)] hover:border-emeraldBrand/40"
                >
                  {rel}
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
