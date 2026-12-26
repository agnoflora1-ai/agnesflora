"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { useAuth } from "@/components/AuthContext";
import { PortalShell } from "@/components/PortalShell";
import { createAdminGlossary, deleteAdminGlossary, fetchAdminGlossary } from "@/lib/api";

interface GlossaryEntry {
  id: string;
  term: string;
  category: string;
  definition: string;
}

export default function AdminGlossaryPage() {
  const { accessToken } = useAuth();
  const [entries, setEntries] = useState<GlossaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("Morphology");
  const [definition, setDefinition] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminGlossary(accessToken);
      setEntries(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load glossary.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSaving(true);
    setError(null);
    try {
      await createAdminGlossary(accessToken, {
        term: term.trim(),
        category: category.trim() || "General",
        definition: definition.trim(),
      });
      setTerm("");
      setDefinition("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add glossary entry.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (entry: GlossaryEntry) => {
    if (!accessToken) return;
    if (!window.confirm(`Delete glossary term "${entry.term}"?`)) return;
    setError(null);
    try {
      await deleteAdminGlossary(accessToken, entry.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete entry.");
    }
  };

  return (
    <PortalShell allowedRoles={["SUPER_ADMIN"]}>
      <h1 className="font-display text-4xl font-semibold">Botanical Glossary</h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Manage educational definitions displayed on the public website glossary and grounded
        botanical assistant.
      </p>

      {error && (
        <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <form onSubmit={(e) => void handleCreate(e)} className="portal-card mt-6 space-y-3 p-6">
        <h2 className="font-display text-2xl font-semibold">Add Glossary Term</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            required
            minLength={2}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Term (e.g. Inflorescence)"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          />
          <input
            required
            minLength={2}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Category (e.g. Morphology)"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          />
        </div>
        <textarea
          required
          minLength={10}
          rows={3}
          value={definition}
          onChange={(e) => setDefinition(e.target.value)}
          placeholder="Beginner-friendly botanical definition (min 10 characters)..."
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={saving}
          className="rounded-full bg-forest px-5 py-2 text-xs font-semibold text-ivory disabled:opacity-50"
        >
          {saving ? "Adding…" : "Add Term"}
        </button>
      </form>

      <div className="mt-6 space-y-3">
        {loading ? (
          <p className="text-sm text-[var(--text-muted)]">Loading glossary…</p>
        ) : entries.length === 0 ? (
          <div className="portal-card p-8 text-center text-sm text-[var(--text-muted)]">
            No glossary entries yet.
          </div>
        ) : (
          entries.map((entry) => (
            <div
              key={entry.id}
              className="portal-card flex items-start justify-between gap-4 p-5"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold">{entry.term}</h3>
                  <span className="rounded-full border border-[var(--border)] px-2.5 py-0.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    {entry.category}
                  </span>
                </div>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">{entry.definition}</p>
              </div>
              <button
                type="button"
                aria-label={`Delete ${entry.term}`}
                onClick={() => void handleDelete(entry)}
                className="shrink-0 rounded-lg border border-red-500/30 p-2 text-red-700 hover:bg-red-500/10 dark:text-red-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </PortalShell>
  );
}
