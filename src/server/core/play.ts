import { redis } from '@devvit/web/server';
import type {
  BoardEntry,
  FinishRequest,
  Puzzle,
  RunResult,
} from '../../shared/api';
import { addDays, isDateKey } from '../../shared/dates';
import { replayMoves } from '../../shared/maze';
import { NIGHTFALL_MS, starsFor, type Outcome } from '../../shared/scoring';
import { keys } from './puzzles';

const MAX_MOVES = 4000;
/** Client and server clocks may disagree by network latency; trust the client within this window. */
const LATENCY_ALLOWANCE_MS = 4000;

type PlayRecord = {
  startedAt: number;
  outcome: Outcome | null;
  elapsedMs: number;
  stars: number;
  steps: number;
  commented: boolean;
};

const readPlay = async (
  puzzleKey: string,
  userId: string
): Promise<PlayRecord | null> => {
  const raw = await redis.hGetAll(keys.play(puzzleKey, userId));
  if (!raw.startedAt) return null;
  const outcome =
    raw.outcome === 'escaped' || raw.outcome === 'night' ? raw.outcome : null;
  return {
    startedAt: Number(raw.startedAt),
    outcome,
    elapsedMs: Number(raw.elapsedMs ?? 0),
    stars: Number(raw.stars ?? 0),
    steps: Number(raw.steps ?? 0),
    commented: raw.commented === '1',
  };
};

export type PlayState =
  | { status: 'new' }
  | { status: 'playing'; elapsedMs: number }
  | { status: 'done'; result: RunResult };

export const getPlayState = async (
  puzzle: Puzzle,
  userId: string,
  username: string
): Promise<PlayState> => {
  const play = await readPlay(puzzle.key, userId);
  if (!play) return { status: 'new' };
  if (!play.outcome) {
    const elapsedMs = Date.now() - play.startedAt;
    if (elapsedMs < NIGHTFALL_MS) return { status: 'playing', elapsedMs };
    // They left and the sun set without them.
    await recordResult(puzzle, userId, username, {
      outcome: 'night',
      elapsedMs: NIGHTFALL_MS,
      steps: 0,
    });
  }
  return {
    status: 'done',
    result: await buildResult(puzzle, userId, username),
  };
};

/** Starts the clock once. Calling again just reports how long it has been running. */
export const startPlay = async (
  puzzleKey: string,
  userId: string
): Promise<number> => {
  const playKey = keys.play(puzzleKey, userId);
  const created = await redis.hSetNX(
    playKey,
    'startedAt',
    Date.now().toString()
  );
  if (created) {
    await redis.hIncrBy(keys.stats(puzzleKey), 'players', 1);
    return 0;
  }
  const startedAt = Number(await redis.hGet(playKey, 'startedAt'));
  return Math.max(0, Date.now() - startedAt);
};

export type FinishError = { error: string };

export const finishPlay = async (
  puzzle: Puzzle,
  userId: string,
  username: string,
  request: FinishRequest
): Promise<RunResult | FinishError> => {
  const play = await readPlay(puzzle.key, userId);
  if (!play) return { error: 'This run was never started.' };
  if (play.outcome) return await buildResult(puzzle, userId, username);

  const serverElapsed = Date.now() - play.startedAt;
  if (typeof request.moves !== 'string' || request.moves.length > MAX_MOVES) {
    return { error: 'Move log is missing or too long.' };
  }
  const replay = replayMoves(puzzle.maze, request.moves);
  if (!replay.valid) return { error: 'That path goes through a wall.' };

  let outcome: Outcome =
    request.outcome === 'escaped' && replay.escaped ? 'escaped' : 'night';
  if (request.outcome === 'escaped' && !replay.escaped)
    return { error: 'That path never leaves the maze.' };

  const clientElapsed = Number.isFinite(request.clientElapsedMs)
    ? request.clientElapsedMs
    : serverElapsed;
  let elapsedMs = Math.min(
    serverElapsed,
    Math.max(clientElapsed, serverElapsed - LATENCY_ALLOWANCE_MS)
  );
  // Nobody walks faster than about 12 cells a second.
  elapsedMs = Math.max(elapsedMs, replay.steps * 80);
  if (elapsedMs >= NIGHTFALL_MS) outcome = 'night';
  if (outcome === 'night') elapsedMs = NIGHTFALL_MS;

  await recordResult(puzzle, userId, username, {
    outcome,
    elapsedMs,
    steps: replay.steps,
  });
  return await buildResult(puzzle, userId, username);
};

