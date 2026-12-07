// Stands in for lib/net.ts in the itch.io build. Same functions, but the daily
// maze is built in the browser and runs are saved on this device.
import type {
  CommentResponse,
  FinishRequest,
  FinishResponse,
  InitResponse,
  Puzzle,
  RunResult,
  StartResponse,
} from '../../shared/api';
import {
  addDays,
  daysBetween,
  easternNow,
  weekdayOf,
} from '../../shared/dates';
import { replayMoves } from '../../shared/maze';
import { WEEKDAY_MODES } from '../../shared/modes';
import { buildPuzzle } from '../../shared/puzzle';
import { NIGHTFALL_MS, starsFor, type Outcome } from '../../shared/scoring';

/** Day 1 of the itch numbering. */
const LAUNCH_DAY = '2026-12-07';
/** A new maze each morning at this hour, US Eastern, like the Reddit posts. */
const NEW_DAY_HOUR_EASTERN = 7;

type Play = {
  startedAt: number;
  outcome?: Outcome;
  elapsedMs?: number;
  stars?: number;
  steps?: number;
};
type User = { streak: number; bestStreak: number; lastEscape?: string };

const load = (key: string): unknown => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
const save = (key: string, value: unknown): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked (private mode, some embeds): the run just is not kept.
  }
};

const isPlay = (value: unknown): value is Play =>
  typeof value === 'object' &&
  value !== null &&
  'startedAt' in value &&
  typeof value.startedAt === 'number';
const isUser = (value: unknown): value is User =>
  typeof value === 'object' &&
  value !== null &&
  'streak' in value &&
  typeof value.streak === 'number';

const playKey = (puzzle: Puzzle): string => `lbd:play:${puzzle.key}`;
const USER_KEY = 'lbd:user';

const readPlay = (puzzle: Puzzle): Play | null => {
  const value = load(playKey(puzzle));
  return isPlay(value) ? value : null;
};
const readUser = (): User => {
  const value = load(USER_KEY);
  return isUser(value) ? value : { streak: 0, bestStreak: 0 };
};

const todaysPuzzle = (): Puzzle => {
  const now = easternNow(new Date());
  const key = now.hour < NEW_DAY_HOUR_EASTERN ? addDays(now.key, -1) : now.key;
  const number = Math.max(1, daysBetween(LAUNCH_DAY, key) + 1);
  const modeId = WEEKDAY_MODES[weekdayOf(key)] ?? 'glow';
  return buildPuzzle(key, modeId, number, false);
};

let puzzle: Puzzle | null = null;
const current = (): Puzzle => {
  puzzle ??= todaysPuzzle();
  return puzzle;
};

const record = (
  p: Puzzle,
  play: Play,
  run: { outcome: Outcome; elapsedMs: number; steps: number }
): void => {
  save(playKey(p), {
    ...play,
    outcome: run.outcome,
    elapsedMs: Math.round(run.elapsedMs),
    stars: starsFor(run.elapsedMs, run.outcome),
    steps: run.steps,
  });
  const user = readUser();
  const streak =
    run.outcome === 'escaped'
      ? user.lastEscape === addDays(p.key, -1)
        ? user.streak + 1
        : 1
      : 0;
  save(USER_KEY, {
    streak,
    bestStreak: Math.max(user.bestStreak, streak),
    lastEscape: run.outcome === 'escaped' ? p.key : user.lastEscape,
  });
};

const resultFor = (p: Puzzle, play: Play): RunResult => ({
  outcome: play.outcome ?? 'night',
  elapsedMs: play.elapsedMs ?? NIGHTFALL_MS,
  stars: play.stars ?? 0,
  steps: play.steps ?? 0,
  shortest: p.shortest,
  players: 0,
  escaped: 0,
  starCounts: [0, 0, 0, 0],
  top: [],
  streak: readUser().streak,
  commented: true,
});

export const fetchInit = async (): Promise<InitResponse> => {
  const p = current();
  const base: InitResponse = {
    type: 'init',
    puzzle: p,
    username: null,
    status: 'new',
    elapsedMs: 0,
    result: null,
    players: 0,
    escaped: 0,
    postUrl: document.referrer || window.location.href,
    offline: true,
  };
  const play = readPlay(p);
  if (!play) return base;
  if (!play.outcome) {
    const elapsedMs = Date.now() - play.startedAt;
    if (elapsedMs < NIGHTFALL_MS)
      return { ...base, status: 'playing', elapsedMs };
    record(p, play, { outcome: 'night', elapsedMs: NIGHTFALL_MS, steps: 0 });
  }
  const done = readPlay(p);
  return { ...base, status: 'done', result: done ? resultFor(p, done) : null };
};

export const startRun = async (): Promise<StartResponse> => {
  const p = current();
  const play = readPlay(p);
  if (!play) {
    save(playKey(p), { startedAt: Date.now() });
    return { type: 'start', elapsedMs: 0 };
  }
  return { type: 'start', elapsedMs: Math.max(0, Date.now() - play.startedAt) };
};

export const finishRun = async (
  request: FinishRequest
): Promise<FinishResponse> => {
  const p = current();
  const play = readPlay(p) ?? {
    startedAt: Date.now() - request.clientElapsedMs,
  };
  if (play.outcome) return { type: 'finish', result: resultFor(p, play) };
  const replay = replayMoves(p.maze, request.moves);
  let outcome: Outcome =
    request.outcome === 'escaped' && replay.valid && replay.escaped
      ? 'escaped'
      : 'night';
  let elapsedMs = request.clientElapsedMs;
  if (elapsedMs >= NIGHTFALL_MS) outcome = 'night';
  if (outcome === 'night') elapsedMs = NIGHTFALL_MS;
  record(p, play, { outcome, elapsedMs, steps: replay.steps });
  const done = readPlay(p);
  return {
    type: 'finish',
    result: resultFor(p, done ?? { ...play, outcome, elapsedMs }),
  };
};

export const postComment = async (): Promise<CommentResponse> => {
  throw new Error('Score comments only work on Reddit.');
};
