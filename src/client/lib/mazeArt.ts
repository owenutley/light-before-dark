import { DIRS, type Dir, type Maze } from '../../shared/maze';
import { edgeLine } from '../../shared/vision';
import { lerpColor, type Painter } from './paint';

export const MAZE_COLORS = {
  darkInterior: 0x080714,
  visionOuter: 0x2a1f36,
  visionWarm: 0x8a5b2e,
  wallLit: 0xe8d7b0,
  wallLitHi: 0xfff2cf,
  wallLitShadow: 0x1b1526,
  wallMemory: 0x5c5373,
  wallMemoryHi: 0x7b7196,
  wallOwl: 0xe8d9a0,
  wallBump: 0xffcf5a,
  exitSpill: 0xffcf7a,
  exitPost: 0xffcf5a,
} as const;

export const outerWallColors = (
  light: number
): { base: number; hi: number; shadow: number } => ({
  base: lerpColor(0x25382e, 0x5c8552, light),
  hi: lerpColor(0x334d3e, 0x7fb069, light),
  shadow: lerpColor(0x111a16, 0x2a4028, light),
});

export const litFloorColor = (level: number): number =>
  lerpColor(MAZE_COLORS.visionOuter, MAZE_COLORS.visionWarm, level);

export const drawBeveledWall = (
  p: Painter,
  maze: Maze,
  edge: number,
  cx: (gx: number) => number,
  cy: (gy: number) => number,
  cell: number,
  t: number,
  color: number,
  highlight?: number,
  shadow?: number,
  alpha = 1
): void => {
  const line = edgeLine(maze, edge);
  const x1 = cx(line.x1) - t / 2;
  const y1 = cy(line.y1) - t / 2;
  const w = (line.x2 - line.x1) * cell + t;
  const h = (line.y2 - line.y1) * cell + t;
  const bevel = Math.max(1, Math.floor(t / 3));

  if (shadow !== undefined) {
    p.rect(x1, y1 + bevel, w, h, shadow, alpha * 0.65);
  }
  p.rect(x1, y1, w, h, color, alpha);
  if (highlight !== undefined) {
    if (line.y1 === line.y2) {
      p.rect(x1, y1, w, bevel, highlight, alpha * 0.85);
    } else {
      p.rect(x1, y1, bevel, h, highlight, alpha * 0.85);
    }
  }
};

/** Sunlit meadow patch & golden gate posts just outside the exit. */
export const drawExitMeadow = (
  p: Painter,
  maze: Maze,
  cx: (gx: number) => number,
  cy: (gy: number) => number,
  cell: number,
  unit: number,
  light: number,
  showPosts: boolean
): void => {
  const { exit } = maze;
  const dx = DIRS[exit.dir].dx;
  const dy = DIRS[exit.dir].dy;
  const ox = cx(exit.x + dx);
  const oy = cy(exit.y + dy);
  const u = Math.max(2, Math.round(unit));

  // Soft sunlit grass patch just outside the exit.
  const grass = lerpColor(0x1f3626, 0x6ea34e, light);
  const flower = lerpColor(0x6e5932, 0xffcf5a, light);
  const blossom = lerpColor(0x5e3645, 0xf2a7b8, light);
  const pad = Math.round(cell * 0.12);
  p.rect(
    ox + pad,
    oy + pad,
    cell - pad * 2,
    cell - pad * 2,
    grass,
    0.4 + 0.55 * light
  );
  p.rect(ox + pad * 2, oy + Math.round(cell * 0.35), u, u, flower, 0.9);
  p.rect(
    ox + Math.round(cell * 0.62),
    oy + Math.round(cell * 0.55),
    u,
    u,
    blossom,
    0.85
  );

  if (!showPosts) return;
  const edge =
    exit.dir === 'U'
      ? { x1: exit.x, y1: exit.y, x2: exit.x + 1, y2: exit.y }
      : exit.dir === 'D'
        ? { x1: exit.x, y1: exit.y + 1, x2: exit.x + 1, y2: exit.y + 1 }
        : exit.dir === 'L'
          ? { x1: exit.x, y1: exit.y, x2: exit.x, y2: exit.y + 1 }
          : { x1: exit.x + 1, y1: exit.y, x2: exit.x + 1, y2: exit.y + 1 };
  const post = Math.max(3, Math.round(u * 2));
  p.rect(
    cx(edge.x1) - post / 2,
    cy(edge.y1) - post / 2,
    post,
    post,
    MAZE_COLORS.exitPost
  );
  p.rect(
    cx(edge.x2) - post / 2,
    cy(edge.y2) - post / 2,
    post,
    post,
    MAZE_COLORS.exitPost
  );
};

const MOTE_SEEDS = [
  { angle: 0.4, dist: 0.42, speed: 0.0014 },
  { angle: 1.7, dist: 0.68, speed: 0.0011 },
  { angle: 2.9, dist: 0.55, speed: 0.0016 },
  { angle: 4.1, dist: 0.75, speed: 0.0012 },
  { angle: 5.3, dist: 0.48, speed: 0.0015 },
];

/** Flickering pixel lantern held ahead of the mouse + drifting fireflies. */
export const drawLanternAndMotes = (
  p: Painter,
  mousePx: number,
  mousePy: number,
  facing: Dir,
  cell: number,
  unit: number,
  nowMs: number,
  showMotes: boolean
): void => {
  const u = Math.max(2, Math.round(unit));
  const flicker = Math.floor(nowMs / 160) % 2 === 0;
  const lx = mousePx + DIRS[facing].dx * cell * 0.34;
  const ly = mousePy + DIRS[facing].dy * cell * 0.34;

  p.rect(
    Math.round(lx - u * 1.5),
    Math.round(ly - u * 1.5),
    u * 3,
    u * 3,
    0xffa73b,
    flicker ? 0.35 : 0.22
  );
  p.rect(
    Math.round(lx - u * 0.5),
    Math.round(ly - u * 0.5),
    u,
    u,
    flicker ? 0xfff0a0 : 0xffcf5a,
    0.95
  );

  if (!showMotes) return;
  const speck = Math.max(1, Math.round(u * 0.6));
  for (let i = 0; i < MOTE_SEEDS.length; i++) {
    const m = MOTE_SEEDS[i];
    if (!m) continue;
    const a = m.angle + nowMs * m.speed;
    const r = cell * m.dist;
    const mx = Math.round(mousePx + Math.cos(a) * r);
    const my = Math.round(mousePy + Math.sin(a * 1.3) * r * 0.8);
    const pulse = 0.3 + 0.45 * (0.5 + 0.5 * Math.sin(nowMs * 0.004 + i * 1.7));
    p.rect(mx, my, speck, speck, 0xffe494, pulse);
  }
};
