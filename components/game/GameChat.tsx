"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { MessageSquare, Send, ChevronDown } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { createClient } from "@/lib/supabase/client";

interface ChatMessage {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

// In-game chat, participants only (RLS hides messages from spectators).
// History loads once, new messages arrive over realtime, and the sender's
// own row is appended straight from the POST response with an id dedupe in
// case realtime wins the race.
export function GameChat({ gameId, opponentName }: { gameId: string; opponentName: string }) {
  const { user } = useAuth();
  const supabase = createClient();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const appendUnique = useCallback((row: ChatMessage) => {
    setMessages((prev) => (prev.some((m) => m.id === row.id) ? prev : [...prev, row]));
  }, []);

  useEffect(() => {
    if (!gameId) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("game_messages")
        .select("id, sender_id, body, created_at")
        .eq("game_id", gameId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (cancelled || !data) return;
      setMessages([...data].reverse() as ChatMessage[]);
    })();

    const channel = supabase
      .channel(`chat:${gameId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "game_messages", filter: `game_id=eq.${gameId}` },
        (payload) => appendUnique(payload.new as ChatMessage)
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [gameId, supabase, appendUnique]);

  // Keep the newest message in view as the thread grows.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setSendError(null);
    setText("");
    try {
      const res = await fetch(`/api/games/${gameId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setSendError(data?.error ?? "Could not send.");
        setText(body); // give the text back so a failed send isn't lost
        return;
      }
      if (data?.message) appendUnique(data.message as ChatMessage);
    } catch {
      setSendError("Connection problem — message not sent.");
      setText(body);
    } finally {
      setSending(false);
    }
  }

  const myId = user?.id ?? "";

  return (
    <div className="rounded-2xl bg-card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-white/[0.03] transition-colors"
      >
        <span className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#a3a3a3]" />
          <span className="text-[#a3a3a3] text-sm">Chat</span>
          {!open && messages.length > 0 && (
            <span className="rounded-full bg-[#5b8def]/20 px-2 py-0.5 text-[11px] font-medium text-[#5b8def]">
              {messages.length}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-4 w-4 text-[#a3a3a3] transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <>
          <div
            ref={listRef}
            className="max-h-56 overflow-y-auto px-3 py-3 border-t border-white/5 flex flex-col gap-2"
          >
            {messages.length === 0 && (
              <p className="text-[#a3a3a3]/60 text-xs text-center py-2">Say hello 👋</p>
            )}
            {messages.map((m) => {
              const mine = m.sender_id === myId;
              return (
                <div
                  key={m.id}
                  className={`max-w-[85%] rounded-xl px-3 py-2 text-sm break-words ${
                    mine
                      ? "self-end bg-[#5b8def]/20 text-white"
                      : "self-start bg-white/5 text-white"
                  }`}
                >
                  {!mine && opponentName && (
                    <span className="block text-[10px] font-medium text-[#a3a3a3] mb-0.5">
                      {opponentName}
                    </span>
                  )}
                  {m.body}
                </div>
              );
            })}
          </div>
          {sendError && <p className="px-4 pb-1 text-[#ef4444] text-xs">{sendError}</p>}
          <form onSubmit={handleSend} className="flex gap-2 border-t border-white/5 p-3">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Message…"
              maxLength={300}
              className="flex-1 rounded-xl bg-card-alt px-3 py-2 text-sm text-white placeholder:text-[#a3a3a3] outline-none focus:ring-2 focus:ring-[#5b8def]"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label="Send message"
              className="h-9 w-9 flex items-center justify-center rounded-xl bg-[#5b8def] text-white hover:bg-[#4a7ade] transition-colors disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </>
      )}
    </div>
  );
}
