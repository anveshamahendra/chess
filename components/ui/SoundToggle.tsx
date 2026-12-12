"use client";

import { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { isSoundEnabled, setSoundEnabled, playSound } from "@/lib/sounds";

export function SoundToggle() {
  // Same mounted-gate as ThemeToggle: no wrong-icon flash, no hydration
  // mismatch (the server can't read localStorage).
  const [enabled, setEnabled] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setEnabled(isSoundEnabled());
    setMounted(true);
  }, []);

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    setSoundEnabled(next);
    if (next) playSound("notify");
  }

  return (
    <button
      onClick={toggle}
      className="h-11 w-11 flex items-center justify-center rounded-full text-gray-600 hover:bg-black/5 hover:text-black dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-white"
      aria-label="Toggle sound"
      aria-pressed={mounted ? enabled : undefined}
    >
      {mounted && (enabled ? <Volume2 size={18} /> : <VolumeX size={18} />)}
    </button>
  );
}
