import {
  CAT_STEP_MS,
  owlAt,
  owlCovers,
  owlLineCells,
  stepCat,
  type CatState,
  type OwlState,
} from '../../shared/creatures';
import {
  DIRS,
  cellIndex,
  distancesFrom,
  generateMaze,
  openDirs,
  tryStep,
  type Cell,
  type Dir,
  type Maze,
} from '../../shared/maze';
import { MODES, type Mode, type ModeId } from '../../shared/modes';
import { rngFromString, type Rng } from '../../shared/rng';
import {
  allWallEdges,
  cellWallEdges,
  computeVision,
  edgeLine,
  type Vision,
} from '../../shared/vision';
import {
  clamp01,
  drawSpriteCentered,
  lerp,
  type Painter,
} from './paint';
import {
  MAZE_COLORS,
  drawBeveledWall,
  drawExitMeadow,
  drawLanternAndMotes,
  litFloorColor,
  outerWallColors,
} from './mazeArt';
import {
  CAT,
  CAT_EYES,
  MOUSE,
  MOUSE_STEP,
  OWL,
  OWL_RESTING,
  PAW,
} from './sprites';

const PREVIEW_SIZE = 7;
const MOUSE_STEP_MS = 420;
const MOVE_ANIM_MS = 110;
const OWL_MEMORY_MS = 1400;
const REMEMBER_RESET_CELLS = 18;

const cellAt = (maze: Maze, index: number): Cell => ({
  x: index % maze.w,
  y: Math.floor(index / maze.w),
});