const recordResult = async (
  puzzle: Puzzle,
  userId: string,
  username: string,
  run: { outcome: Outcome; elapsedMs: number; steps: number }
): Promise<void> => {
  const stars = starsFor(run.elapsedMs, run.outcome);
  await redis.hSet(keys.play(puzzle.key, userId), {
    outcome: run.outcome,
    elapsedMs: Math.round(run.elapsedMs).toString(),
    stars: stars.toString(),
    steps: run.steps.toString(),
  });
  await redis.hIncrBy(keys.stats(puzzle.key), `stars${stars}`, 1);
  if (run.outcome === 'escaped') {
    await redis.zAdd(keys.board(puzzle.key), {
      member: username,
      score: Math.round(run.elapsedMs),
    });
  }
  if (!puzzle.isTest && isDateKey(puzzle.key))
    await updateStreak(puzzle.key, userId, run.outcome);
};

const updateStreak = async (
  puzzleKey: string,
  userId: string,
  outcome: Outcome
): Promise<void> => {
  const userKey = keys.user(userId);
  const user = await redis.hGetAll(userKey);
  const previous = Number(user.streak ?? 0);
  let streak = 0;
  if (outcome === 'escaped') {
    streak = user.lastEscape === addDays(puzzleKey, -1) ? previous + 1 : 1;
  }
  const best = Math.max(Number(user.bestStreak ?? 0), streak);
  await redis.hSet(userKey, {
    streak: streak.toString(),
    bestStreak: best.toString(),
    lastPlayed: puzzleKey,
    ...(outcome === 'escaped' ? { lastEscape: puzzleKey } : {}),
  });
};

export const getStats = async (
  puzzleKey: string
): Promise<{ players: number; escaped: number }> => {
  const [stats, escaped] = await Promise.all([
    redis.hGetAll(keys.stats(puzzleKey)),
    redis.zCard(keys.board(puzzleKey)),
  ]);
  return { players: Number(stats.players ?? 0), escaped };
};

const buildResult = async (
  puzzle: Puzzle,
  userId: string,
  username: string
): Promise<RunResult> => {
  const [play, stats, escaped, topRaw, rankRaw, user] = await Promise.all([
    readPlay(puzzle.key, userId),
    redis.hGetAll(keys.stats(puzzle.key)),
    redis.zCard(keys.board(puzzle.key)),
    redis.zRange(keys.board(puzzle.key), 0, 4, { by: 'rank' }),
    redis.zRank(keys.board(puzzle.key), username),
    redis.hGetAll(keys.user(userId)),
  ]);
  const top: BoardEntry[] = topRaw.map((entry) => ({
    username: entry.member,
    elapsedMs: entry.score,
  }));
  const outcome: Outcome = play?.outcome ?? 'night';
  const result: RunResult = {
    outcome,
    elapsedMs: play?.elapsedMs ?? NIGHTFALL_MS,
    stars: play?.stars ?? 0,
    steps: play?.steps ?? 0,
    shortest: puzzle.shortest,
    players: Number(stats.players ?? 0),
    escaped,
    starCounts: [
      Number(stats.stars0 ?? 0),
      Number(stats.stars1 ?? 0),
      Number(stats.stars2 ?? 0),
      Number(stats.stars3 ?? 0),
    ],
    top,
    streak: Number(user.streak ?? 0),
    commented: play?.commented ?? false,
  };
  if (outcome === 'escaped' && rankRaw !== undefined) result.rank = rankRaw + 1;
  return result;
};

export const markCommented = async (
  puzzleKey: string,
  userId: string
): Promise<boolean> => {
  const first = await redis.hSetNX(
    keys.play(puzzleKey, userId),
    'commented',
    '1'
  );
  return first === 1;
};
