"use client";

import { useEffect } from "react";

/** Registers the service worker in production only — dev caching fights HMR. */
export function PWARegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Offline support is a progressive enhancement; never block the app.
    });
  }, []);

  return null;
}
