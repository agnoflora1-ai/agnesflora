"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bookmark,
  ChevronDown,
  ExternalLink,
  Leaf,
  Menu,
  Moon,
  Scale,
  Search,
  Sun,
  X,
} from "lucide-react";
import { useTheme } from "./Providers";
import { getCompareList, getFavorites, getVisited, subscribeNotebook } from "@/lib/notebook";

const NAV_LINKS = [
  { href: "/", label: "Garden" },
  { href: "/explore", label: "Explore" },
  { href: "/families", label: "Families" },
  { href: "/collections", label: "Collections" },
  { href: "/glossary", label: "Glossary" },
  { href: "/quiz", label: "Quiz" },
  { href: "/campus-map", label: "Map" },
] as const;

export function Navbar() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [compareCount, setCompareCount] = useState(0);
  const [notebookCount, setNotebookCount] = useState(0);

  useEffect(() => {
    const sync = () => {
      setCompareCount(getCompareList().length);
      const ids = new Set([
        ...getFavorites().map((p) => p.id),
        ...getVisited().map((p) => p.id),
      ]);
      setNotebookCount(ids.size);
    };
    sync();
    return subscribeNotebook(sync);
  }, []);

  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-6">
      <div className="glass-panel mx-auto flex h-16 max-w-6xl items-center justify-between rounded-full px-4 shadow-glass dark:shadow-glassDark sm:px-6">
        <Link
          href="/"
          className="group flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-emeraldBrand"
          aria-label="AgnesFlora home"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-forest text-ivory transition-transform group-hover:scale-105 dark:bg-emeraldBrand-dark dark:text-forest-deep">
            <Leaf className="h-4 w-4" strokeWidth={1.9} />
          </span>
          <div className="leading-tight">
            <span className="block font-display text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              AgnesFlora
            </span>
            <span className="hidden text-[10px] uppercase tracking-[0.18em] text-[var(--text-muted)] sm:block">
              St. Agnes College
            </span>
          </div>
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
          {NAV_LINKS.filter((link) => link.href !== "/quiz").map((link) => {
            const active =
              link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emeraldBrand ${
                  active
                    ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                    : "text-[var(--text-secondary)] hover:bg-emeraldBrand/10 hover:text-[var(--text-primary)]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
          <div
            className="relative"
            onMouseEnter={() => setMoreOpen(true)}
            onMouseLeave={() => setMoreOpen(false)}
            onFocus={() => setMoreOpen(true)}
            onBlur={(event) => {
              if (
                !(
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                )
              ) {
                setMoreOpen(false);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setMoreOpen(false);
                event.currentTarget.querySelector("button")?.focus();
              }
            }}
          >
            <button
              type="button"
              aria-expanded={moreOpen}
              aria-controls="nav-more-menu"
              onClick={() => setMoreOpen(true)}
              className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emeraldBrand ${
                moreOpen || pathname.startsWith("/quiz")
                  ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                  : "text-[var(--text-secondary)] hover:bg-emeraldBrand/10 hover:text-[var(--text-primary)]"
              }`}
            >
              More
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${moreOpen ? "rotate-180" : ""}`} />
            </button>
            {moreOpen && (
              <div
                className="absolute right-0 top-full z-50 min-w-48 pt-2"
              >
                <div
                  id="nav-more-menu"
                  className="glass-panel rounded-2xl p-2 shadow-glass dark:shadow-glassDark"
                >
                  <Link
                    href="/quiz"
                    onClick={() => setMoreOpen(false)}
                    className={`block rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                      pathname.startsWith("/quiz")
                        ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                        : "text-[var(--text-secondary)] hover:bg-emeraldBrand/10 hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Quiz
                  </Link>
                  <a
                    href="https://agnesflora.betteruptime.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMoreOpen(false)}
                    className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-emeraldBrand/10 hover:text-[var(--text-primary)]"
                  >
                    AgnesFlora Status
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
            )}
          </div>
        </nav>

        <div className="flex items-center gap-1.5">
          <Link
            href="/compare"
            aria-label="Compare plants"
            title="Compare plants"
            className={`relative hidden h-9 w-9 items-center justify-center rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emeraldBrand sm:flex ${
              pathname.startsWith("/compare")
                ? "border-forest bg-forest text-ivory dark:border-emeraldBrand-dark dark:bg-emeraldBrand-dark dark:text-forest-deep"
                : "border-[var(--border)] bg-[var(--surface)]/80 text-[var(--text-secondary)] hover:border-emeraldBrand/40 hover:text-[var(--text-primary)]"
            }`}
          >
            <Scale className="h-4 w-4" />
            {compareCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emeraldBrand px-1 font-mono text-[9px] font-bold text-ivory">
                {compareCount}
              </span>
            )}
          </Link>

          <Link
            href="/notebook"
            aria-label="Field Notebook"
            title="Field Notebook"
            className={`relative hidden h-9 w-9 items-center justify-center rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emeraldBrand sm:flex ${
              pathname.startsWith("/notebook")
                ? "border-forest bg-forest text-ivory dark:border-emeraldBrand-dark dark:bg-emeraldBrand-dark dark:text-forest-deep"
                : "border-[var(--border)] bg-[var(--surface)]/80 text-[var(--text-secondary)] hover:border-emeraldBrand/40 hover:text-[var(--text-primary)]"
            }`}
          >
            <Bookmark className="h-4 w-4" />
            {notebookCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-forest px-1 font-mono text-[9px] font-bold text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep">
                {notebookCount}
              </span>
            )}
          </Link>

          <Link
            href="/search"
            aria-label="Search flora"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]/80 text-[var(--text-secondary)] transition-colors hover:border-emeraldBrand/40 hover:text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-emeraldBrand"
          >
            <Search className="h-4 w-4" />
          </Link>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]/80 text-[var(--text-secondary)] transition-colors hover:border-emeraldBrand/40 hover:text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-emeraldBrand"
          >
            {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]/80 text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] md:hidden"
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <AnimatePresence>
        {menuOpen && (
          <motion.nav
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            aria-label="Mobile navigation"
            className="glass-panel mx-auto mt-2 max-w-6xl rounded-3xl p-3 shadow-glass dark:shadow-glassDark md:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_LINKS.map((link) => {
                const active =
                  link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={() => setMenuOpen(false)}
                    className={`rounded-2xl px-4 py-2.5 text-sm font-medium transition-colors ${
                      active
                        ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                        : "text-[var(--text-secondary)] hover:bg-emeraldBrand/10 hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
              <a
                href="https://agnesflora.betteruptime.com/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="flex items-center justify-between rounded-2xl px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-emeraldBrand/10 hover:text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-emeraldBrand"
              >
                <span>AgnesFlora Status</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <Link
                href="/compare"
                onClick={() => setMenuOpen(false)}
                className={`flex items-center justify-between rounded-2xl px-4 py-2.5 text-sm font-medium transition-colors ${
                  pathname.startsWith("/compare")
                    ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                    : "text-[var(--text-secondary)] hover:bg-emeraldBrand/10 hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Scale className="h-4 w-4" /> Compare Plants
                </span>
                {compareCount > 0 && (
                  <span className="font-mono text-xs">{compareCount}/3</span>
                )}
              </Link>
              <Link
                href="/notebook"
                onClick={() => setMenuOpen(false)}
                className={`flex items-center justify-between rounded-2xl px-4 py-2.5 text-sm font-medium transition-colors ${
                  pathname.startsWith("/notebook")
                    ? "bg-forest text-ivory dark:bg-emeraldBrand-dark dark:text-forest-deep"
                    : "text-[var(--text-secondary)] hover:bg-emeraldBrand/10 hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Bookmark className="h-4 w-4" /> Field Notebook
                </span>
                {notebookCount > 0 && (
                  <span className="font-mono text-xs">{notebookCount}</span>
                )}
              </Link>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
