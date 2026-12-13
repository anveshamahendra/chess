"use client";

import { MoveAnalysis, CLASSIFICATION_COLOR } from "@/lib/chess/analyzeGame";

const W = 480;
const H = 96;
const PAD_X = 6;
const PAD_Y = 8;
// Evaluations beyond ±8 pawns all pin to the edge — the shape of the game
// matters more than whether a mate-in-3 became mate-in-2.
const CP_CLAMP = 800;

function evalToY(cp: number): number {
  const clamped = Math.max(-CP_CLAMP, Math.min(CP_CLAMP, cp));
  const half = H / 2 - PAD_Y;
  return H / 2 - (clamped / CP_CLAMP) * half;
}

// Point value for a ply: mate scores pin to the clamp edge with the right
// sign, missing evals fall back to the previous known level (handled by the
// caller passing sequential results).
function pointCp(a: MoveAnalysis): number {
  if (a.mateIn !== null) return a.mateIn > 0 ? CP_CLAMP : -CP_CLAMP;
  return a.evalCp ?? 0;
}

// Clickable evaluation graph: white's perspective, up is good for White.
// Clicking a ply moves the cursor there — the graph doubles as a scrubber.
export function EvalGraph({
  analysis,
  cursor,
  onSeek,
}: {
  analysis: MoveAnalysis[];
  cursor: number;
  onSeek: (ply: number) => void;
}) {
  const n = analysis.length;
  // Virtual point 0 is the start position; then one point per analyzed ply.
  const xs = (i: number) => PAD_X + (i / Math.max(1, n)) * (W - 2 * PAD_X);
  const points = [
    { x: xs(0), y: evalToY(0), cp: 0 },
    ...analysis.map((a, i) => {
      const cp = pointCp(a);
      return { x: xs(i + 1), y: evalToY(cp), cp };
    }),
  ];
  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  function handleSeek(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = (e.clientX - rect.left) / rect.width;
    onSeek(Math.max(0, Math.min(n, Math.round(frac * n))));
  }

  return (
    <div className="rounded-2xl bg-card p-3">
      <div className="flex items-center justify-between mb-1.5">
        <p className="text-[#a3a3a3] text-xs">Evaluation</p>
        <p className="text-[#a3a3a3] text-[10px]">White advantage ↑</p>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="w-full h-20 cursor-pointer"
        onClick={handleSeek}
        role="img"
        aria-label="Evaluation graph — click to jump to a move"
      >
        {/* Zero line */}
        <line x1={PAD_X} y1={H / 2} x2={W - PAD_X} y2={H / 2} className="stroke-white/10" strokeWidth={1} />
        {/* Cursor */}
        <line
          x1={xs(cursor)}
          y1={0}
          x2={xs(cursor)}
          y2={H}
          className="stroke-white/40"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
        {/* Eval polyline */}
        <polyline
          points={polyline}
          fill="none"
          stroke="#5b8def"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
        {/* Mark the swings that lost the game */}
        {analysis.map((a, i) =>
          a.classification === "blunder" || a.classification === "mistake" ? (
            <circle
              key={a.moveId}
              cx={points[i + 1].x}
              cy={points[i + 1].y}
              r={3}
              fill={CLASSIFICATION_COLOR[a.classification]}
            />
          ) : null
        )}
      </svg>
    </div>
  );
}
