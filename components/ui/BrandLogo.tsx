"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Crisp modern Chess brand mark + wordmark, matching the app icon and
 * dialed.gg / Lichess-inspired minimalist palette.
 */
export function BrandLogo({
  href = "/",
  className,
  showWordmark = true,
}: {
  href?: string;
  className?: string;
  showWordmark?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2.5 group select-none",
        className
      )}
    >
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-[#111318] shadow-md ring-1 ring-black/15 dark:ring-white/15 overflow-hidden transition-transform group-hover:scale-105">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icons/icon-192.png?v=2"
          alt=""
          className="h-full w-full object-cover"
        />
      </span>
      {showWordmark && (
        <span className="text-xl font-bold tracking-tight text-[#0a0a0a] dark:text-[#f5f5f5]">
          Chess
        </span>
      )}
    </Link>
  );
}
