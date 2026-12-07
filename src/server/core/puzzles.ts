import { reddit, redis } from '@devvit/web/server';
import { isT1, type T1, type T3 } from '@devvit/web/shared';
import { puzzleTitle, type Puzzle } from '../../shared/api';
import { buildPuzzle } from '../../shared/puzzle';
import { daysBetween, easternNow, weekdayOf } from '../../shared/dates';
import { MODES, WEEKDAY_MODES, type ModeId } from '../../shared/modes';

/** Daily puzzles go up at this hour, US Eastern. */
export const POST_HOUR_EASTERN = 7;

export const keys = {
  puzzle: (puzzleKey: string) => `puzzle:${puzzleKey}`,
  dailyPost: (puzzleKey: string) => `daily-post:${puzzleKey}`,
  postLock: (puzzleKey: string) => `daily-post-lock:${puzzleKey}`,
  postPuzzle: (postId: string) => `post-puzzle:${postId}`,
  scoreThread: (postId: string) => `score-thread:${postId}`,
  scoreThreadLock: (postId: string) => `score-thread-lock:${postId}`,
  firstDay: 'meta:first-day',
  play: (puzzleKey: string, userId: string) => `play:${puzzleKey}:${userId}`,
  board: (puzzleKey: string) => `board:${puzzleKey}`,
  stats: (puzzleKey: string) => `stats:${puzzleKey}`,
  user: (userId: string) => `user:${userId}`,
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
  try {
    await ensureScoreThread(post.id);
  } catch (error) {
    // The comment route creates it later if this fails.
    console.error('score thread failed', error);
  }
  return post.id;
};

export const SCORE_THREAD_TEXT =
  'Made it out of the maze (or got caught by the sunset)? Share your result as a reply to this comment so the main thread stays free for discussion.';

/**
 * One app-owned, stickied comment per game post. Score-only comments from
 * players are posted as replies to it, as Reddit's game score guidance asks.
 * Returns null if another request is creating it right now.
 */
export const ensureScoreThread = async (postId: T3): Promise<T1 | null> => {
  const existing = await redis.get(keys.scoreThread(postId));
  if (existing && isT1(existing)) return existing;

  const lockKey = keys.scoreThreadLock(postId);
  const lockCount = await redis.incrBy(lockKey, 1);
  await redis.expire(lockKey, 60);
  if (lockCount > 1) return null;

  try {
    const comment = await reddit.submitComment({
      id: postId,
      text: SCORE_THREAD_TEXT,
      runAs: 'APP',
    });
    try {
      // Distinguish and sticky it to the top of the thread.
      await comment.distinguish(true);
    } catch (error) {
      console.error('could not sticky the score thread', error);
    }
    await redis.set(keys.scoreThread(postId), comment.id);
    return comment.id;
  } finally {
    await redis.del(lockKey);
  }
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

/** Removes stored references to a deleted post. */
export const cleanupDeletedPost = async (postId: string): Promise<void> => {
  await Promise.all([
    redis.del(keys.postPuzzle(postId)),
    redis.del(keys.scoreThread(postId)),
    redis.del(keys.scoreThreadLock(postId)),
  ]);
};

/** Clears the cached score-thread ID if that comment was deleted. */
export const cleanupDeletedComment = async (
  postId: string,
  commentId: string
): Promise<void> => {
  const threadKey = keys.scoreThread(postId);
  const existing = await redis.get(threadKey);
  if (existing === commentId) {
    await redis.del(threadKey);
  }
};

export const removePostMetadata = async (postId: string): Promise<void> => {
  await redis.del(keys.postPuzzle(postId), keys.scoreThread(postId));
};

export const removeScoreThreadIfMatch = async (
  postId: string,
  commentId: string
): Promise<void> => {
  const current = await redis.get(keys.scoreThread(postId));
  if (current === commentId) await redis.del(keys.scoreThread(postId));
};
