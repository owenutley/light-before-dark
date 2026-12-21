import {
  DIR_LIST,
  DIRS,
  cellIndex,
  hasWall,
  inBounds,
  openDirs,
  tryStep,
  type Cell,
  type Dir,
  type Maze,
} from './maze.ts';
import type { Mode } from './modes.ts';

// Wall edges get numeric ids so the client can keep them in Sets.
// Horizontal edges: the top edge of cell (x, y), y from 0..h.
// Vertical edges: the left edge of cell (x, y), x from 0..w.

export const horizontalEdge = (maze: Maze, x: number, y: number): number =>
  y * maze.w + x;

export const verticalEdge = (maze: Maze, x: number, y: number): number =>
  (maze.h + 1) * maze.w + y * (maze.w + 1) + x;

export const isHorizontalEdge = (maze: Maze, edge: number): boolean =>
  edge < (maze.h + 1) * maze.w;

export const edgeOf = (maze: Maze, x: number, y: number, dir: Dir): number => {
  switch (dir) {
    case 'U':
      return horizontalEdge(maze, x, y);
    case 'D':
      return horizontalEdge(maze, x, y + 1);
    case 'L':
      return verticalEdge(maze, x, y);
    case 'R':
      return verticalEdge(maze, x + 1, y);
  }
};

export type EdgeLine = { x1: number; y1: number; x2: number; y2: number };

/** Edge endpoints in cell units. */
export const edgeLine = (maze: Maze, edge: number): EdgeLine => {
  if (isHorizontalEdge(maze, edge)) {
    const y = Math.floor(edge / maze.w);
    const x = edge % maze.w;
    return { x1: x, y1: y, x2: x + 1, y2: y };
  }
  const rest = edge - (maze.h + 1) * maze.w;
  const y = Math.floor(rest / (maze.w + 1));
  const x = rest % (maze.w + 1);
  return { x1: x, y1: y, x2: x, y2: y + 1 };
};

export const cellWallEdges = (maze: Maze, x: number, y: number): number[] =>
  DIR_LIST.filter((dir) => hasWall(maze, x, y, dir)).map((dir) =>
    edgeOf(maze, x, y, dir)
  );

export const allWallEdges = (maze: Maze): Set<number> => {
  const edges = new Set<number>();
  for (let y = 0; y < maze.h; y++) {
    for (let x = 0; x < maze.w; x++) {
      for (const edge of cellWallEdges(maze, x, y)) edges.add(edge);
    }
  }
  return edges;
};

export type Vision = {
  /** Cell index to light level, 0..1. */
  cells: Map<number, number>;
  /** Wall edges you can see right now. */
  edges: Set<number>;
};

const light = (vision: Vision, maze: Maze, cell: Cell, level: number): void => {
  const i = cellIndex(maze, cell.x, cell.y);
  vision.cells.set(i, Math.max(vision.cells.get(i) ?? 0, level));
};

const glowVision = (
  vision: Vision,
  maze: Maze,
  pos: Cell,
  radius: number
): void => {
  // Light spreads through open passages, never through walls.
  const seen = new Map<number, number>([[cellIndex(maze, pos.x, pos.y), 0]]);
  const queue: Cell[] = [pos];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (!cur) break;
    const d = seen.get(cellIndex(maze, cur.x, cur.y)) ?? 0;
    light(vision, maze, cur, 1 - d / (radius + 1));
    for (const edge of cellWallEdges(maze, cur.x, cur.y))
      vision.edges.add(edge);
    if (d >= radius) continue;
    for (const dir of openDirs(maze, cur)) {
      const next = { x: cur.x + DIRS[dir].dx, y: cur.y + DIRS[dir].dy };
      const ni = cellIndex(maze, next.x, next.y);
      if (seen.has(ni)) continue;
      seen.set(ni, d + 1);
      queue.push(next);
    }
  }
};

const hallVision = (vision: Vision, maze: Maze, pos: Cell): void => {
  for (const dir of DIR_LIST) {
    const sides: readonly Dir[] =
      dir === 'U' || dir === 'D' ? ['L', 'R'] : ['U', 'D'];
    let cur = pos;
    for (let step = 1; step < 64; step++) {
      const result = tryStep(maze, cur, dir);
      if (result.kind === 'blocked') {
        // The wall at the end of the hall.
        vision.edges.add(edgeOf(maze, cur.x, cur.y, dir));
        break;
      }
      if (result.kind === 'escaped') break;
      cur = result.to;
      light(vision, maze, cur, Math.max(0.2, 0.6 - step * 0.06));
      for (const side of sides) {
        if (hasWall(maze, cur.x, cur.y, side)) {
          vision.edges.add(edgeOf(maze, cur.x, cur.y, side));
        }
      }
    }
  }
};

const crossVision = (vision: Vision, maze: Maze, facing: Dir): void => {
  const wantHorizontal = facing === 'U' || facing === 'D';
  for (const edge of allWallEdges(maze)) {
    if (isHorizontalEdge(maze, edge) === wantHorizontal) vision.edges.add(edge);
  }
};

const xrayVision = (vision: Vision, maze: Maze, pos: Cell): void => {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = pos.x + dx;
      const ny = pos.y + dy;
      if (!inBounds(maze, nx, ny)) continue;
      const level = Math.abs(dx) + Math.abs(dy) === 1 ? 0.65 : 0.45;
      light(vision, maze, { x: nx, y: ny }, level);
      for (const edge of cellWallEdges(maze, nx, ny)) vision.edges.add(edge);
    }
  }
};

export const computeVision = (
  maze: Maze,
  mode: Mode,
  pos: Cell,
  facing: Dir
): Vision => {
  const vision: Vision = { cells: new Map(), edges: new Set() };
  // You can always feel the walls of the cell you stand in.
  light(vision, maze, pos, 1);
  for (const edge of cellWallEdges(maze, pos.x, pos.y)) vision.edges.add(edge);

  switch (mode.vision) {
    case 'glow':
      glowVision(vision, maze, pos, mode.glowRadius);
      break;
    case 'hall':
      hallVision(vision, maze, pos);
      break;
    case 'cross':
      crossVision(vision, maze, facing);
      break;
    case 'xray':
      xrayVision(vision, maze, pos);
      break;
  }
  return vision;
};
