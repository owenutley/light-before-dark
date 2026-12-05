import { reddit, redis } from '@devvit/web/server';
import { puzzleTitle, type Puzzle } from '../../shared/api';
import {
  daysBetween,
  easternNow,
  formatDateLabel,
  weekdayOf,
} from '../../shared/dates';
import { generateMaze } from '../../shared/maze';
import { MODES, WEEKDAY_MODES, type ModeId } from '../../shared/modes';

/** Daily puzzles go up at this hour, US Eastern. */
export const POST_HOUR_EASTERN = 7;

export const keys = {
  puzzle: (puzzleKey: string) => `puzzle:${puzzleKey}`,
  dailyPost: (puzzleKey: string) => `daily-post:${puzzleKey}`,
  postLock: (puzzleKey: string) => `daily-post-lock:${puzzleKey}`,
  postPuzzle: (postId: string) => `post-puzzle:${postId}`,
  firstDay: 'meta:first-day',
  play: (puzzleKey: string, userId: string) => `play:${puzzleKey}:${userId}`,
  board: (puzzleKey: string) => `board:${puzzleKey}`,
  stats: (puzzleKey: string) => `stats:${puzzleKey}`,
  user: (userId: string) => `user:${userId}`,
};

export const buildPuzzle = (
  puzzleKey: string,
  modeId: ModeId,
  number: number,
  isTest: boolean
): Puzzle => {
  const mode = MODES[modeId];
  const generated = generateMaze({
    seed: `lbd:${puzzleKey}:${modeId}`,
    size: mode.size,
    braid: mode.braid,
  });
  return {
    key: puzzleKey,
    number,
    dateLabel: isTest ? 'Test puzzle' : formatDateLabel(puzzleKey),
    modeId,
    maze: generated.maze,
    shortest: generated.shortest,
    catHome: generated.catHome,
    isTest,
  };
};

export const loadPuzzle = async (puzzleKey: string): Promise<Puzzle | null> => {
  const raw = await redis.get(keys.puzzle(puzzleKey));
  if (!raw) return null;
  const parsed: Puzzle = JSON.parse(raw);
  return parsed;
};

const savePuzzle = async (puzzle: Puzzle): Promise<void> => {
  await redis.set(keys.puzzle(puzzle.key), JSON.stringify(puzzle));
};

const submitPuzzlePost = async (puzzle: Puzzle): Promise<string> => {
  const mode = MODES[puzzle.modeId];
  const post = await reddit.submitCustomPost({
    title: `${puzzleTitle(puzzle)} - ${mode.tagline} Escape before sunset.`,
    postData: { puzzleKey: puzzle.key },
    textFallback: {
      text: `Light Before Dark: a daily maze. You are a mouse in the middle of a dark maze. Get out before the sun sets. Today: ${mode.name}.`,
    },
  });
  await redis.set(keys.postPuzzle(post.id), puzzle.key);
  return post.id;
};

export type DailyPostResult =
  | { status: 'posted'; postId: string; puzzle: Puzzle }
  | { status: 'exists'; postId: string }
  | { status: 'too-early'; hour: number }
  | { status: 'busy' };

/**
 * Posts today's puzzle once. Safe to call repeatedly: the scheduler runs it
 * twice a day so the post lands at 7 AM Eastern whether or not it is daylight
 * saving time, and only the first call that finds no post creates one.
 */
export const postDailyPuzzle = async (opts: {
  now: Date;
  respectHour: boolean;
}): Promise<DailyPostResult> => {
  const eastern = easternNow(opts.now);
  if (opts.respectHour && eastern.hour < POST_HOUR_EASTERN) {
    return { status: 'too-early', hour: eastern.hour };
  }
  const puzzleKey = eastern.key;
  const existing = await redis.get(keys.dailyPost(puzzleKey));
  if (existing) return { status: 'exists', postId: existing };

  // Only the first caller gets 1 back, so two overlapping runs cannot double post.
  const lockCount = await redis.incrBy(keys.postLock(puzzleKey), 1);
  await redis.expire(keys.postLock(puzzleKey), 120);
  if (lockCount > 1) return { status: 'busy' };

  let firstDay = await redis.get(keys.firstDay);
  if (!firstDay) {
    firstDay = puzzleKey;
    await redis.set(keys.firstDay, firstDay);
  }
  const number = Math.max(1, daysBetween(firstDay, puzzleKey) + 1);
  const modeId = WEEKDAY_MODES[weekdayOf(puzzleKey)] ?? 'glow';
  const puzzle = buildPuzzle(puzzleKey, modeId, number, false);
  await savePuzzle(puzzle);
  const postId = await submitPuzzlePost(puzzle);
  await redis.set(keys.dailyPost(puzzleKey), postId);
  return { status: 'posted', postId, puzzle };
};

/** For mods: post any mode right now, with its own leaderboard, to try it out. */
export const postTestPuzzle = async (modeId: ModeId): Promise<string> => {
  const puzzleKey = `test-${Date.now().toString(36)}`;
  const puzzle = buildPuzzle(puzzleKey, modeId, 0, true);
  await savePuzzle(puzzle);
  return await submitPuzzlePost(puzzle);
};

export const puzzleKeyForPost = async (
  postId: string,
  postData: unknown
): Promise<string | null> => {
  if (postData && typeof postData === 'object' && 'puzzleKey' in postData) {
    const value = postData.puzzleKey;
    if (typeof value === 'string') return value;
  }
  return (await redis.get(keys.postPuzzle(postId))) ?? null;
};
