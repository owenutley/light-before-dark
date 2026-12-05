import {
  DIRS,
  cellIndex,
  openDirs,
  tryStep,
  type Cell,
  type Dir,
  type Maze,
} from './maze.ts';
import type { Rng } from './rng.ts';

// ---------------------------------------------------------------- Cat

export const CAT_STEP_MS = 430;
const CAT_SIGHT = 6;
const CAT_SMELL = 2;

export type CatState = Cell & { dir: Dir };

/** Direction toward the mouse if they share a straight, open hall within sight. */
const sightDir = (maze: Maze, cat: Cell, mouse: Cell): Dir | null => {
  if (cat.x !== mouse.x && cat.y !== mouse.y) return null;
  let dir: Dir;
  if (cat.x === mouse.x) dir = mouse.y < cat.y ? 'U' : 'D';
  else dir = mouse.x < cat.x ? 'L' : 'R';
  let cur: Cell = cat;
  for (let step = 0; step < CAT_SIGHT; step++) {
    const result = tryStep(maze, cur, dir);
    if (result.kind !== 'moved') return null;
    cur = result.to;
    if (cur.x === mouse.x && cur.y === mouse.y) return dir;
  }
  return null;
};

/** First step of the shortest path to the mouse when it is within a couple of steps. */
const smellDir = (maze: Maze, cat: Cell, mouse: Cell): Dir | null => {
  const first = new Map<number, Dir>();
  const depth = new Map<number, number>([[cellIndex(maze, cat.x, cat.y), 0]]);
  const queue: Cell[] = [cat];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (!cur) break;
    const ci = cellIndex(maze, cur.x, cur.y);
    const d = depth.get(ci) ?? 0;
    if (cur.x === mouse.x && cur.y === mouse.y) return first.get(ci) ?? null;
    if (d >= CAT_SMELL) continue;
    for (const dir of openDirs(maze, cur)) {
      const next = { x: cur.x + DIRS[dir].dx, y: cur.y + DIRS[dir].dy };
      const ni = cellIndex(maze, next.x, next.y);
      if (depth.has(ni)) continue;
      depth.set(ni, d + 1);
      first.set(ni, first.get(ci) ?? dir);
      queue.push(next);
    }
  }
  return null;
};

export const catSeesMouse = (maze: Maze, cat: Cell, mouse: Cell): boolean =>
  sightDir(maze, cat, mouse) !== null || smellDir(maze, cat, mouse) !== null;

export const stepCat = (
  maze: Maze,
  cat: CatState,
  mouse: Cell,
  rng: Rng
): CatState => {
  const chase = sightDir(maze, cat, mouse) ?? smellDir(maze, cat, mouse);
  let dir: Dir;
  if (chase) {
    dir = chase;
  } else {
    // Patrol: keep walking, pick a random turn at junctions, only turn back at dead ends.
    const open = openDirs(maze, cat);
    const forward = open.filter((d) => d !== DIRS[cat.dir].opposite);
    const options = forward.length > 0 ? forward : open;
    if (options.length === 0) return cat;
    dir = rng.pick(options);
  }
  const result = tryStep(maze, cat, dir);
  if (result.kind !== 'moved') return { ...cat, dir };
  return { x: result.to.x, y: result.to.y, dir };
};

// ---------------------------------------------------------------- Owl

export const OWL_LINE_MS = 450;
export const OWL_PAUSE_MS = 1800;
/** How long before a line lights up that its warning shows. */
export const OWL_WARN_MS = 700;

export type OwlLine = { axis: 'row' | 'col'; index: number };
export type OwlState = { lit: OwlLine | null; warn: OwlLine | null };

const SWEEPS: readonly { axis: 'row' | 'col'; forward: boolean }[] = [
  { axis: 'row', forward: true },
  { axis: 'col', forward: true },
  { axis: 'row', forward: false },
  { axis: 'col', forward: false },
];

/**
 * The owl rests, then sweeps its gaze line by line: rows top to bottom,
 * columns left to right, rows bottom to top, columns right to left.
 */
export const owlAt = (ms: number, size: number): OwlState => {
  const sweepMs = OWL_PAUSE_MS + size * OWL_LINE_MS;
  const t =
    ((ms % (sweepMs * SWEEPS.length)) + sweepMs * SWEEPS.length) %
    (sweepMs * SWEEPS.length);
  const sweepIndex = Math.floor(t / sweepMs);
  const sweep = SWEEPS[sweepIndex];
  if (!sweep) return { lit: null, warn: null };
  const within = t - sweepIndex * sweepMs;
  const lineAt = (n: number): OwlLine => ({
    axis: sweep.axis,
    index: sweep.forward ? n : size - 1 - n,
  });
  if (within < OWL_PAUSE_MS) {
    return {
      lit: null,
      warn: within > OWL_PAUSE_MS - OWL_WARN_MS ? lineAt(0) : null,
    };
  }
  const n = Math.floor((within - OWL_PAUSE_MS) / OWL_LINE_MS);
  return { lit: lineAt(n), warn: n + 1 < size ? lineAt(n + 1) : null };
};

export const owlCovers = (line: OwlLine | null, cell: Cell): boolean => {
  if (!line) return false;
  return line.axis === 'row' ? cell.y === line.index : cell.x === line.index;
};

export const owlLineCells = (maze: Maze, line: OwlLine): Cell[] => {
  const cells: Cell[] = [];
  const count = line.axis === 'row' ? maze.w : maze.h;
  for (let i = 0; i < count; i++) {
    cells.push(
      line.axis === 'row' ? { x: i, y: line.index } : { x: line.index, y: i }
    );
  }
  return cells;
};
