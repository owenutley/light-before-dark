import { rngFromString, type Rng } from './rng.ts';

export const WALL_N = 1;
export const WALL_E = 2;
export const WALL_S = 4;
export const WALL_W = 8;
const ALL_WALLS = WALL_N | WALL_E | WALL_S | WALL_W;

export type Dir = 'U' | 'D' | 'L' | 'R';
export const DIR_LIST: readonly Dir[] = ['U', 'R', 'D', 'L'];

type DirInfo = { dx: number; dy: number; bit: number; opposite: Dir };

export const DIRS: Record<Dir, DirInfo> = {
  U: { dx: 0, dy: -1, bit: WALL_N, opposite: 'D' },
  D: { dx: 0, dy: 1, bit: WALL_S, opposite: 'U' },
  L: { dx: -1, dy: 0, bit: WALL_W, opposite: 'R' },
  R: { dx: 1, dy: 0, bit: WALL_E, opposite: 'L' },
};

export const isDir = (value: string): value is Dir =>
  value === 'U' || value === 'D' || value === 'L' || value === 'R';

export type Cell = { x: number; y: number };
export type Exit = Cell & { dir: Dir };

/**
 * walls[y * w + x] is a bitmask of the walls that exist around that cell.
 * The exit cell is missing the outer wall in `exit.dir`.
 */
export type Maze = {
  w: number;
  h: number;
  walls: number[];
  start: Cell;
  exit: Exit;
};

type Grid = { w: number; h: number };

export const cellIndex = (grid: Grid, x: number, y: number): number =>
  y * grid.w + x;

export const inBounds = (grid: Grid, x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < grid.w && y < grid.h;

export const wallsAt = (maze: Maze, x: number, y: number): number =>
  maze.walls[cellIndex(maze, x, y)] ?? ALL_WALLS;

export const hasWall = (maze: Maze, x: number, y: number, dir: Dir): boolean =>
  (wallsAt(maze, x, y) & DIRS[dir].bit) !== 0;

export const isExitMove = (
  maze: Maze,
  x: number,
  y: number,
  dir: Dir
): boolean => maze.exit.x === x && maze.exit.y === y && maze.exit.dir === dir;

export type StepResult =
  { kind: 'blocked' } | { kind: 'moved'; to: Cell } | { kind: 'escaped' };

export const tryStep = (maze: Maze, from: Cell, dir: Dir): StepResult => {
  if (hasWall(maze, from.x, from.y, dir)) return { kind: 'blocked' };
  if (isExitMove(maze, from.x, from.y, dir)) return { kind: 'escaped' };
  const to = { x: from.x + DIRS[dir].dx, y: from.y + DIRS[dir].dy };
  if (!inBounds(maze, to.x, to.y)) return { kind: 'blocked' };
  return { kind: 'moved', to };
};

/** Directions you can walk from a cell without leaving the maze. */
export const openDirs = (maze: Maze, cell: Cell): Dir[] =>
  DIR_LIST.filter((dir) => tryStep(maze, cell, dir).kind === 'moved');

export const distancesFrom = (maze: Maze, from: Cell): number[] => {
  const dist = new Array<number>(maze.w * maze.h).fill(-1);
  dist[cellIndex(maze, from.x, from.y)] = 0;
  const queue: Cell[] = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (!cur) break;
    const curDist = dist[cellIndex(maze, cur.x, cur.y)] ?? 0;
    for (const dir of openDirs(maze, cur)) {
      const nx = cur.x + DIRS[dir].dx;
      const ny = cur.y + DIRS[dir].dy;
      const ni = cellIndex(maze, nx, ny);
      if (dist[ni] !== -1) continue;
      dist[ni] = curDist + 1;
      queue.push({ x: nx, y: ny });
    }
  }
  return dist;
};

/** One shortest path of cells from `maze.start` to `maze.exit`. */
export const shortestPath = (maze: Maze): Cell[] => {
  const dist = distancesFrom(maze, maze.start);
  const path: Cell[] = [{ x: maze.exit.x, y: maze.exit.y }];
  let cur: Cell = { x: maze.exit.x, y: maze.exit.y };
  let curDist = dist[cellIndex(maze, cur.x, cur.y)] ?? 0;
  while (curDist > 0) {
    const prevDir = openDirs(maze, cur).find((dir) => {
      const nx = cur.x + DIRS[dir].dx;
      const ny = cur.y + DIRS[dir].dy;
      return (dist[cellIndex(maze, nx, ny)] ?? -1) === curDist - 1;
    });
    if (!prevDir) break;
    cur = { x: cur.x + DIRS[prevDir].dx, y: cur.y + DIRS[prevDir].dy };
    curDist--;
    path.push(cur);
  }
  path.reverse();
  return path;
};

const countBits = (n: number): number => {
  let count = 0;
  for (let v = n; v; v &= v - 1) count++;
  return count;
};

const removeWall = (
  walls: number[],
  grid: Grid,
  cell: Cell,
  dir: Dir
): void => {
  const info = DIRS[dir];
  const i = cellIndex(grid, cell.x, cell.y);
  walls[i] = (walls[i] ?? ALL_WALLS) & ~info.bit;
  const nx = cell.x + info.dx;
  const ny = cell.y + info.dy;
  if (!inBounds(grid, nx, ny)) return;
  const ni = cellIndex(grid, nx, ny);
  walls[ni] = (walls[ni] ?? ALL_WALLS) & ~DIRS[info.opposite].bit;
};

export type GenerateOptions = {
  seed: string;
  size: number;
  /** 0..1, how many dead ends get opened up into loops. */
  braid: number;
};

