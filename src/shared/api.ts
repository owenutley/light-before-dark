import type { Cell, Maze } from './maze.ts';
import { MODES, type ModeId } from './modes.ts';
import { formatTime, sunPhrase, type Outcome } from './scoring.ts';

export type Puzzle = {
  /** 'YYYY-MM-DD' for daily puzzles, 'test-...' for mod test posts. */
  key: string;
  /** Day number since launch. 0 for test puzzles. */
  number: number;
  dateLabel: string;
  modeId: ModeId;
  maze: Maze;
  shortest: number;
  catHome: Cell;
  isTest: boolean;
};

export type BoardEntry = { username: string; elapsedMs: number };

export type RunResult = {
  outcome: Outcome;
  elapsedMs: number;
  stars: number;
  steps: number;
  shortest: number;
  /** 1-based place among everyone who escaped. Undefined for guests or nightfall. */
  rank?: number;
  players: number;
  escaped: number;
  /** Count of results with 0, 1, 2 and 3 stars. */
  starCounts: [number, number, number, number];
  top: BoardEntry[];
  streak: number;
  commented: boolean;
};

export type PlayStatus = 'guest' | 'new' | 'playing' | 'done';

export type InitResponse = {
  type: 'init';
  puzzle: Puzzle;
  username: string | null;
  status: PlayStatus;
  /** For 'playing': how long the sun has already been setting. */
  elapsedMs: number;
  result: RunResult | null;
  /** How many people have played today, for the splash screen. */
  players: number;
  escaped: number;
  /** Fastest escape time today in ms, if anyone has escaped. */
  fastestMs?: number | null;
  /** Link to this post, for the copy-to-clipboard fallback when sharing. */
  postUrl: string;
  /** Standalone build (itch.io): no Reddit, so no score comments. */
  offline?: boolean;
};

export type StartResponse = { type: 'start'; elapsedMs: number };

export type FinishRequest = {
  moves: string;
  clientElapsedMs: number;
  outcome: Outcome;
};

export type FinishResponse = { type: 'finish'; result: RunResult };

export type CommentResponse = { type: 'comment'; message: string };

export type ErrorResponse = { status: 'error'; message: string };

export const puzzleTitle = (puzzle: Puzzle): string => {
  const mode = MODES[puzzle.modeId];
  return puzzle.isTest
    ? `Light Before Dark (test): ${mode.name}`
    : `Light Before Dark #${puzzle.number}: ${mode.name}`;
};

/** The app-written score line, posted from the player's account as a reply to the pinned score comment. */
export const commentText = (puzzle: Puzzle, result: RunResult): string => {
  const mode = MODES[puzzle.modeId].name;
  if (result.outcome === 'night') {
    return `☆☆☆ | Nightfall in **${mode}** — the sun set before I found the way out.`;
  }
  const stars = '★'.repeat(result.stars) + '☆'.repeat(3 - result.stars);
  const optimal = result.steps === result.shortest ? ' (Optimal path!)' : '';
  const rank = result.rank ? ` | Rank #${result.rank}/${result.escaped}` : '';
  return `${stars} | **${formatTime(result.elapsedMs)}** | ${result.steps}/${result.shortest} steps${optimal}${rank} — ${sunPhrase(result.stars)}`;
};

/** For inviting a friend. No result in it, so it never spoils the maze. */
export const inviteText = (puzzle: Puzzle): string =>
  `${puzzleTitle(puzzle)}\nCan you get the mouse out of the dark maze before the sun sets?`;
