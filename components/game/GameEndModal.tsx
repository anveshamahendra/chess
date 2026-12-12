"use client";

import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { PillButton } from "@/components/ui/PillButton";
import { buildPgn, downloadPgn } from "@/lib/pgn";

interface GameEndModalProps {
  open: boolean;
  result: string | null;
  reason: string | null;
  isWhite: boolean;
  // Spectators see the result and PGN but no rematch controls or
  // first-person "You won/lost" headline.
  spectator: boolean;
  gameId: string;
  pgn: string;
  whiteName: string;
  blackName: string;
  timeControlMinutes: number | null;
  timeControlIncrement: number | null;
  rematchStatus: string | null;
  rematchRequestedByMe: boolean;
  rematchBusy: boolean;
  onRematch: () => void;
  onRematchAccept: () => void;
  onRematchDecline: () => void;
  onClose: () => void;
}

const REASON_LABELS: Record<string, string> = {
  checkmate: "Checkmate",
  stalemate: "Stalemate",
  repetition: "Draw by repetition",
  insufficient_material: "Draw — insufficient material",
  fifty_move_rule: "Draw — fifty-move rule",
  resignation: "Resignation",
  timeout: "Time out",
  draw_agreed: "Draw agreed",
};

export function GameEndModal({
  open,
  result,
  reason,
  isWhite,
  spectator,
  gameId,
  pgn,
  whiteName,
  blackName,
  timeControlMinutes,
  timeControlIncrement,
  rematchStatus,
  rematchRequestedByMe,
  rematchBusy,
  onRematch,
  onRematchAccept,
  onRematchDecline,
  onClose,
}: GameEndModalProps) {
  const router = useRouter();

  if (!result) return null;

  const youWon = (result === "1-0" && isWhite) || (result === "0-1" && !isWhite);
  const isDraw = result === "1/2-1/2";

  const headline = spectator
    ? isDraw
      ? "Draw"
      : result === "1-0"
        ? "White wins"
        : "Black wins"
    : isDraw
      ? "Draw"
      : youWon
        ? "You won"
        : "You lost";

  return (
    <Modal open={open} onClose={onClose}>
      <div className="text-center">
        <h2 className="text-3xl font-bold text-white lowercase mb-2">{headline}</h2>
        <p className="text-[#a3a3a3] mb-8">{reason ? REASON_LABELS[reason] ?? reason : ""}</p>
        <div className="flex flex-col gap-3">
          {!spectator && !rematchStatus && (
            <PillButton
              variant="primary"
              className="w-full"
              onClick={onRematch}
              disabled={rematchBusy}
            >
              {rematchBusy ? "Offering…" : "Rematch"}
            </PillButton>
          )}
          {!spectator && rematchStatus === "pending" &&
            (rematchRequestedByMe ? (
              <>
                <p className="text-sm text-[#a3a3a3]">Rematch offered — waiting for your opponent.</p>
                <PillButton
                  variant="secondary"
                  className="w-full"
                  onClick={onRematchDecline}
                  disabled={rematchBusy}
                >
                  Withdraw
                </PillButton>
              </>
            ) : (
              <>
                <p className="text-sm text-[#a3a3a3]">Your opponent wants a rematch.</p>
                <div className="flex gap-3">
                  <PillButton
                    variant="primary"
                    className="flex-1"
                    onClick={onRematchAccept}
                    disabled={rematchBusy}
                  >
                    Accept
                  </PillButton>
                  <PillButton
                    variant="secondary"
                    className="flex-1"
                    onClick={onRematchDecline}
                    disabled={rematchBusy}
                  >
                    Decline
                  </PillButton>
                </div>
              </>
            ))}
          {!spectator && rematchStatus === "accepted" && (
            <p className="text-sm text-[#a3a3a3]">Rematch accepted — starting…</p>
          )}
          <PillButton
            variant="secondary"
            className="w-full"
            onClick={() => {
              onClose();
              router.push(`/analysis/${gameId}`);
            }}
          >
            View analysis
          </PillButton>
          <PillButton
            variant="secondary"
            className="w-full"
            onClick={() => {
              onClose();
              router.push("/play/new");
            }}
          >
            New game
          </PillButton>
          <button
            type="button"
            className="mt-1 text-xs text-[#a3a3a3] underline underline-offset-2 hover:text-white transition-colors"
            onClick={() =>
              downloadPgn(
                whiteName,
                blackName,
                buildPgn({
                  white: whiteName,
                  black: blackName,
                  result,
                  movesPgn: pgn,
                  timeControlMinutes,
                  timeControlIncrement,
                }),
              )
            }
          >
            Download PGN
          </button>
        </div>
      </div>
    </Modal>
  );
}
