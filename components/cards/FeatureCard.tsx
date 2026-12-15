"use client";

import { motion } from "framer-motion";
import { ArrowRight, LucideIcon } from "lucide-react";
import { PillLink } from "@/components/ui/PillButton";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/utils";

interface FeatureCardProps {
  title: string;
  description: string;
  icon: LucideIcon;
  accentColor: string;
  ctaLabel: string;
  href: string;
  tag?: "new" | "soon";
  index?: number;
  className?: string;
  previewImages?: string[];
}

export function FeatureCard({
  title,
  description,
  icon: Icon,
  accentColor,
  ctaLabel,
  href,
  tag,
  index = 0,
  className,
  previewImages = [],
}: FeatureCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.05, 0.25), ease: "easeOut" }}
      whileHover={{ y: -4 }}
      className={cn(
        "group relative overflow-hidden rounded-[26px] bg-card border border-white/[0.08] shadow-xl p-6 md:p-8 flex flex-col",
        className
      )}
    >
      {/* Subtle accent glow in the top-left corner */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 -left-16 h-48 w-48 rounded-full opacity-[0.14] blur-2xl transition-opacity duration-300 group-hover:opacity-[0.24]"
        style={{ backgroundColor: accentColor }}
      />

      <div className="relative flex items-center gap-2 mb-6">
        <div
          className="flex h-14 w-14 items-center justify-center rounded-2xl shadow-lg ring-1 ring-white/20 transition-transform duration-300 group-hover:scale-105"
          style={{ backgroundColor: accentColor }}
        >
          <Icon className="h-6 w-6 text-white" strokeWidth={2} />
        </div>
        {tag && <Badge>{tag}</Badge>}
      </div>

      <h3 className="relative text-2xl md:text-3xl font-bold lowercase text-[#f5f5f5] mb-2.5">
        {title}
      </h3>
      <p className="relative text-[#a3a3a3] text-[15px] leading-relaxed mb-7 max-w-sm">
        {description}
      </p>

      <div className="relative mt-auto">
        <PillLink
          href={href}
          variant="primary"
          className="inline-flex items-center gap-2 group-hover:gap-2.5 transition-all"
        >
          <span>{ctaLabel}</span>
          <ArrowRight className="h-4 w-4 opacity-70 transition-transform group-hover:translate-x-0.5" />
        </PillLink>
      </div>

      {previewImages.length > 0 && (
        <div className="relative mt-8 flex-1 min-h-[180px]">
          {previewImages.map((src, i) => (
            <motion.div
              key={i}
              className="absolute bottom-0 right-0 w-3/4 rounded-2xl overflow-hidden shadow-2xl"
              style={{
                zIndex: i,
                transform: `rotate(${(i - previewImages.length / 2) * 6}deg) translateX(${i * 12}px)`,
              }}
              whileHover={{
                transform: `rotate(${(i - previewImages.length / 2) * 10}deg) translateX(${i * 24}px)`,
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- decorative preview stack; remote URLs make next/image config-heavy */}
              <img src={src} alt="" className="w-full h-full object-cover" />
            </motion.div>
          ))}
          <motion.button
            whileHover={{ scale: 1.1 }}
            className="absolute bottom-2 right-2 z-50 flex h-9 w-9 items-center justify-center rounded-full bg-white text-black"
          >
            →
          </motion.button>
        </div>
      )}
    </motion.div>
  );
}
