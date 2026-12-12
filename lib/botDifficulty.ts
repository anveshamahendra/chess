// Vs-bot games store the difficulty id on games.bot_difficulty; these labels
// keep the display name in one place (dashboard, analysis, API validation).
export const BOT_DIFFICULTY_IDS = ["easy", "medium", "hard", "master"] as const;

export type BotDifficultyId = (typeof BOT_DIFFICULTY_IDS)[number];

export const BOT_DIFFICULTY_NAMES: Record<BotDifficultyId, string> = {
  easy: "Novice",
  medium: "Intermediate",
  hard: "Advanced",
  master: "Master",
};

export function botDisplayName(difficulty: string | null): string | null {
  if (!difficulty || !(difficulty in BOT_DIFFICULTY_NAMES)) return null;
  return `Bot (${BOT_DIFFICULTY_NAMES[difficulty as BotDifficultyId]})`;
}
