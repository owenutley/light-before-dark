import type { Puzzle } from './api.ts';
import { formatDateLabel } from './dates.ts';
import { generateMaze } from './maze.ts';
import { MODES, type ModeId } from './modes.ts';

/** Same seed, same maze: the server and the itch build agree on each day's puzzle. */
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