const findFarCell = (maze: Maze, from: Cell): Cell => {
  const dist = distancesFrom(maze, from);
  let bestIdx = 0;
  let bestDist = -1;
  for (let i = 0; i < dist.length; i++) {
    const d = dist[i] ?? -1;
    if (d > bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return cellAt(maze, bestIdx);
};

export class ModePreview {
  readonly mode: Mode;
  private maze: Maze;
  private allEdges: Set<number>;
  private outerEdges = new Set<number>();
  private exitSpill: { cell: Cell; level: number }[] = [];

  private simMs = 0;
  private stepClock = 0;
  private catClock = 0;
  private moveElapsed = MOVE_ANIM_MS;
  private catMoveElapsed = 220;

  private pos: Cell;
  private fromPos: Cell;
  private facing: Dir = 'R';
  private stepFrame = false;
  private crossTurnNext = false;

  private vision: Vision;
  private visited = new Set<number>();
  private remembered = new Set<number>();
  private owlSeen = new Map<number, number>();
  private owl: OwlState = { lit: null, warn: null };

  private cat: CatState | null = null;
  private catFrom: Cell = { x: 0, y: 0 };
  private catRng: Rng;
  private mouseRng: Rng;

  private flash = 0;

  constructor(modeId: ModeId) {
    this.mode = MODES[modeId];
    const generated = generateMaze({
      seed: `splash-preview-${modeId}`,
      size: PREVIEW_SIZE,
      braid: Math.max(0.15, this.mode.braid),
    });
    this.maze = generated.maze;
    this.allEdges = allWallEdges(this.maze);
    for (const edge of this.allEdges) {
      const line = edgeLine(this.maze, edge);
      const outer =
        (line.x1 === 0 && line.x2 === 0) ||
        (line.y1 === 0 && line.y2 === 0) ||
        line.x1 === this.maze.w ||
        line.y1 === this.maze.h;
      if (outer) this.outerEdges.add(edge);
    }

    const exitCell = { x: this.maze.exit.x, y: this.maze.exit.y };
    this.exitSpill.push({ cell: exitCell, level: 0.45 });
    const inward = tryStep(
      this.maze,
      exitCell,
      DIRS[this.maze.exit.dir].opposite
    );
    if (inward.kind === 'moved')
      this.exitSpill.push({ cell: inward.to, level: 0.2 });

    this.pos = { ...this.maze.start };
    this.fromPos = { ...this.pos };
    this.mouseRng = rngFromString(`preview-mouse-${modeId}`);
    this.catRng = rngFromString(`preview-cat-${modeId}`);

    if (this.mode.cat) {
      const spawn = findFarCell(this.maze, this.pos);
      const dirs = openDirs(this.maze, spawn);
      this.cat = { ...spawn, dir: dirs[0] ?? 'R' };
      this.catFrom = { ...spawn };
    }

    this.visited.add(cellIndex(this.maze, this.pos.x, this.pos.y));
    this.vision = computeVision(this.maze, this.mode, this.pos, this.facing);
    if (this.mode.remember) {
      for (const edge of this.vision.edges) this.remembered.add(edge);
    }

    // Advance a few frames for owl modes so the initial frame already shows the gaze.
    if (this.mode.owl) {
      this.update(2100);
    }
  }

  update(deltaMs: number): void {
    const dt = Math.min(deltaMs, 100);
    this.simMs += dt;
    this.moveElapsed = Math.min(MOVE_ANIM_MS, this.moveElapsed + dt);
    this.catMoveElapsed = Math.min(220, this.catMoveElapsed + dt);
    this.flash = Math.max(0, this.flash - dt / 400);

    if (this.mode.owl) {
      this.owl = owlAt(this.simMs, this.maze.w);
      if (this.owl.lit) {
        const until = this.simMs + OWL_MEMORY_MS;
        for (const cell of owlLineCells(this.maze, this.owl.lit)) {
          for (const edge of cellWallEdges(this.maze, cell.x, cell.y)) {
            this.owlSeen.set(edge, until);
          }
        }
      }
      for (const [edge, until] of this.owlSeen) {
        if (until <= this.simMs) this.owlSeen.delete(edge);
      }
    }

    this.stepClock += dt;
    if (this.stepClock >= MOUSE_STEP_MS) {
      this.stepClock -= MOUSE_STEP_MS;
      this.stepMouse();
    }

    if (this.cat) {
      this.catClock += dt;
      if (this.catClock >= CAT_STEP_MS) {
        this.catClock -= CAT_STEP_MS;
        this.catFrom = { x: this.cat.x, y: this.cat.y };
        this.cat = stepCat(this.maze, this.cat, this.pos, this.catRng);
        this.catMoveElapsed = 0;
        if (this.cat.x === this.pos.x && this.cat.y === this.pos.y) {
          this.onCaught();
        }
      }
    }
  }

  private onCaught(): void {
    this.flash = 1;
    this.fromPos = { ...this.maze.start };
    this.pos = { ...this.maze.start };
    this.moveElapsed = MOVE_ANIM_MS;
    this.vision = computeVision(this.maze, this.mode, this.pos, this.facing);
    if (this.cat) {
      const spawn = findFarCell(this.maze, this.pos);
      const dirs = openDirs(this.maze, spawn);
      this.cat = { ...spawn, dir: dirs[0] ?? 'R' };
      this.catFrom = { ...spawn };
      this.catMoveElapsed = 220;
    }
  }

  private stepMouse(): void {
    // In owl modes, freeze when the owl's gaze is on or about to sweep our cell.
    if (
      this.mode.owl &&
      (owlCovers(this.owl.lit, this.pos) || owlCovers(this.owl.warn, this.pos))
    ) {
      return;
    }

    // In Crosswise, alternate turning to show how horizontal/vertical walls flip.
    if (this.mode.vision === 'cross' && this.crossTurnNext) {
      this.crossTurnNext = false;
      const perp: readonly Dir[] =
        this.facing === 'U' || this.facing === 'D' ? ['L', 'R'] : ['U', 'D'];
      const openPerp = perp.filter(
        (d) => tryStep(this.maze, this.pos, d).kind === 'moved'
      );
      this.facing =
        openPerp.length > 0
          ? this.mouseRng.pick(openPerp)
          : (perp[0] ?? 'R');
      this.vision = computeVision(this.maze, this.mode, this.pos, this.facing);
      return;
    }

    const open = openDirs(this.maze, this.pos);
    if (open.length === 0) return;

    const unvisited = open.filter((d) => {
      const nx = this.pos.x + DIRS[d].dx;
      const ny = this.pos.y + DIRS[d].dy;
      return !this.visited.has(cellIndex(this.maze, nx, ny));
    });
    const forward = open.filter((d) => d !== DIRS[this.facing].opposite);
    const pool =
      unvisited.length > 0 ? unvisited : forward.length > 0 ? forward : open;
    const dir =
      pool.includes(this.facing) && this.mouseRng.next() < 0.55
        ? this.facing
        : this.mouseRng.pick(pool);

    const moved = tryStep(this.maze, this.pos, dir);
    if (moved.kind !== 'moved') return;

    this.fromPos = { ...this.pos };
    this.pos = moved.to;
    this.facing = dir;
    this.moveElapsed = 0;
    this.stepFrame = !this.stepFrame;
    if (this.mode.vision === 'cross') this.crossTurnNext = true;

    if (this.mode.remember && this.visited.size >= REMEMBER_RESET_CELLS) {
      this.visited.clear();
      this.remembered.clear();
    }

    this.visited.add(cellIndex(this.maze, this.pos.x, this.pos.y));
    this.vision = computeVision(this.maze, this.mode, this.pos, this.facing);
    if (this.mode.remember) {
      for (const edge of this.vision.edges) this.remembered.add(edge);
    }

    if (this.cat && this.cat.x === this.pos.x && this.cat.y === this.pos.y) {
      this.onCaught();
    }
  }

  draw(
    p: Painter,
    x: number,
    y: number,
    size: number,
    unit: number,
    light: number
  ): void {
    const cell = Math.floor(size / this.maze.w);
    const cx = (gx: number): number => x + gx * cell;
    const cy = (gy: number): number => y + gy * cell;
    const spriteUnit = Math.max(1, cell / 18);
    const shadow = Math.max(4, unit * 2);

    // Warm lantern halo behind the board + pixel drop-shadow.
    const pad = Math.max(6, unit * 3);
    p.rect(
      x - pad,
      y - pad,
      cell * this.maze.w + pad * 2,
      cell * this.maze.h + pad * 2,
      0xffb24a,
      0.14
    );
    p.rect(
      x + shadow,
      y + shadow,
      cell * this.maze.w,
      cell * this.maze.h,
      0x0b0916,
      0.55
    );

    // Dark interior.
    p.rect(x, y, cell * this.maze.w, cell * this.maze.h, MAZE_COLORS.darkInterior);

    // Lit floor cells (vision + owl gaze).
    const owlCells = new Map<number, number>();
    if (this.owl.lit) {
      for (const c of owlLineCells(this.maze, this.owl.lit)) {
        owlCells.set(cellIndex(this.maze, c.x, c.y), 0.55);
      }
    }
    for (let gy = 0; gy < this.maze.h; gy++) {
      for (let gx = 0; gx < this.maze.w; gx++) {
        const i = cellIndex(this.maze, gx, gy);
        const level = Math.max(
          this.vision.cells.get(i) ?? 0,
          owlCells.get(i) ?? 0
        );
        if (level > 0)
          p.rect(
            cx(gx),
            cy(gy),
            cell,
            cell,
            litFloorColor(level),
            0.35 + 0.65 * level
          );
      }
    }

    // Daylight spilling through the exit.
    for (const s of this.exitSpill) {
      p.rect(
        cx(s.cell.x),
        cy(s.cell.y),
        cell,
        cell,
        MAZE_COLORS.exitSpill,
        s.level * (0.3 + 0.7 * light)
      );
    }

    // Paw prints where the mouse has been.
    for (const i of this.visited) {
      const px = i % this.maze.w;
      const py = Math.floor(i / this.maze.w);
      drawSpriteCentered(
        p,
        PAW,
        cx(px) + cell / 2,
        cy(py) + cell / 2,
        spriteUnit,
        0.16
      );
    }

    // Owl gaze bands.
    if (this.mode.owl) {
      const band = (line: OwlState['lit'], alpha: number): void => {
        if (!line) return;
        if (line.axis === 'row') {
          p.rect(cx(0), cy(line.index), this.maze.w * cell, cell, 0xfff2c0, alpha);
        } else {
          p.rect(cx(line.index), cy(0), cell, this.maze.h * cell, 0xfff2c0, alpha);
        }
      };
      band(this.owl.warn, 0.07);
      band(this.owl.lit, 0.22);
    }

    // Walls.
    const t = Math.max(2, unit);
    const drawWall = (
      edge: number,
      color: number,
      hi?: number,
      sh?: number,
      alpha = 1
    ): void => drawBeveledWall(p, this.maze, edge, cx, cy, cell, t, color, hi, sh, alpha);
    const outer = outerWallColors(light);
    for (const edge of this.outerEdges)
      drawWall(edge, outer.base, outer.hi, outer.shadow);
    for (const edge of this.remembered)
      drawWall(edge, MAZE_COLORS.wallMemory, MAZE_COLORS.wallMemoryHi);
    for (const [edge, until] of this.owlSeen) {
      const left = (until - this.simMs) / OWL_MEMORY_MS;
      if (left > 0)
        drawWall(edge, MAZE_COLORS.wallOwl, undefined, undefined, clamp01(left * 1.4));
    }
    for (const edge of this.vision.edges)
      drawWall(
        edge,
        MAZE_COLORS.wallLit,
        MAZE_COLORS.wallLitHi,
        MAZE_COLORS.wallLitShadow
      );

    // Sunlit meadow & gate posts at the exit.
    const exitIdx = cellIndex(this.maze, this.maze.exit.x, this.maze.exit.y);
    drawExitMeadow(
      p,
      this.maze,
      cx,
      cy,
      cell,
      spriteUnit,
      light,
      this.vision.cells.has(exitIdx)
    );

    // Cat: full sprite when lit, glowing eyes in the dark.
    if (this.cat) {
      const catCell = cellIndex(this.maze, this.cat.x, this.cat.y);
      const lit = this.vision.cells.has(catCell) || owlCells.has(catCell);
      const kt = clamp01(this.catMoveElapsed / 220);
      const catX = lerp(this.catFrom.x, this.cat.x, kt);
      const catY = lerp(this.catFrom.y, this.cat.y, kt);
      const px = cx(catX) + cell / 2;
      const py = cy(catY) + cell / 2;
      if (lit) drawSpriteCentered(p, CAT, px, py, spriteUnit);
      else drawSpriteCentered(p, CAT, px, py, spriteUnit, 0.9, CAT_EYES);
    }

    // Mouse + flickering lantern.
    const mt = clamp01(this.moveElapsed / MOVE_ANIM_MS);
    const mx = lerp(this.fromPos.x, this.pos.x, mt);
    const my = lerp(this.fromPos.y, this.pos.y, mt);
    const mousePx = cx(mx) + cell / 2;
    const mousePy = cy(my) + cell / 2;
    drawLanternAndMotes(
      p,
      mousePx,
      mousePy,
      this.facing,
      cell,
      spriteUnit,
      this.simMs,
      false
    );
    const sprite = (this.stepFrame ? MOUSE_STEP : MOUSE)[this.facing];
    drawSpriteCentered(p, sprite, mousePx, mousePy, spriteUnit);

    // Owl on the corner post.
    if (this.mode.owl) {
      const awake = this.owl.lit !== null || this.owl.warn !== null;
      drawSpriteCentered(
        p,
        awake ? OWL : OWL_RESTING,
        cx(-0.35),
        cy(-0.35),
        spriteUnit
      );
    }

    if (this.flash > 0) {
      p.rect(
        x,
        y,
        cell * this.maze.w,
        cell * this.maze.h,
        0xff6b6b,
        this.flash * 0.35
      );
    }
  }
}
