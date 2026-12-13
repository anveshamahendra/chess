"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { NavBar } from "@/components/nav/NavBar";
import { PillButton } from "@/components/ui/PillButton";
import { useAuth } from "@/hooks/useAuth";
import { createClient } from "@/lib/supabase/client";
import { useNotifications } from "@/components/notifications/NotificationsProvider";
import { UserPlus, Gamepad2, Check, X, Clock } from "lucide-react";

interface ProfileLite {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  avatar_color: string | null;
  rating: number;
}

interface FriendRow {
  id: string;
  user_a: string;
  user_b: string;
  requested_by: string;
  status: "pending" | "accepted";
  a: ProfileLite | null;
  b: ProfileLite | null;
}

interface InviteRow {
  id: string;
  room_code: string;
  white: { username: string; display_name: string | null } | null;
}

const PROFILE_COLS = "id, username, display_name, avatar_url, avatar_color, rating";

function Avatar({ profile }: { profile: ProfileLite }) {
  const name = profile.display_name ?? profile.username;
  return profile.avatar_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={profile.avatar_url} alt="" className="h-10 w-10 rounded-full object-cover" />
  ) : (
    <div
      className="h-10 w-10 rounded-full flex items-center justify-center text-white text-sm font-bold"
      style={{ backgroundColor: profile.avatar_color ?? "#5b8def" }}
    >
      {name[0]?.toUpperCase() ?? "?"}
    </div>
  );
}

function PlayerLine({ profile, online }: { profile: ProfileLite; online?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-white text-sm font-medium truncate flex items-center gap-1.5">
        {profile.display_name ?? profile.username}
        {online && (
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#34c77b]" title="Online" />
        )}
      </p>
      <p className="text-[#a3a3a3] text-xs truncate">
        @{profile.username} · {profile.rating}
      </p>
    </div>
  );
}

