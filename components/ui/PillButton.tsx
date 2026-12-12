"use client";

import { motion, HTMLMotionProps } from "framer-motion";
import Link from "next/link";
import { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "danger";

const variantClasses: Record<Variant, string> = {
  primary: "bg-white text-[#0a0a0a] hover:brightness-95",
  secondary: "bg-card text-white hover:brightness-125",
  danger: "bg-[#ef4444] text-white hover:brightness-110",
};

const baseClasses =
  "inline-flex items-center justify-center rounded-full px-6 py-3 font-medium text-[15px] transition-colors disabled:opacity-50 disabled:pointer-events-none";

interface PillButtonProps extends HTMLMotionProps<"button"> {
  variant?: Variant;
}

export function PillButton({
  variant = "primary",
  className,
  children,
  ...props
}: PillButtonProps) {
  return (
    <motion.button
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      className={cn(baseClasses, variantClasses[variant], className)}
      {...props}
    >
      {children}
    </motion.button>
  );
}

// Same look as a PillButton but rendered as a link. Never nest a <button>
// inside an <a> — screen readers and keyboards see two competing controls.
export function PillLink({
  variant = "primary",
  className,
  href,
  children,
  ...props
}: { variant?: Variant; href: string } & Omit<ComponentProps<typeof Link>, "href">) {
  return (
    <Link href={href} className={cn(baseClasses, variantClasses[variant], className)} {...props}>
      {children}
    </Link>
  );
}
