"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Chess, Square } from "chess.js";
import { NavBar } from "@/components/nav/NavBar";
import { PillButton } from "@/components/ui/PillButton";
import { ChessBoard } from "@/components/board/ChessBoard";
import { BoardToolbar } from "@/components/board/BoardToolbar";
import { CapturedPieces } from "@/components/game/CapturedPieces";
import { MoveList } from "@/components/game/MoveList";
import { MoveHistoryNav } from "@/components/game/MoveHistoryNav";
import { Modal } from "@/components/ui/Modal";
import { MoveRow } from "@/hooks/useGameRealtime";
import { usePlyCursor } from "@/hooks/usePlyCursor";
import { useCapturedPieces } from "@/hooks/useCapturedPieces";
import { materialAdvantageFromFen } from "@/lib/chess/captured";
import { playSound } from "@/lib/sounds";
import { getBotMoveAsync, BotDifficulty } from "@/lib/chess/botEngine";
import { getGameStatus } from "@/lib/chess/engine";
import { TIME_CONTROL_PRESETS, TimeControl } from "@/lib/timeControl";
import { cn } from "@/lib/utils";
import { Bot, RotateCcw, Flag, Sparkles, RefreshCw, Undo2, LineChart } from "lucide-react";

type ColorChoice = "white" | "black" | "random";

const DIFFICULTIES: { id: BotDifficulty; name: string; elo: number; desc: string; color: string }[] = [
  { id: "easy", name: "Novice", elo: 800, desc: "Casual & beginner friendly", color: "text-emerald-400" },
  { id: "medium", name: "Intermediate", elo: 1400, desc: "Tactical & solid club player", color: "text-amber-400" },
  { id: "hard", name: "Advanced", elo: 1800, desc: "Positional & sharp calculation", color: "text-rose-400" },
  { id: "master", name: "Master", elo: 2200, desc: "Deep alpha-beta search", color: "text-purple-400" },
];

const TIME_CONTROLS: TimeControl[] = [
  { label: "Casual (∞)", minutes: 0, increment: 0 },
  ...TIME_CONTROL_PRESETS,
];

