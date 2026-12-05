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

/** Plain text only, no emoji, so it reads the same everywhere it gets pasted. */
export const shareText = (puzzle: Puzzle, result: RunResult): string => {
  const lines = [puzzleTitle(puzzle)];
  if (result.outcome === 'escaped') {
    lines.push(
      `I made it out in ${formatTime(result.elapsedMs)} ${sunPhrase(result.stars)}.`
    );
    lines.push(`Stars: ${result.stars} of 3`);
    lines.push(`Steps: ${result.steps} (shortest way out: ${puzzle.shortest})`);
  } else {
    lines.push('The sun set before I found the way out.');
  }
  if (result.streak > 1) lines.push(`Streak: ${result.streak} days`);
  return lines.join('\n');
};

/** Markdown for the optional "post my result" comment. */
export const commentText = (puzzle: Puzzle, result: RunResult): string => {
  if (result.outcome === 'night') {
    return `The sun set before I found the way out of ${MODES[puzzle.modeId].name}.`;
  }
  const rank = result.rank ? ` Place ${result.rank} of ${result.escaped}.` : '';
  return `Made it out in **${formatTime(result.elapsedMs)}** ${sunPhrase(result.stars)} (${result.stars} of 3 stars, ${result.steps} steps).${rank}`;
};
