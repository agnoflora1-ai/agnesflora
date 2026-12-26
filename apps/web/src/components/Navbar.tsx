"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Leaf, Menu, Moon, Search, Sun, X } from "lucide-react";
import { useTheme } from "./Providers";

const NAV_LINKS = [
  { href: "/", label: "Garden" },
  { href: "/explore", label: "Explore" },
  { href: "/families", label: "Families" },
  { href: "/collections", label: "Collections" },
  { href: "/glossary", label: "Glossary" },
  { href: "/campus-map", label: "Map" },
] as const;

export function Navbar() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);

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
          {NAV_LINKS.map((link) => {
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
        </nav>

        <div className="flex items-center gap-1.5">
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
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
