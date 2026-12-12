"use client";

import { PillButton } from "@/components/ui/PillButton";

export function RematchBanner({
  requestedByMe,
  onAccept,
  onDecline,
  busy,
}: {
  requestedByMe: boolean;
  onAccept: () => void;
  onDecline: () => void;
  busy: boolean;
}) {
  return (
    <div className="rounded-2xl bg-card-alt px-4 py-3 flex items-center justify-between gap-3">
      <span className="text-sm text-white">
        {requestedByMe
          ? "Rematch offered — waiting for opponent."
          : "Your opponent wants a rematch."}
      </span>
      {requestedByMe ? (
        <PillButton
          variant="secondary"
          className="!px-4 !py-2 text-sm shrink-0"
          onClick={onDecline}
          disabled={busy}
        >
          Withdraw
        </PillButton>
      ) : (
        <div className="flex gap-2 shrink-0">
          <PillButton
            variant="primary"
            className="!px-4 !py-2 text-sm"
            onClick={onAccept}
            disabled={busy}
          >
            Accept
          </PillButton>
          <PillButton
            variant="secondary"
            className="!px-4 !py-2 text-sm"
            onClick={onDecline}
            disabled={busy}
          >
            Decline
          </PillButton>
        </div>
      )}
    </div>
  );
}