export type GeneratedMaze = {
  maze: Maze;
  /** Fewest moves from the start to stepping out of the exit. */
  shortest: number;
  /** Where the cat starts on cat days. */
  catHome: Cell;
};

const carve = (walls: number[], grid: Grid, start: Cell, rng: Rng): void => {
  const visited = new Array<boolean>(grid.w * grid.h).fill(false);
  visited[cellIndex(grid, start.x, start.y)] = true;
  const stack: Cell[] = [start];
  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    if (!cur) break;
    const options = DIR_LIST.filter((dir) => {
      const nx = cur.x + DIRS[dir].dx;
      const ny = cur.y + DIRS[dir].dy;
      return inBounds(grid, nx, ny) && !visited[cellIndex(grid, nx, ny)];
    });
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const dir = rng.pick(options);
    removeWall(walls, grid, cur, dir);
    const next = { x: cur.x + DIRS[dir].dx, y: cur.y + DIRS[dir].dy };
    visited[cellIndex(grid, next.x, next.y)] = true;
    stack.push(next);
  }
};

const braidDeadEnds = (
  walls: number[],
  grid: Grid,
  start: Cell,
  amount: number,
  rng: Rng
): void => {
  if (amount <= 0) return;
  const cells: Cell[] = [];
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      if (x === start.x && y === start.y) continue;
      cells.push({ x, y });
    }
  }
  rng.shuffle(cells);
  const isDeadEnd = (c: Cell): boolean =>
    countBits(walls[cellIndex(grid, c.x, c.y)] ?? ALL_WALLS) === 3;

  for (const cell of cells) {
    if (!isDeadEnd(cell) || rng.next() >= amount) continue;
    const options = DIR_LIST.filter((dir) => {
      const bit = DIRS[dir].bit;
      if (((walls[cellIndex(grid, cell.x, cell.y)] ?? 0) & bit) === 0)
        return false;
      return inBounds(grid, cell.x + DIRS[dir].dx, cell.y + DIRS[dir].dy);
    });
    if (options.length === 0) continue;
    // Prefer joining two dead ends so one opening removes both.
    const joinsDeadEnd = options.filter((dir) =>
      isDeadEnd({ x: cell.x + DIRS[dir].dx, y: cell.y + DIRS[dir].dy })
    );
    removeWall(
      walls,
      grid,
      cell,
      rng.pick(joinsDeadEnd.length > 0 ? joinsDeadEnd : options)
    );
  }
};

export const generateMaze = (options: GenerateOptions): GeneratedMaze => {
  const size = options.size % 2 === 1 ? options.size : options.size + 1;
  const grid: Grid = { w: size, h: size };
  const rng = rngFromString(options.seed);
  const walls = new Array<number>(size * size).fill(ALL_WALLS);
  const start = { x: Math.floor(size / 2), y: Math.floor(size / 2) };

  carve(walls, grid, start, rng);
  braidDeadEnds(walls, grid, start, options.braid, rng);

  // Pick the exit from the border cells that are furthest (by walking) from the start.
  const draft: Maze = {
    w: size,
    h: size,
    walls,
    start,
    exit: { x: 0, y: 0, dir: 'U' },
  };
  const dist = distancesFrom(draft, start);
  const candidates: Exit[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (y === 0) candidates.push({ x, y, dir: 'U' });
      if (y === size - 1) candidates.push({ x, y, dir: 'D' });
      if (x === 0) candidates.push({ x, y, dir: 'L' });
      if (x === size - 1) candidates.push({ x, y, dir: 'R' });
    }
  }
  const distOf = (c: Cell): number => dist[cellIndex(grid, c.x, c.y)] ?? 0;
  candidates.sort((a, b) => distOf(b) - distOf(a));
  const pool = candidates.slice(
    0,
    Math.max(1, Math.ceil(candidates.length * 0.3))
  );
  const exit = rng.pick(pool);
  const exitIndex = cellIndex(grid, exit.x, exit.y);
  walls[exitIndex] = (walls[exitIndex] ?? ALL_WALLS) & ~DIRS[exit.dir].bit;

  const maze: Maze = { w: size, h: size, walls, start, exit };

  // The cat starts well away from the mouse, and never on the exit.
  const catPool: Cell[] = [];
  let farthest: Cell = start;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = dist[cellIndex(grid, x, y)] ?? 0;
      if (d > distOf(farthest)) farthest = { x, y };
      const manhattan = Math.abs(x - start.x) + Math.abs(y - start.y);
      const onExit = x === exit.x && y === exit.y;
      if (d >= 6 && manhattan >= 3 && !onExit) catPool.push({ x, y });
    }
  }
  const catHome = catPool.length > 0 ? rng.pick(catPool) : farthest;

  return { maze, shortest: distOf(exit) + 1, catHome };
};

export type ReplayResult = { valid: boolean; escaped: boolean; steps: number };

/**
 * Replays a move log. Moves are U/D/L/R; X means "sent back to the start"
 * (caught by the cat or the owl). Every move must be legal, and nothing may
 * follow escaping.
 */
export const replayMoves = (maze: Maze, moves: string): ReplayResult => {
  let pos: Cell = maze.start;
  let steps = 0;
  for (let i = 0; i < moves.length; i++) {
    const ch = moves.charAt(i);
    if (ch === 'X') {
      pos = maze.start;
      continue;
    }
    if (!isDir(ch)) return { valid: false, escaped: false, steps };
    const result = tryStep(maze, pos, ch);
    if (result.kind === 'blocked')
      return { valid: false, escaped: false, steps };
    steps++;
    if (result.kind === 'escaped') {
      return { valid: i === moves.length - 1, escaped: true, steps };
    }
    pos = result.to;
  }
  return { valid: true, escaped: false, steps };
};
