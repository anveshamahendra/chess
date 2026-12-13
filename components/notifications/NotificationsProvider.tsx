"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { createClient } from "@/lib/supabase/client";
import { playSound } from "@/lib/sounds";

interface Toast {
  id: string;
  title: string;
  href: string;
}

interface NotificationsValue {
  // User ids currently connected to the presence channel.
  onlineUserIds: Set<string>;
}

const NotificationsContext = createContext<NotificationsValue>({
  onlineUserIds: new Set(),
});

export function useNotifications(): NotificationsValue {
  return useContext(NotificationsContext);
}

// Global shell for two things every page should share:
//  1. presence — who's online right now (friends list dots);
//  2. toasts — friend requests, accepted requests, and game invites that
//     arrive while the user is somewhere other than the friends page.
// Both subscribe only while signed in; realtime RLS scopes every event.
export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const supabase = createClient();
  const router = useRouter();

  const [toasts, setToasts] = useState<Toast[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(() => new Set());
  // Realtime can hand us the same row twice (reconnects, multi-event bursts);
  // this set makes each notification fire exactly once per session.
  const seenRef = useRef<Set<string>>(new Set());
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const pushToast = useCallback(
    (toast: Toast) => {
      if (seenRef.current.has(toast.id)) return;
      seenRef.current.add(toast.id);
      if (seenRef.current.size > 100) {
        const oldest = seenRef.current.values().next().value;
        if (oldest) seenRef.current.delete(oldest);
      }
      setToasts((prev) => [...prev.slice(-3), toast]);
      playSound("notify");
      const timer = window.setTimeout(() => dismiss(toast.id), 6000);
      timersRef.current.set(toast.id, timer);
    },
    [dismiss]
  );

  const displayName = useCallback(
    async (id: string | null): Promise<string> => {
      if (!id) return "Someone";
      const { data } = await supabase
        .from("profiles")
        .select("username, display_name")
        .eq("id", id)
        .maybeSingle();
      return data?.display_name ?? data?.username ?? "Someone";
    },
    [supabase]
  );

  useEffect(() => {
    if (loading || !user) return;
    const uid = user.id;

    // Presence: key each entry by user id so the state maps directly to the
    // online set. Adding a presence listener also enables receiving updates.
    const presence = supabase.channel("presence:online", {
      config: { presence: { key: uid } },
    });
    presence
      .on("presence", { event: "sync" }, () => {
        const state = presence.presenceState<{ user_id: string }>();
        setOnlineUserIds(new Set(Object.keys(state)));
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void presence.track({ user_id: uid });
      });

    const channel = supabase
      .channel(`notifications:${uid}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "friend_requests" },
        async (payload) => {
          const row = payload.new as {
            id: string;
            requested_by: string;
            status: string;
          };
          if (row.status !== "pending" || row.requested_by === uid) return;
          const key = `fr:${row.id}`;
          if (seenRef.current.has(key)) return;
          const name = await displayName(row.requested_by);
          pushToast({ id: key, title: `${name} sent you a friend request`, href: "/friends" });
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "friend_requests" },
        async (payload) => {
          const row = payload.new as {
            id: string;
            user_a: string;
            user_b: string;
            requested_by: string;
            status: string;
          };
          // Only the original requester learns about the acceptance — the
          // person clicking Accept already knows.
          if (row.status !== "accepted" || row.requested_by !== uid) return;
          const key = `fra:${row.id}`;
          if (seenRef.current.has(key)) return;
          const other = row.user_a === uid ? row.user_b : row.user_a;
          const name = await displayName(other);
          pushToast({ id: key, title: `${name} accepted your friend request`, href: "/friends" });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "games",
          filter: `invitee_id=eq.${uid}`,
        },
        async (payload) => {
          const row = payload.new as {
            id: string;
            status: string;
            room_code: string;
            white_player_id: string | null;
          };
          if (row.status !== "waiting") return;
          const key = `gi:${row.id}`;
          if (seenRef.current.has(key)) return;
          const name = await displayName(row.white_player_id);
          pushToast({
            id: key,
            title: `${name} invited you to a game`,
            href: `/play/${row.room_code}`,
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(presence);
      supabase.removeChannel(channel);
      setOnlineUserIds(new Set());
    };
  }, [loading, user, supabase, pushToast, displayName]);

  // Clear pending timers when the provider unmounts (app teardown).
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const t of timers.values()) window.clearTimeout(t);
      timers.clear();
    };
  }, []);

  const value = useMemo(() => ({ onlineUserIds }), [onlineUserIds]);

  return (
    <NotificationsContext.Provider value={value}>
      {children}
      {/* Fixed stack: top-right on desktop, still reachable on phones. */}
      <div className="fixed top-3 right-3 z-[60] flex flex-col gap-2 w-[min(20rem,calc(100vw-1.5rem))] pointer-events-none">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, x: 32 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 32 }}
              transition={{ duration: 0.18 }}
              role="status"
              className="pointer-events-auto flex items-start gap-3 rounded-2xl bg-card border border-white/10 shadow-xl px-4 py-3 cursor-pointer"
              onClick={() => {
                dismiss(t.id);
                router.push(t.href);
              }}
            >
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#5b8def]" />
              <p className="flex-1 text-sm text-white">{t.title}</p>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={(e) => {
                  e.stopPropagation();
                  dismiss(t.id);
                }}
                className="text-[#a3a3a3] hover:text-white transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </NotificationsContext.Provider>
  );
}
