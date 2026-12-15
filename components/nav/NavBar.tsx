"use client";

import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { Menu, X } from "lucide-react";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { PillLink } from "@/components/ui/PillButton";
import { SoundToggle } from "@/components/ui/SoundToggle";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { useAuth } from "@/hooks/useAuth";
import { useMyAccount } from "@/hooks/useMyAccount";
import { createClient } from "@/lib/supabase/client";

const links = [
  { label: "play", href: "/play/new" },
  { label: "vs bot", href: "/play/bot" },
  { label: "puzzles", href: "/puzzles" },
  { label: "dashboard", href: "/dashboard" },
  { label: "leaderboard", href: "/leaderboard" },
];

export function NavBar() {
  const { user, isAuthed, loading: authLoading } = useAuth();
  const { account } = useMyAccount();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const supabase = createClient();

  const displayName = account?.display_name ?? account?.username ?? user?.email;
  const initial = (displayName ?? "?")[0]?.toUpperCase() ?? "?";

  // Close the account dropdown on outside click or Escape — otherwise it
  // floats over the page until you hit the avatar again.
  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setMobileOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  return (
    <nav
      className="relative flex items-center justify-between px-4 md:px-8 pb-5 pt-5"
      style={{ paddingTop: "max(1.25rem, env(safe-area-inset-top))" }}
    >
      <BrandLogo />

      <div className="hidden md:flex items-center gap-0.5 bg-white/50 dark:bg-white/10 rounded-full px-1 py-1">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="px-3 py-2 rounded-full text-sm text-gray-700 hover:bg-white dark:text-gray-300 dark:hover:bg-white/20 transition-colors"
          >
            {link.label}
          </Link>
        ))}
      </div>

      <div className="flex items-center gap-2 md:gap-3">
        <SoundToggle />
        <ThemeToggle />
        {/* Hamburger: without it, phones had no way to reach Play/Puzzles/
            Leaderboard from any page except the home cards. */}
        <button
          className="md:hidden h-11 w-11 flex items-center justify-center rounded-full bg-white/50 dark:bg-white/10 text-gray-700 dark:text-gray-300"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        {isAuthed ? (
          <div className="relative" ref={accountRef}>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="h-11 w-11 rounded-full bg-violet-500 flex items-center justify-center text-white text-sm font-bold overflow-hidden"
              aria-label="Account menu"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              {account?.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={account.avatar_url} alt="" className="h-full w-full object-cover" />
              ) : (
                initial
              )}
            </button>
            {menuOpen && (
              <div className="absolute right-0 mt-2 w-52 rounded-2xl bg-card p-2 shadow-xl z-50">
                <div className="px-3 py-2 border-b border-white/10 mb-1">
                  <p className="text-white text-sm font-medium truncate">
                    {displayName}
                  </p>
                  {account?.username && (
                    <p className="text-[#a3a3a3] text-xs truncate">@{account.username}</p>
                  )}
                </div>
                <Link
                  href="/dashboard"
                  className="block px-3 py-2 rounded-xl text-sm text-white hover:bg-white/10"
                  onClick={() => setMenuOpen(false)}
                >
                  Dashboard
                </Link>
                <Link
                  href="/settings/profile"
                  className="block px-3 py-2 rounded-xl text-sm text-white hover:bg-white/10"
                  onClick={() => setMenuOpen(false)}
                >
                  Settings
                </Link>
                <button
                  onClick={async () => {
                    await supabase.auth.signOut();
                    setMenuOpen(false);
                    window.location.href = "/";
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-sm text-white hover:bg-white/10"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        ) : authLoading ? (
          // Reserve the space instead of flashing a "Sign in" button first.
          <div className="h-11 w-11 rounded-full bg-white/50 dark:bg-white/10 animate-pulse" />
        ) : (
          <PillLink href="/sign-in" variant="secondary">
            Sign in
          </PillLink>
        )}
      </div>

      {mobileOpen && (
        <div className="md:hidden absolute left-0 right-0 top-full px-4 pb-3 z-40">
          <div className="rounded-2xl bg-card p-2 shadow-xl flex flex-col">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="px-4 py-3 rounded-xl text-sm text-white hover:bg-white/10"
              >
                {link.label}
              </Link>
            ))}
            {!isAuthed && !authLoading && (
              <Link
                href="/sign-in"
                onClick={() => setMobileOpen(false)}
                className="px-4 py-3 rounded-xl text-sm text-white hover:bg-white/10"
              >
                sign in
              </Link>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}