export default function FriendsPage() {
  const { user, isAuthed, loading: authLoading } = useAuth();
  const { onlineUserIds } = useNotifications();
  const router = useRouter();
  const supabase = createClient();

  const [rows, setRows] = useState<FriendRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dismissedInvites, setDismissedInvites] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [searchBusy, setSearchBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from("friend_requests")
      .select(
        `id, user_a, user_b, requested_by, status,
         a:profiles!friend_requests_user_a_fkey(${PROFILE_COLS}),
         b:profiles!friend_requests_user_b_fkey(${PROFILE_COLS})`
      )
      .or(`user_a.eq.${user.id},user_b.eq.${user.id}`)
      .order("created_at", { ascending: false });
    // The profile embeds come back typed as arrays; cast through unknown
    // since PostgREST actually returns to-one objects for these FKs.
    setRows((data as unknown as FriendRow[]) ?? []);
  }, [user, supabase]);

  const loadInvites = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from("games")
      .select("id, room_code, created_at, white:profiles!games_white_player_id_fkey(username, display_name)")
      .eq("invitee_id", user.id)
      .eq("status", "waiting");
    setInvites((data as unknown as InviteRow[]) ?? []);
  }, [user, supabase]);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthed || !user) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      await Promise.all([loadRequests(), loadInvites()]);
      if (!cancelled) setLoading(false);
    })();

    // Live updates while this page is open: requests change on either side,
    // invites arrive as soon as the friend creates the game.
    const channel = supabase
      .channel(`friends:${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "friend_requests" }, () => {
        void loadRequests();
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "games", filter: `invitee_id=eq.${user.id}` },
        () => {
          void loadInvites();
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [authLoading, isAuthed, user, supabase, loadRequests, loadInvites]);

  const me = user?.id ?? "";
  const other = (row: FriendRow): ProfileLite | null =>
    row.user_a === me ? row.b : row.a;
  const friends = rows.filter((r) => r.status === "accepted");
  const incoming = rows.filter((r) => r.status === "pending" && r.requested_by !== me);
  const outgoing = rows.filter((r) => r.status === "pending" && r.requested_by === me);
  const visibleInvites = invites.filter((i) => !dismissedInvites.has(i.id));

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (searchBusy || !search.trim()) return;
    setSearchBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/friends/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: search.trim() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setNotice({ ok: false, text: body?.error ?? "Something went wrong." });
      } else if (body?.status === "friends") {
        setNotice({ ok: true, text: `You and ${search.trim()} are now friends.` });
        setSearch("");
      } else {
        setNotice({ ok: true, text: `Request sent to ${search.trim()}.` });
        setSearch("");
      }
      await loadRequests();
    } catch {
      setNotice({ ok: false, text: "Connection problem — try again." });
    } finally {
      setSearchBusy(false);
    }
  }

  async function respond(id: string, action: "accept" | "decline" | "cancel" | "remove") {
    if (busyId) return;
    setBusyId(id);
    setNotice(null);
    try {
      const res = await fetch(`/api/friends/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setNotice({ ok: false, text: body?.error ?? "Something went wrong." });
      }
      await loadRequests();
    } catch {
      setNotice({ ok: false, text: "Connection problem — try again." });
    } finally {
      setBusyId(null);
    }
  }

  async function challenge(friendId: string) {
    if (busyId) return;
    setBusyId(friendId);
    setNotice(null);
    try {
      const res = await fetch("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteeId: friendId }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.game?.room_code) {
        setNotice({ ok: false, text: body?.error ?? "Could not create the game." });
        return;
      }
      router.push(`/play/${body.game.room_code}`);
    } catch {
      setNotice({ ok: false, text: "Connection problem — try again." });
    } finally {
      setBusyId(null);
    }
  }

  async function joinInvite(invite: InviteRow) {
    if (busyId) return;
    setBusyId(invite.id);
    try {
      const res = await fetch(`/api/games/${invite.id}/join`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setNotice({ ok: false, text: body?.error ?? "Could not join the game." });
        await loadInvites();
        return;
      }
      router.push(`/play/${invite.room_code}`);
    } catch {
      setNotice({ ok: false, text: "Connection problem — try again." });
      setBusyId(null);
    }
  }

  const card = "rounded-2xl bg-card p-5";

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <div className="max-w-2xl mx-auto px-4 py-8">
        <div className="flex items-center gap-2.5 mb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#5b8def]/20 text-[#5b8def]">
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-3xl font-bold lowercase text-[#0a0a0a] dark:text-[#f5f5f5]">friends</h1>
            <p className="text-gray-500 dark:text-gray-400 text-sm">
              Add players, challenge them, and keep up with invites.
            </p>
          </div>
        </div>

        {notice && (
          <div
            className={`mb-4 rounded-xl px-4 py-3 text-sm ${
              notice.ok
                ? "bg-[#34c77b]/10 text-[#16a34a] border border-[#34c77b]/30"
                : "bg-[#ef4444]/10 text-[#dc2626] border border-[#ef4444]/30"
            }`}
          >
            {notice.text}
          </div>
        )}

        {authLoading || loading ? (
          <div className={card}>
            <p className="text-[#a3a3a3] text-sm">Loading…</p>
          </div>
        ) : !isAuthed ? (
          <div className={`${card} text-center`}>
            <p className="text-[#a3a3a3] text-sm mb-4">Sign in to find your friends.</p>
            <PillButton variant="primary" onClick={() => router.push("/sign-in?next=/friends")}>
              Sign in
            </PillButton>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {/* Find players */}
            <div className={card}>
              <p className="text-[#a3a3a3] text-sm mb-3 font-medium">Add a player</p>
              <form onSubmit={handleSearch} className="flex gap-2">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Username"
                  maxLength={20}
                  className="flex-1 rounded-xl bg-card-alt px-4 py-2.5 text-sm text-white placeholder:text-[#a3a3a3] outline-none focus:ring-2 focus:ring-[#5b8def]"
                />
                <PillButton variant="primary" type="submit" disabled={searchBusy}>
                  {searchBusy ? "Sending…" : "Request"}
                </PillButton>
              </form>
            </div>

            {/* Game invites */}
            {visibleInvites.length > 0 && (
              <div className={card}>
                <p className="text-[#a3a3a3] text-sm mb-3 font-medium">Game invites</p>
                <div className="flex flex-col gap-3">
                  {visibleInvites.map((invite) => (
                    <div
                      key={invite.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-card-alt px-4 py-3"
                    >
                      <div className="min-w-0 flex items-center gap-2 text-sm text-white">
                        <Gamepad2 className="h-4 w-4 text-[#34c77b] shrink-0" />
                        <span className="truncate">
                          {invite.white
                            ? invite.white.display_name ?? invite.white.username
                            : "Someone"}{" "}
                          invited you to a game
                        </span>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <PillButton
                          variant="primary"
                          className="!px-3 !py-1.5 text-xs"
                          onClick={() => joinInvite(invite)}
                          disabled={busyId === invite.id}
                        >
                          Join
                        </PillButton>
                        <PillButton
                          variant="secondary"
                          className="!px-3 !py-1.5 text-xs"
                          onClick={() =>
                            setDismissedInvites((prev) => new Set(prev).add(invite.id))
                          }
                        >
                          Later
                        </PillButton>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Incoming requests */}
            <div className={card}>
              <p className="text-[#a3a3a3] text-sm mb-3 font-medium">
                Requests {incoming.length > 0 && `(${incoming.length})`}
              </p>
              {incoming.length === 0 ? (
                <p className="text-[#a3a3a3]/60 text-sm">No pending requests.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  {incoming.map((row) => {
                    const profile = other(row);
                    if (!profile) return null;
                    return (
                      <div key={row.id} className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar profile={profile} />
                          <PlayerLine profile={profile} online={onlineUserIds.has(profile.id)} />
                        </div>
                        <div className="flex gap-2 shrink-0">
                          <button
                            onClick={() => respond(row.id, "accept")}
                            disabled={busyId === row.id}
                            aria-label="Accept request"
                            className="h-9 w-9 flex items-center justify-center rounded-xl bg-[#34c77b]/15 text-[#34c77b] hover:bg-[#34c77b]/25 transition-colors disabled:opacity-40"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => respond(row.id, "decline")}
                            disabled={busyId === row.id}
                            aria-label="Decline request"
                            className="h-9 w-9 flex items-center justify-center rounded-xl bg-[#ef4444]/15 text-[#ef4444] hover:bg-[#ef4444]/25 transition-colors disabled:opacity-40"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Friends */}
            <div className={card}>
              <p className="text-[#a3a3a3] text-sm mb-3 font-medium">
                Friends {friends.length > 0 && `(${friends.length})`}
              </p>
              {friends.length === 0 ? (
                <p className="text-[#a3a3a3]/60 text-sm">
                  No friends yet — search for a username above.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {friends.map((row) => {
                    const profile = other(row);
                    if (!profile) return null;
                    return (
                      <div key={row.id} className="flex items-center justify-between gap-3">
                        <Link
                          href={`/member/${profile.username}`}
                          className="flex items-center gap-3 min-w-0 hover:opacity-80 transition-opacity"
                        >
                          <Avatar profile={profile} />
                          <PlayerLine profile={profile} online={onlineUserIds.has(profile.id)} />
                        </Link>
                        <div className="flex gap-2 shrink-0">
                          <button
                            onClick={() => challenge(
                              row.user_a === me ? row.user_b : row.user_a
                            )}
                            disabled={!!busyId}
                            title="Challenge to a game"
                            className="h-9 w-9 flex items-center justify-center rounded-xl bg-[#5b8def]/15 text-[#5b8def] hover:bg-[#5b8def]/25 transition-colors disabled:opacity-40"
                          >
                            <Gamepad2 className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => respond(row.id, "remove")}
                            disabled={busyId === row.id}
                            title="Remove friend"
                            className="h-9 w-9 flex items-center justify-center rounded-xl bg-white/5 text-[#a3a3a3] hover:bg-white/10 hover:text-white transition-colors disabled:opacity-40"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Outgoing */}
            {outgoing.length > 0 && (
              <div className={card}>
                <p className="text-[#a3a3a3] text-sm mb-3 font-medium">Sent requests</p>
                <div className="flex flex-col gap-3">
                  {outgoing.map((row) => {
                    const profile = other(row);
                    if (!profile) return null;
                    return (
                      <div key={row.id} className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar profile={profile} />
                          <PlayerLine profile={profile} online={onlineUserIds.has(profile.id)} />
                        </div>
                        <button
                          onClick={() => respond(row.id, "cancel")}
                          disabled={busyId === row.id}
                          className="flex items-center gap-1.5 rounded-xl bg-white/5 px-3 py-2 text-xs text-[#a3a3a3] hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