function formatClock(ms: number): string {
  const safe = Math.max(0, ms);
  const minutes = Math.floor(safe / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export default function PlayBotPage() {
  const router = useRouter();
  const [inGame, setInGame] = useState(false);
  const [difficulty, setDifficulty] = useState<BotDifficulty>("medium");
  const [colorChoice, setColorChoice] = useState<ColorChoice>("white");
  const [playerColor, setPlayerColor] = useState<"white" | "black">("white");
  const [boardFlipped, setBoardFlipped] = useState(false);
  const [selectedTC, setSelectedTC] = useState(TIME_CONTROLS[0]);

  // Game state
  const [chess] = useState(() => new Chess());
  const [fen, setFen] = useState("start");
  const [moves, setMoves] = useState<MoveRow[]>([]);
  const [isBotThinking, setIsBotThinking] = useState(false);
  const [gameOver, setGameOver] = useState<{
    result: string;
    reason: string;
    winner: "player" | "bot" | "draw";
  } | null>(null);
  // Dismissing the end modal must not "un-finish" the game: gameOver stays
  // set (clock frozen, board read-only) and only the dialog hides.
  const [showEndModal, setShowEndModal] = useState(false);

  // Persistence: the whole finished game is POSTed once (client DML on
  // games/moves is revoked). The token discards a save that resolves after
  // the user has already started the next game.
  const [savedGameId, setSavedGameId] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const gameStartedAtRef = useRef<Date>(new Date());
  const saveAttemptedRef = useRef(false);
  const gameTokenRef = useRef(0);

  // Clocks
  const [playerTimeMs, setPlayerTimeMs] = useState(0);
  const [botTimeMs, setBotTimeMs] = useState(0);

  // Clock snapshot before each ply, so undo rewinds time the same way it
  // rewinds the board — otherwise undo+replay could farm the increment.
  const clockHistoryRef = useRef<{ playerMs: number; botMs: number }[]>([]);

  const botTimerRef = useRef<NodeJS.Timeout | null>(null);
  // Bumped whenever a pending bot move must be discarded (new game, game end,
  // undo, unmount). The timer callback re-checks it after the engine's async
  // work so a stale job can never apply a move to a reset/finished position.
  const botJobRef = useRef(0);
  const history = usePlyCursor(moves.length);

  // Pieces each side has lost, derived from the move list — so undoing a move
  // or stepping back through history takes its capture back off the display.
  const captured = useCapturedPieces(moves, history.cursor);

  const startNewGame = useCallback(() => {
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    botJobRef.current += 1;
    chess.reset();
    setFen("start");
    setMoves([]);
    setGameOver(null);
    setShowEndModal(false);
    setIsBotThinking(false);
    gameTokenRef.current += 1;
    saveAttemptedRef.current = false;
    setSavedGameId(null);
    setSaveNote(null);
    gameStartedAtRef.current = new Date();
    clockHistoryRef.current = [];

    let chosenColor: "white" | "black" = "white";
    if (colorChoice === "random") {
      chosenColor = Math.random() < 0.5 ? "white" : "black";
    } else {
      chosenColor = colorChoice;
    }
    setPlayerColor(chosenColor);
    setBoardFlipped(false);

    const initialMs = selectedTC.minutes * 60 * 1000;
    setPlayerTimeMs(initialMs);
    setBotTimeMs(initialMs);

    setInGame(true);
  }, [chess, colorChoice, selectedTC]);

  const endGame = useCallback(
    (info: { result: string; reason: string; winner: "player" | "bot" | "draw" }) => {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      botJobRef.current += 1;
      setIsBotThinking(false);
      setGameOver(info);
      setShowEndModal(true);
      playSound("gameEnd");
    },
    []
  );

  // Handle clock countdown. Charges real elapsed time (not a fixed 1s per
  // tick) so a throttled background tab can't freeze a player's clock; the
  // interval restarts on every move to reset the tick boundary.
  useEffect(() => {
    if (!inGame || gameOver || selectedTC.minutes === 0) return;

    let lastTick = Date.now();
    const interval = setInterval(() => {
      const now = Date.now();
      const delta = now - lastTick;
      lastTick = now;

      const isPlayerTurn = (chess.turn() === "w" && playerColor === "white") ||
                           (chess.turn() === "b" && playerColor === "black");

      if (isPlayerTurn) {
        setPlayerTimeMs((prev) => Math.max(0, prev - delta));
      } else {
        setBotTimeMs((prev) => Math.max(0, prev - delta));
      }
    }, 250);

    return () => clearInterval(interval);
  }, [inGame, gameOver, selectedTC.minutes, chess, playerColor, fen]);

  // Detect a flag fall outside the state updaters: side effects (game-over
  // transition + sound) inside setState are unsafe and can fire twice under
  // StrictMode.
  useEffect(() => {
    if (!inGame || gameOver || selectedTC.minutes === 0) return;
    if (playerTimeMs <= 0) {
      endGame({
        result: playerColor === "white" ? "0-1" : "1-0",
        reason: "Time out",
        winner: "bot",
      });
    } else if (botTimeMs <= 0) {
      endGame({
        result: playerColor === "white" ? "1-0" : "0-1",
        reason: "Bot timed out",
        winner: "player",
      });
    }
  }, [playerTimeMs, botTimeMs, inGame, gameOver, selectedTC.minutes, playerColor, endGame]);

  // Hand the finished game to the server in one request: game row + moves.
  // Fires once per game (saveAttemptedRef) after the final render that sets
  // both gameOver and the last move, so `moves` is already complete here.
  useEffect(() => {
    if (!gameOver || saveAttemptedRef.current) return;
    saveAttemptedRef.current = true;
    const token = gameTokenRef.current;
    fetch("/api/games/bot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        difficulty,
        playerColor,
        timeControlMinutes: selectedTC.minutes,
        timeControlIncrement: selectedTC.increment,
        playerTimeMs: Math.round(playerTimeMs),
        botTimeMs: Math.round(botTimeMs),
        result: gameOver.result,
        resultReason: gameOver.reason,
        startedAt: gameStartedAtRef.current.toISOString(),
        moves: moves.map((m) => ({
          moveNumber: m.move_number,
          playerColor: m.player_color,
          san: m.san,
          from: m.from_square,
          to: m.to_square,
          fenAfter: m.fen_after,
          timeTakenMs: m.time_taken_ms ?? null,
        })),
      }),
    })
      .then(async (res) => {
        if (token !== gameTokenRef.current) return;
        if (res.status === 401) {
          setSaveNote("Sign in to save bot games to your history.");
          return;
        }
        if (!res.ok) {
          setSaveNote("Could not save this game to your history.");
          return;
        }
        const data = await res.json().catch(() => null);
        if (data?.gameId && token === gameTokenRef.current) setSavedGameId(data.gameId);
      })
      .catch(() => {
        if (token === gameTokenRef.current) {
          setSaveNote("Network problem — game not saved to history.");
        }
      });
  }, [gameOver, moves, difficulty, playerColor, selectedTC, playerTimeMs, botTimeMs]);

  const triggerBotMove = useCallback(async () => {
    setIsBotThinking(true);
    // Add realistic reaction time delay (300ms - 800ms)
    const delay = Math.floor(Math.random() * 400) + 350;
    const job = ++botJobRef.current;

    botTimerRef.current = setTimeout(async () => {
      try {
        const botMove = await getBotMoveAsync(chess.fen(), difficulty);
        if (job !== botJobRef.current) return; // game reset/ended while thinking
        if (!botMove) {
          setIsBotThinking(false);
          return;
        }

        const moveResult = chess.move({
          from: botMove.from,
          to: botMove.to,
          promotion: botMove.promotion,
        });

        if (moveResult) {
          // Snapshot pre-move clocks before charging the increment (see undo).
          clockHistoryRef.current.push({ playerMs: playerTimeMs, botMs: botTimeMs });
          if (selectedTC.increment > 0 && selectedTC.minutes > 0) {
            setBotTimeMs((prev) => prev + selectedTC.increment * 1000);
          }
          const newFen = chess.fen();
          setFen(newFen);

          const moveRow: MoveRow = {
            id: `bot-${Date.now()}`,
            game_id: "bot-game",
            move_number: moves.length + 1,
            player_color: playerColor === "white" ? "black" : "white",
            san: moveResult.san,
            fen_after: newFen,
            from_square: moveResult.from,
            to_square: moveResult.to,
            time_taken_ms: delay,
            created_at: new Date().toISOString(),
          };

          setMoves((prev) => [...prev, moveRow]);

          // Check for game status — endGame plays the game-over sound, so the
          // per-move sounds only run when the game continues.
          const status = getGameStatus(chess);
          if (status.over) {
            const isWinnerPlayer = (status.result === "1-0" && playerColor === "white") ||
                                  (status.result === "0-1" && playerColor === "black");
            endGame({
              result: status.result ?? "1/2-1/2",
              reason: status.reason ? status.reason.replace(/_/g, " ") : "Game over",
              winner: status.result === "1/2-1/2" ? "draw" : isWinnerPlayer ? "player" : "bot",
            });
          } else if (moveResult.san.includes("+")) {
            playSound("check");
          } else if (moveResult.san.includes("x")) {
            playSound("capture");
          } else {
            playSound("move");
          }
        }
      } catch (err) {
        console.error("Bot move calculation error:", err);
      } finally {
        // Only the current job may clear the flag — a stale one finishing
        // late must not hide that a newer bot move is still pending.
        if (job === botJobRef.current) setIsBotThinking(false);
      }
    }, delay);
  }, [chess, difficulty, moves.length, playerColor, endGame, selectedTC, playerTimeMs, botTimeMs]);

  // Cancel any pending bot job when the page unmounts mid-think.
  useEffect(() => {
    return () => {
      botJobRef.current += 1;
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
    };
  }, []);

  // Trigger bot's first move if bot is White
  useEffect(() => {
    if (!inGame || gameOver) return;

    const isBotTurn = (chess.turn() === "w" && playerColor === "black") ||
                      (chess.turn() === "b" && playerColor === "white");

    if (isBotTurn && !isBotThinking) {
      triggerBotMove();
    }
  }, [inGame, playerColor, fen, gameOver, chess, isBotThinking, triggerBotMove]);

  const handlePlayerMove = useCallback(
    (from: Square, to: Square, promotion?: string) => {
      if (gameOver || isBotThinking) return;

      const isPlayerTurn = (chess.turn() === "w" && playerColor === "white") ||
                           (chess.turn() === "b" && playerColor === "black");
      if (!isPlayerTurn) return;

      try {
        const moveResult = chess.move({ from, to, promotion });
        if (!moveResult) return;

        // Snapshot pre-move clocks before charging the increment (see undo).
        clockHistoryRef.current.push({ playerMs: playerTimeMs, botMs: botTimeMs });
        if (selectedTC.increment > 0 && selectedTC.minutes > 0) {
          setPlayerTimeMs((prev) => prev + selectedTC.increment * 1000);
        }

        const newFen = chess.fen();
        setFen(newFen);

        const moveRow: MoveRow = {
          id: `player-${Date.now()}`,
          game_id: "bot-game",
          move_number: moves.length + 1,
          player_color: playerColor,
          san: moveResult.san,
          fen_after: newFen,
          from_square: moveResult.from,
          to_square: moveResult.to,
          time_taken_ms: 0,
          created_at: new Date().toISOString(),
        };

        setMoves((prev) => [...prev, moveRow]);

        // Check game status first — endGame plays the game-over sound, so
        // per-move sounds only run when the game continues.
        const status = getGameStatus(chess);
        if (status.over) {
          const isWinnerPlayer = (status.result === "1-0" && playerColor === "white") ||
                                (status.result === "0-1" && playerColor === "black");
          endGame({
            result: status.result ?? "1/2-1/2",
            reason: status.reason ? status.reason.replace(/_/g, " ") : "Game over",
            winner: status.result === "1/2-1/2" ? "draw" : isWinnerPlayer ? "player" : "bot",
          });
        } else if (moveResult.san.includes("+")) {
          playSound("check");
        } else if (moveResult.san.includes("x")) {
          playSound("capture");
        } else {
          playSound("move");
        }
      } catch {
        // Invalid move
      }
    },
    [gameOver, isBotThinking, chess, playerColor, moves.length, endGame, selectedTC, playerTimeMs, botTimeMs],
  );

  const handleResign = () => {
    if (gameOver) return;
    endGame({
      result: playerColor === "white" ? "0-1" : "1-0",
      reason: "Resignation",
      winner: "bot",
    });
  };

  const handleUndo = () => {
    if (gameOver || isBotThinking || moves.length === 0) return;
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    botJobRef.current += 1;

    // If it's player's turn, undo bot's move and player's previous move (2 plies)
    // If it's bot's turn, undo player's move (1 ply)
    const isPlayerTurn = (chess.turn() === "w" && playerColor === "white") ||
                         (chess.turn() === "b" && playerColor === "black");
    
    const pliesToUndo = isPlayerTurn ? Math.min(2, moves.length) : 1;
    for (let i = 0; i < pliesToUndo; i++) {
      chess.undo();
    }

    // Rewind the clocks to the snapshot taken before the first undone ply —
    // without this, undo + replay would let a player keep banking increments.
    const snapshots = clockHistoryRef.current;
    const snapshotCount = Math.min(pliesToUndo, snapshots.length);
    if (snapshotCount > 0) {
      const popped = snapshots.splice(snapshots.length - snapshotCount, snapshotCount);
      setPlayerTimeMs(popped[0].playerMs);
      setBotTimeMs(popped[0].botMs);
    }

    setFen(chess.fen());
    setMoves((prev) => prev.slice(0, prev.length - pliesToUndo));
    setIsBotThinking(false);
  };

  const activeBotMeta = DIFFICULTIES.find((d) => d.id === difficulty) ?? DIFFICULTIES[1];
  const isPlayerTurn = (chess.turn() === "w" && playerColor === "white") ||
                       (chess.turn() === "b" && playerColor === "black");
  const playerSide = playerColor === "white" ? "w" : "b";
  const botSide = playerSide === "w" ? "b" : "w";
  const inCheckNow = inGame && !gameOver && chess.inCheck();
  const playerInCheck = inCheckNow && isPlayerTurn;
  const botInCheck = inCheckNow && !isPlayerTurn;

  // Position being displayed: the live game, or an earlier ply while the
  // player is browsing history (view-only; game state is untouched).
  const viewedMove = history.cursor > 0 ? (moves[history.cursor - 1] ?? null) : null;
  const viewFen = history.atLatest ? fen : viewedMove?.fen_after ?? "start";
  const lastMove = useMemo(() => {
    if (viewedMove) {
      return {
        from: viewedMove.from_square as Square,
        to: viewedMove.to_square as Square,
      };
    }
    return null;
  }, [viewedMove]);
  const material = useMemo(() => materialAdvantageFromFen(viewFen), [viewFen]);
  const boardOrientation = boardFlipped
    ? playerColor === "white"
      ? "black"
      : "white"
    : playerColor;

  return (
    <div className="min-h-screen bg-page">
      <NavBar />

      {!inGame ? (
        // Setup Screen
        <div className="flex justify-center px-4 py-10">
          <div className="w-full max-w-md rounded-[26px] bg-card p-5 sm:p-8 shadow-2xl">
            <div className="flex items-center gap-3 mb-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#f5a524]/20 text-[#f5a524]">
                <Bot className="h-6 w-6" />
              </div>
              <h1 className="text-3xl font-bold lowercase text-white">play vs bot</h1>
            </div>
            <p className="text-[#a3a3a3] text-sm mb-6">
              Test your skills against an instant AI chess opponent.
            </p>

            {/* Difficulty */}
            <p className="text-[#a3a3a3] text-sm mb-2 font-medium">Difficulty Level</p>
            <div className="grid grid-cols-2 gap-2.5 mb-6">
              {DIFFICULTIES.map((d) => (
                <button
                  key={d.id}
                  onClick={() => setDifficulty(d.id)}
                  className={cn(
                    "min-w-0 flex flex-col items-start p-3 rounded-2xl border text-left transition-all",
                    difficulty === d.id
                      ? "bg-[#1f1f1f] border-white/40 shadow-md"
                      : "bg-card-alt border-transparent text-[#a3a3a3] hover:bg-[#181818]"
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5 flex-wrap w-full mb-1">
                    <span className="font-semibold text-sm text-white">{d.name}</span>
                    <span className={cn("text-xs font-mono font-bold shrink-0", d.color)}>~{d.elo}</span>
                  </div>
                  <span className="text-xs text-[#a3a3a3] leading-snug">{d.desc}</span>
                </button>
              ))}
            </div>

            {/* Side Selection */}
            <p className="text-[#a3a3a3] text-sm mb-2 font-medium">Play As</p>
            <div className="grid grid-cols-3 gap-2 mb-6">
              <button
                onClick={() => setColorChoice("white")}
                className={cn(
                  "px-2 py-2.5 rounded-2xl text-xs sm:text-sm font-medium flex items-center justify-center gap-1 sm:gap-2 transition-colors",
                  colorChoice === "white"
                    ? "bg-white text-[#0a0a0a]"
                    : "bg-card-alt text-[#a3a3a3] hover:bg-[#1a1a1a]"
                )}
              >
                <span className="text-base sm:text-lg">⚪</span> White
              </button>
              <button
                onClick={() => setColorChoice("black")}
                className={cn(
                  "px-2 py-2.5 rounded-2xl text-xs sm:text-sm font-medium flex items-center justify-center gap-1 sm:gap-2 transition-colors",
                  colorChoice === "black"
                    ? "bg-white text-[#0a0a0a]"
                    : "bg-card-alt text-[#a3a3a3] hover:bg-[#1a1a1a]"
                )}
              >
                <span className="text-base sm:text-lg">⚫</span> Black
              </button>
              <button
                onClick={() => setColorChoice("random")}
                className={cn(
                  "px-2 py-2.5 rounded-2xl text-xs sm:text-sm font-medium flex items-center justify-center gap-1 sm:gap-2 transition-colors",
                  colorChoice === "random"
                    ? "bg-white text-[#0a0a0a]"
                    : "bg-card-alt text-[#a3a3a3] hover:bg-[#1a1a1a]"
                )}
              >
                <span className="text-base sm:text-lg">🎲</span> Random
              </button>
            </div>

            {/* Time Control */}
            <p className="text-[#a3a3a3] text-sm mb-2 font-medium">Time Control</p>
            <div className="grid grid-cols-2 gap-2 mb-8">
              {TIME_CONTROLS.map((tc) => (
                <button
                  key={tc.label}
                  onClick={() => setSelectedTC(tc)}
                  className={cn(
                    "rounded-2xl py-3 text-sm font-medium transition-colors",
                    selectedTC.label === tc.label
                      ? "bg-white text-[#0a0a0a]"
                      : "bg-card-alt text-[#a3a3a3] hover:bg-[#1a1a1a]"
                  )}
                >
                  {tc.label}
                </button>
              ))}
            </div>

            <PillButton variant="primary" className="w-full" onClick={startNewGame}>
              Start Match
            </PillButton>
          </div>
        </div>
      ) : (
        // Active Game Screen
        <div className="flex flex-col lg:flex-row items-start justify-center gap-6 px-4 py-5 md:py-8 max-w-6xl mx-auto">
          {/* Chess Board Area */}
          <div className="flex flex-col items-center w-full lg:w-auto">
            {(() => {
              const playerBar = (marginClass: string) => (
                <div className={`w-full max-w-[560px] flex items-center justify-between bg-card rounded-2xl px-4 py-2.5 ${marginClass}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">You</span>
                    <span className="text-xs text-[#a3a3a3]">({playerColor})</span>
                    {playerInCheck && (
                      <span className="text-[11px] font-semibold bg-[#ef4444]/20 text-[#ef4444] px-2 py-0.5 rounded-full">
                        Check
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <CapturedPieces pieces={captured[playerSide]} advantage={material[playerSide]} />
                    {isPlayerTurn && !gameOver && (
                      <span className="text-xs bg-[#22c55e]/20 text-[#22c55e] px-2.5 py-0.5 rounded-full font-medium">
                        Your turn
                      </span>
                    )}
                    {selectedTC.minutes > 0 && (
                      <span
                        className={cn(
                          "rounded-xl px-2.5 py-1 text-base font-bold tabular-nums",
                          isPlayerTurn && !gameOver
                            ? "bg-white text-[#0a0a0a]"
                            : "bg-card-alt text-[#a3a3a3]",
                          playerTimeMs < 10000 && isPlayerTurn && !gameOver && "text-[#ef4444]"
                        )}
                      >
                        {formatClock(playerTimeMs)}
                      </span>
                    )}
                  </div>
                </div>
              );
              const botBar = (marginClass: string) => (
                <div className={`w-full max-w-[560px] flex items-center justify-between bg-card rounded-2xl px-4 py-2.5 ${marginClass}`}>
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-xl bg-[#f5a524]/20 flex items-center justify-center text-[#f5a524]">
                      <Bot className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">Bot ({activeBotMeta.name})</span>
                        <span className={cn("text-xs font-mono font-bold", activeBotMeta.color)}>
                          {activeBotMeta.elo}
                        </span>
                        {botInCheck && (
                          <span className="text-[11px] font-semibold bg-[#ef4444]/20 text-[#ef4444] px-2 py-0.5 rounded-full">
                            Check
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#a3a3a3]">
                        {playerColor === "white" ? "Black" : "White"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <CapturedPieces pieces={captured[botSide]} advantage={material[botSide]} />
                    {isBotThinking && (
                      <div className="flex items-center gap-2 bg-[#1a1a1a] px-3 py-1 rounded-full text-xs text-[#f5a524] animate-pulse">
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Thinking…</span>
                      </div>
                    )}
                    {selectedTC.minutes > 0 && (
                      <span
                        className={cn(
                          "rounded-xl px-2.5 py-1 text-base font-bold tabular-nums",
                          !isPlayerTurn && !gameOver
                            ? "bg-white text-[#0a0a0a]"
                            : "bg-card-alt text-[#a3a3a3]",
                          botTimeMs < 10000 && !isPlayerTurn && !gameOver && "text-[#ef4444]"
                        )}
                      >
                        {formatClock(botTimeMs)}
                      </span>
                    )}
                  </div>
                </div>
              );

              return (
                <>
                  {boardFlipped ? playerBar("mb-3") : botBar("mb-3")}
                  <ChessBoard
                    fen={viewFen === "start" ? "start" : viewFen}
                    onMove={handlePlayerMove}
                    orientation={boardOrientation}
                    interactive={
                      inGame && history.atLatest && isPlayerTurn && !gameOver && !isBotThinking
                    }
                    lastMove={lastMove}
                  />
                  {boardFlipped ? botBar("mt-3") : playerBar("mt-3")}
                </>
              );
            })()}

            <BoardToolbar
              flipped={boardFlipped}
              onFlip={() => setBoardFlipped((f) => !f)}
              className="mt-2"
            />
          </div>

          {/* Sidebar Controls */}
          <div className="w-full max-w-sm flex flex-col gap-3">
            {/* Move List */}
            <MoveList moves={moves} cursor={history.cursor} onSelect={history.goTo} />

            {moves.length > 0 && (
              <MoveHistoryNav
                cursor={history.cursor}
                count={moves.length}
                onGoTo={history.goTo}
                onStep={history.step}
              />
            )}

            {/* In-Game Action Buttons */}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handleUndo}
                disabled={isBotThinking || moves.length === 0 || !!gameOver}
                className="flex items-center justify-center gap-2 rounded-2xl bg-card py-3 text-sm font-medium text-white hover:bg-[#181818] dark:hover:bg-[#242424] disabled:opacity-40 transition-colors"
              >
                <Undo2 className="h-4 w-4" />
                Undo Move
              </button>

              <button
                onClick={handleResign}
                disabled={!!gameOver}
                className="flex items-center justify-center gap-2 rounded-2xl bg-card py-3 text-sm font-medium text-[#ef4444] hover:bg-[#181818] dark:hover:bg-[#242424] disabled:opacity-40 transition-colors"
              >
                <Flag className="h-4 w-4" />
                Resign
              </button>
            </div>

            {gameOver && !showEndModal && (
              <button
                onClick={startNewGame}
                className="flex items-center justify-center gap-2 rounded-2xl bg-white py-3 text-sm font-semibold text-[#0a0a0a] hover:brightness-95 transition"
              >
                <RefreshCw className="h-4 w-4" />
                Play Again
              </button>
            )}

            <button
              onClick={() => {
                setInGame(false);
                setGameOver(null);
                setShowEndModal(false);
              }}
              className="flex items-center justify-center gap-2 rounded-2xl bg-card-alt py-3 text-sm font-medium text-[#a3a3a3] hover:text-white hover:bg-[#1a1a1a] dark:hover:bg-[#242424] transition-colors"
            >
              <RotateCcw className="h-4 w-4" />
              Change Settings / New Match
            </button>

            {savedGameId && gameOver && (
              <button
                onClick={() => router.push(`/analysis/${savedGameId}`)}
                className="flex items-center justify-center gap-2 rounded-2xl bg-card py-3 text-sm font-medium text-[#5b8def] hover:bg-[#181818] dark:hover:bg-[#242424] transition-colors"
              >
                <LineChart className="h-4 w-4" />
                Analyze game
              </button>
            )}
          </div>
        </div>
      )}

      {/* Game Over Modal */}
      {gameOver && showEndModal && (
        <Modal open={true} onClose={() => setShowEndModal(false)}>
          <div className="text-center">
            <h2 className="text-3xl font-bold text-white lowercase mb-2">
              {gameOver.winner === "player"
                ? "You won!"
                : gameOver.winner === "bot"
                ? "Bot won!"
                : "Draw"}
            </h2>
            <p className="text-[#a3a3a3] mb-6 capitalize">{gameOver.reason}</p>
            <div className="flex flex-col gap-3">
              <PillButton variant="primary" className="w-full" onClick={startNewGame}>
                <div className="flex items-center justify-center gap-2">
                  <RefreshCw className="h-4 w-4" />
                  Play Again
                </div>
              </PillButton>
              <PillButton
                variant="secondary"
                className="w-full"
                onClick={() => {
                  setInGame(false);
                  setGameOver(null);
                  setShowEndModal(false);
                }}
              >
                Change Difficulty / Settings
              </PillButton>
              {savedGameId ? (
                <button
                  type="button"
                  onClick={() => router.push(`/analysis/${savedGameId}`)}
                  className="mx-auto text-xs text-[#a3a3a3] underline underline-offset-2 hover:text-white transition-colors"
                >
                  Analyze game
                </button>
              ) : saveNote ? (
                <p className="text-xs text-[#a3a3a3]">{saveNote}</p>
              ) : null}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
