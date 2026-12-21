import Phaser from 'phaser';
import type { Puzzle } from '../../shared/api';
import {
  CAT_STEP_MS,
  catSeesMouse,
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
  shortestPath,
  tryStep,
  type Cell,
  type Dir,
  type Maze,
} from '../../shared/maze';
import { MODES, type Mode } from '../../shared/modes';
import { rngFromString, type Rng } from '../../shared/rng';
import { NIGHTFALL_MS, type Outcome } from '../../shared/scoring';
import {
  allWallEdges,
  cellWallEdges,
  computeVision,
  edgeOf,
  type Vision,
} from '../../shared/vision';
import {
  MAZE_COLORS,
  drawBeveledWall,
  drawExitMeadow,
  drawLanternAndMotes,
  litFloorColor,
  outerWallColors,
} from '../lib/mazeArt';
import {
  clamp01,
  drawSpriteCentered,
  lerpColor,
  type Painter,
} from '../lib/paint';
import { daylight, drawSky } from '../lib/sky';
import {
  CAT,
  CAT_EYES,
  MOUSE,
  MOUSE_STEP,
  OWL,
  OWL_RESTING,
  PAW,
} from '../lib/sprites';

export type RunEnd = {
  outcome: Outcome;
  moves: string;
  elapsedMs: number;
  steps: number;
};

export type SceneHooks = {
  onTick: (elapsedMs: number) => void;
  onEnd: (end: RunEnd) => void;
  onCaught: (by: 'cat' | 'owl') => void;
  /** Pixels at the top covered by the HUD. */
  topReserve: () => number;
};

export type SceneSetup = {
  puzzle: Puzzle;
  hooks: SceneHooks;
  onReady: () => void;
};

type Phase = 'ready' | 'playing' | 'escaping' | 'ended' | 'review';

type Layout = {
  width: number;
  height: number;
  skyH: number;
  skyUnit: number;
  cell: number;
  unit: number;
  /** Top-left of the maze interior. */
  mx: number;
  my: number;
};

type Point = { x: number; y: number };

const MOVE_MS = 95;
const OWL_MEMORY_MS = 1400;

export class PlayScene extends Phaser.Scene {
  private puzzle!: Puzzle;
  private maze!: Maze;
  private mode!: Mode;
  private hooks!: SceneHooks;
  private onReady: () => void = () => {};
  private g!: Phaser.GameObjects.Graphics;
  private layoutInfo!: Layout;

  private phase: Phase = 'ready';
  private baseElapsed = 0;
  private startedAt = 0;
  private frozenElapsed = 0;

  private pos: Cell = { x: 0, y: 0 };
  private drawPos: Point = { x: 0, y: 0 };
  private facing: Dir = 'U';
  private stepFrame = false;
  private moving = false;
  private queued: Dir | null = null;
  private inputLockedUntil = 0;
  private bump: Point = { x: 0, y: 0 };
  private bumpEdge: number | null = null;
  private bumpFlash = 0;
  private moves: string[] = [];
  private steps = 0;

  private vision!: Vision;
  private remembered = new Set<number>();
  private owlSeen = new Map<number, number>();
  private visited = new Set<number>();
  private outerEdges = new Set<number>();
  private allEdges = new Set<number>();
  private optimalPath: Cell[] = [];
  private exitSpill: { cell: Cell; level: number }[] = [];

  private cat: CatState | null = null;
  private catDraw: Point = { x: 0, y: 0 };
  private catRng!: Rng;
  private catClock = 0;

  private owl: OwlState = { lit: null, warn: null };
  private flash = 0;
  private flashColor = 0xffffff;
  private reviewElapsed = 0;
  private speckles: { x: number; y: number; shade: number }[] = [];
  private swipeStart: Point | null = null;

  constructor(key = 'play') {
    super(key);
  }

  init(setup: SceneSetup): void {
    this.puzzle = setup.puzzle;
    this.maze = setup.puzzle.maze;
    this.mode = MODES[setup.puzzle.modeId];
    this.hooks = setup.hooks;
    this.onReady = setup.onReady;
    this.catRng = rngFromString(`${setup.puzzle.key}:cat`);
  }

  create(): void {
    this.g = this.add.graphics();
    this.allEdges = allWallEdges(this.maze);
    this.outerEdges = this.computeOuterEdges();
    this.optimalPath = shortestPath(this.maze);
    this.exitSpill = this.computeExitSpill();
    this.resetMouse();
    if (this.mode.cat) this.resetCat();
    this.computeLayout();
    // The scale manager outlives this scene (practice replays swap scenes),
    // so drop the listener when the scene goes away.
    const onResize = (): void => this.computeLayout();
    this.scale.on('resize', onResize);
    this.events.once('destroy', () => this.scale.off('resize', onResize));
    this.setupInput();
    this.onReady();
  }

  // ------------------------------------------------------------ public API

  startRun(alreadyElapsedMs: number): void {
    this.baseElapsed = alreadyElapsedMs;
    this.startedAt = performance.now();
    this.phase = 'playing';
  }

  /** Show the whole maze in daylight, after the run is over. */
  showReview(elapsedMs: number, escaped: boolean): void {
    this.phase = 'review';
    this.reviewElapsed = elapsedMs;
    if (escaped) {
      const out = this.outsideExit(1);
      this.pos = this.maze.exit;
      this.drawPos = { x: out.x, y: out.y };
      this.facing = this.maze.exit.dir;
    }
  }

  /** Sky position to show before the run starts (e.g. resuming). */
  setReadyElapsed(ms: number): void {
    this.baseElapsed = ms;
  }

  refreshLayout(): void {
    this.computeLayout();
  }

  move(dir: Dir): void {
    if (this.phase !== 'playing') return;
    if (this.moving || performance.now() < this.inputLockedUntil) {
      this.queued = dir;
      return;
    }
    this.doMove(dir);
  }

  elapsed(): number {
    if (this.phase === 'playing')
      return this.baseElapsed + (performance.now() - this.startedAt);
    if (this.phase === 'escaping' || this.phase === 'ended')
      return this.frozenElapsed;
    if (this.phase === 'review') return this.reviewElapsed;
    return this.baseElapsed;
  }

  // ------------------------------------------------------------ setup helpers

  private resetMouse(): void {
    this.pos = { ...this.maze.start };
    this.drawPos = { ...this.maze.start };
    this.visited.add(cellIndex(this.maze, this.pos.x, this.pos.y));
    this.refreshVision();
  }

  private resetCat(): void {
    const home = this.puzzle.catHome;
    this.cat = { x: home.x, y: home.y, dir: 'U' };
    this.catDraw = { x: home.x, y: home.y };
    this.catClock = 0;
  }

  private computeOuterEdges(): Set<number> {
    const edges = new Set<number>();
    const { w, h, exit } = this.maze;
    for (let i = 0; i < w; i++) {
      edges.add(edgeOf(this.maze, i, 0, 'U'));
      edges.add(edgeOf(this.maze, i, h - 1, 'D'));
    }
    for (let i = 0; i < h; i++) {
      edges.add(edgeOf(this.maze, 0, i, 'L'));
      edges.add(edgeOf(this.maze, w - 1, i, 'R'));
    }
    edges.delete(edgeOf(this.maze, exit.x, exit.y, exit.dir));
    return edges;
  }

  /** Daylight leaking in through the exit, straight down the first hall. */
  private computeExitSpill(): { cell: Cell; level: number }[] {
    const { exit } = this.maze;
    const inward = DIRS[exit.dir].opposite;
    const spill: { cell: Cell; level: number }[] = [
      { cell: { x: exit.x, y: exit.y }, level: 0.4 },
    ];
    let cur: Cell = exit;
    for (let i = 0; i < 2; i++) {
      const next = tryStep(this.maze, cur, inward);
      if (next.kind !== 'moved') break;
      cur = next.to;
      spill.push({ cell: cur, level: 0.24 - i * 0.1 });
    }
    return spill;
  }

  private outsideExit(distance: number): Point {
    const { exit } = this.maze;
    return {
      x: exit.x + DIRS[exit.dir].dx * distance,
      y: exit.y + DIRS[exit.dir].dy * distance,
    };
  }

  private computeLayout(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const top = this.hooks.topReserve();
    const n = this.maze.w + 2;
    const skyH = Math.max(80, Math.min(220, Math.round(height * 0.22)));
    const pad = 8;
    const availW = width - pad * 2;
    const availH = height - skyH - pad * 2;
    let cell = Math.floor(Math.min(availW, availH) / n);
    if (cell >= 32) cell = Math.floor(cell / 8) * 8;
    else if (cell >= 16) cell = Math.floor(cell / 4) * 4;
    cell = Math.max(10, cell);
    // Sprites are 16 px wide; keep whole pixels on big cells, scale smoothly on small ones.
    const unit = cell >= 32 ? Math.floor(cell / 16) : cell / 18;
    const mazePx = cell * n;
    const mx = Math.round((width - mazePx) / 2) + cell;
    const my =
      skyH + pad + Math.max(0, Math.round((availH - mazePx) / 2)) + cell;
    const skyUnit = Math.max(2, Math.round(Math.min(width, skyH * 3) / 160));
    this.layoutInfo = {
      width,
      height,
      skyH: Math.max(skyH, top),
      skyUnit,
      cell,
      unit,
      mx,
      my,
    };

    const rng = rngFromString('field');
    this.speckles = Array.from(
      { length: Math.round((width * (height - skyH)) / 900) },
      () => ({
        x: Math.floor((rng.next() * width) / unit / 2) * unit * 2,
        y:
          skyH +
          Math.floor((rng.next() * (height - skyH)) / unit / 2) * unit * 2,
        shade: rng.next(),
      })
    );
  }

  private setupInput(): void {
    const keyMap: Record<string, Dir> = {
      ArrowUp: 'U',
      ArrowDown: 'D',
      ArrowLeft: 'L',
      ArrowRight: 'R',
      w: 'U',
      s: 'D',
      a: 'L',
      d: 'R',
      W: 'U',
      S: 'D',
      A: 'L',
      D: 'R',
    };
    this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
      const dir = keyMap[event.key];
      if (!dir) return;
      event.preventDefault();
      this.move(dir);
    });

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.swipeStart = { x: pointer.x, y: pointer.y };
    });
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      const start = this.swipeStart;
      this.swipeStart = null;
      if (!start) return;
      const dx = pointer.x - start.x;
      const dy = pointer.y - start.y;
      if (Math.hypot(dx, dy) >= 24) {
        this.move(
          Math.abs(dx) > Math.abs(dy)
            ? dx > 0
              ? 'R'
              : 'L'
            : dy > 0
              ? 'D'
              : 'U'
        );
        return;
      }
      // A tap moves one step toward where you tapped.
      const { cell, mx, my } = this.layoutInfo;
      const mouseX = mx + (this.drawPos.x + 0.5) * cell;
      const mouseY = my + (this.drawPos.y + 0.5) * cell;
      const tx = pointer.x - mouseX;
      const ty = pointer.y - mouseY;
      if (Math.hypot(tx, ty) < cell * 0.5) return;
      this.move(
        Math.abs(tx) > Math.abs(ty) ? (tx > 0 ? 'R' : 'L') : ty > 0 ? 'D' : 'U'
      );
    });
  }

  // ------------------------------------------------------------ gameplay

  private refreshVision(): void {
    this.vision = computeVision(this.maze, this.mode, this.pos, this.facing);
    if (this.mode.remember)
      for (const edge of this.vision.edges) this.remembered.add(edge);
  }

  private doMove(dir: Dir): void {
    const facingChanged = this.facing !== dir;
    this.facing = dir;
    const result = tryStep(this.maze, this.pos, dir);

    if (result.kind === 'blocked') {
      if (facingChanged) this.refreshVision();
      this.bump = { x: DIRS[dir].dx * 0.12, y: DIRS[dir].dy * 0.12 };
      this.bumpEdge = edgeOf(this.maze, this.pos.x, this.pos.y, dir);
      this.bumpFlash = 1;
      this.tweens.add({ targets: this.bump, x: 0, y: 0, duration: 120 });
      return;
    }

    // Moving while the owl's gaze is on you, or into it, gets you caught.
    if (this.mode.owl) {
      const target = result.kind === 'moved' ? result.to : this.pos;
      if (
        owlCovers(this.owl.lit, this.pos) ||
        owlCovers(this.owl.lit, target)
      ) {
        this.caught('owl');
        return;
      }
    }

    this.moves.push(dir);
    this.steps++;
    this.stepFrame = !this.stepFrame;

    if (result.kind === 'escaped') {
      this.frozenElapsed = this.elapsed();
      this.phase = 'escaping';
      const out1 = this.outsideExit(1);
      const out2 = this.outsideExit(1.6);
      this.tweens.chain({
        targets: this.drawPos,
        tweens: [
          { x: out1.x, y: out1.y, duration: 160 },
          { x: out2.x, y: out2.y, duration: 260, ease: 'Sine.easeOut' },
        ],
        onComplete: () => this.finish('escaped'),
      });
      return;
    }

    if (this.cat && this.cat.x === result.to.x && this.cat.y === result.to.y) {
      this.caught('cat');
      return;
    }

    this.pos = result.to;
    this.visited.add(cellIndex(this.maze, this.pos.x, this.pos.y));
    this.refreshVision();
    this.moving = true;
    this.tweens.add({
      targets: this.drawPos,
      x: this.pos.x,
      y: this.pos.y,
      duration: MOVE_MS,
      onComplete: () => {
        this.moving = false;
        const next = this.queued;
        this.queued = null;
        if (next && this.phase === 'playing') this.move(next);
      },
    });
  }

  private caught(by: 'cat' | 'owl'): void {
    this.moves.push('X');
    this.tweens.killTweensOf(this.drawPos);
    this.moving = false;
    this.queued = null;
    this.flash = 1;
    this.flashColor = by === 'cat' ? 0xd0405a : 0xfff2c0;
    this.facing = 'U';
    this.resetMouse();
    if (this.mode.cat) this.resetCat();
    this.inputLockedUntil = performance.now() + 500;
    this.hooks.onCaught(by);
  }

  private finish(outcome: Outcome): void {
    if (this.phase === 'ended') return;
    if (outcome === 'night') this.frozenElapsed = NIGHTFALL_MS;
    this.phase = 'ended';
    this.hooks.onEnd({
      outcome,
      moves: this.moves.join(''),
      elapsedMs: this.frozenElapsed,
      steps: this.steps,
    });
  }

  override update(_time: number, delta: number): void {
    if (this.phase === 'playing') {
      const elapsed = this.elapsed();
      if (elapsed >= NIGHTFALL_MS) {
        this.frozenElapsed = NIGHTFALL_MS;
        this.finish('night');
      } else {
        if (this.mode.owl) this.updateOwl(elapsed);
        if (this.cat) this.updateCat(delta);
      }
      this.hooks.onTick(Math.min(this.elapsed(), NIGHTFALL_MS));
    }
    this.flash = Math.max(0, this.flash - delta / 400);
    this.bumpFlash = Math.max(0, this.bumpFlash - delta / 180);
    this.draw();
  }

  private updateOwl(elapsed: number): void {
    const now = performance.now();
    this.owl = owlAt(elapsed, this.maze.w);
    if (this.owl.lit) {
      const until = now + OWL_MEMORY_MS;
      for (const cell of owlLineCells(this.maze, this.owl.lit)) {
        for (const edge of cellWallEdges(this.maze, cell.x, cell.y))
          this.owlSeen.set(edge, until);
      }
    }
    for (const [edge, until] of this.owlSeen) {
      if (until <= now) this.owlSeen.delete(edge);
    }
  }

  private updateCat(delta: number): void {
    const cat = this.cat;
    if (!cat) return;
    this.catClock += delta;
    if (this.catClock < CAT_STEP_MS) return;
    this.catClock -= CAT_STEP_MS;
    const next = stepCat(this.maze, cat, this.pos, this.catRng);
    this.cat = next;
    this.tweens.add({
      targets: this.catDraw,
      x: next.x,
      y: next.y,
      duration: 220,
    });
    if (next.x === this.pos.x && next.y === this.pos.y) this.caught('cat');
  }

  // ------------------------------------------------------------ drawing

  private draw(): void {
    const g = this.g;
    g.clear();
    const p: Painter = {
      rect: (x, y, w, h, color, alpha = 1) => {
        if (alpha <= 0) return;
        g.fillStyle(color, Math.min(1, alpha));
        g.fillRect(x, y, w, h);
      },
    };
    const L = this.layoutInfo;
    const now = performance.now();
    const ms = this.elapsed();
    const light = daylight(ms);
    const review = this.phase === 'review';

    // Field around the maze, dimming with the sun.
    p.rect(
      0,
      L.skyH,
      L.width,
      L.height - L.skyH,
      lerpColor(0x0d1016, 0x6c9a4c, light)
    );
    for (const s of this.speckles) {
      p.rect(
        s.x,
        s.y,
        L.unit * 2,
        L.unit * 2,
        lerpColor(0x090b10, s.shade > 0.5 ? 0x86b45c : 0x527d38, light)
      );
    }
    drawSky(p, 0, 0, L.width, L.skyH, ms, L.skyUnit, now);

    const { cell, mx, my, unit } = L;
    const cx = (x: number): number => mx + x * cell;
    const cy = (y: number): number => my + y * cell;

    // Dark interior.
    p.rect(
      cx(0),
      cy(0),
      this.maze.w * cell,
      this.maze.h * cell,
      review ? lerpColor(0x1f1929, 0x7d6e55, light) : MAZE_COLORS.darkInterior
    );

    // Lit floor.
    const owlCells = new Map<number, number>();
    if (!review && this.owl.lit)
      for (const c of owlLineCells(this.maze, this.owl.lit))
        owlCells.set(cellIndex(this.maze, c.x, c.y), 0.55);
    if (!review) {
      for (let y = 0; y < this.maze.h; y++) {
        for (let x = 0; x < this.maze.w; x++) {
          const i = cellIndex(this.maze, x, y);
          const level = Math.max(
            this.vision.cells.get(i) ?? 0,
            owlCells.get(i) ?? 0
          );
          if (level > 0)
            p.rect(cx(x), cy(y), cell, cell, litFloorColor(level), 0.35 + 0.65 * level);
        }
      }
      // Daylight through the exit.
      for (const s of this.exitSpill)
        p.rect(
          cx(s.cell.x),
          cy(s.cell.y),
          cell,
          cell,
          MAZE_COLORS.exitSpill,
          s.level * (0.3 + 0.7 * light)
        );
      // Paw prints where you have been.
      for (const i of this.visited) {
        const x = i % this.maze.w;
        const y = Math.floor(i / this.maze.w);
        drawSpriteCentered(
          p,
          PAW,
          cx(x) + cell / 2,
          cy(y) + cell / 2,
          Math.max(1, unit),
          0.16
        );
      }
    } else {
      // Review mode: show where you walked and the shortest route out.
      for (const i of this.visited) {
        const x = i % this.maze.w;
        const y = Math.floor(i / this.maze.w);
        drawSpriteCentered(
          p,
          PAW,
          cx(x) + cell / 2,
          cy(y) + cell / 2,
          Math.max(1, unit),
          0.25
        );
      }
      const dot = Math.max(3, Math.round(cell * 0.16));
      for (const step of this.optimalPath) {
        p.rect(
          cx(step.x) + Math.round((cell - dot) / 2),
          cy(step.y) + Math.round((cell - dot) / 2),
          dot,
          dot,
          0xffcf5a,
          0.85
        );
      }
    }

    // The owl's gaze: a faint warning, then the bright line.
    if (!review && this.mode.owl) {
      const band = (line: OwlState['lit'], alpha: number): void => {
        if (!line) return;
        if (line.axis === 'row')
          p.rect(
            cx(0),
            cy(line.index),
            this.maze.w * cell,
            cell,
            0xfff2c0,
            alpha
          );
        else
          p.rect(
            cx(line.index),
            cy(0),
            cell,
            this.maze.h * cell,
            0xfff2c0,
            alpha
          );
      };
      band(this.owl.warn, 0.07);
      band(this.owl.lit, 0.22);
    }

    // Walls.
    const t = Math.max(2, Math.round(unit * 2));
    const wall = (
      edge: number,
      color: number,
      hi?: number,
      sh?: number,
      alpha = 1
    ): void => drawBeveledWall(p, this.maze, edge, cx, cy, cell, t, color, hi, sh, alpha);
    const outer = outerWallColors(light);
    if (review) {
      const inner = lerpColor(0x5a506b, 0xe8d7b0, light);
      const innerHi = lerpColor(0x766a8a, 0xfff2cf, light);
      for (const edge of this.allEdges)
        wall(
          edge,
          this.outerEdges.has(edge) ? outer.base : inner,
          this.outerEdges.has(edge) ? outer.hi : innerHi,
          this.outerEdges.has(edge) ? outer.shadow : MAZE_COLORS.wallLitShadow
        );
    } else {
      for (const edge of this.outerEdges)
        wall(edge, outer.base, outer.hi, outer.shadow);
      for (const edge of this.remembered)
        wall(edge, MAZE_COLORS.wallMemory, MAZE_COLORS.wallMemoryHi);
      for (const [edge, until] of this.owlSeen) {
        const left = (until - now) / OWL_MEMORY_MS;
        if (left > 0)
          wall(edge, MAZE_COLORS.wallOwl, undefined, undefined, clamp01(left * 1.4));
      }
      for (const edge of this.vision.edges)
        wall(
          edge,
          MAZE_COLORS.wallLit,
          MAZE_COLORS.wallLitHi,
          MAZE_COLORS.wallLitShadow
        );
      if (this.bumpFlash > 0 && this.bumpEdge !== null) {
        wall(
          this.bumpEdge,
          MAZE_COLORS.wallBump,
          MAZE_COLORS.wallLitHi,
          undefined,
          this.bumpFlash * 0.85
        );
      }
    }

    // Exit meadow & threshold posts.
    const exitCellIdx = cellIndex(this.maze, this.maze.exit.x, this.maze.exit.y);
    const exitVisible = review || this.vision.cells.has(exitCellIdx);
    drawExitMeadow(p, this.maze, cx, cy, cell, unit, light, exitVisible);

    // Cat: the whole cat when lit, otherwise just its eyes.
    if (this.cat) {
      const catCell = cellIndex(this.maze, this.cat.x, this.cat.y);
      const lit =
        review || this.vision.cells.has(catCell) || owlCells.has(catCell);
      const px = cx(this.catDraw.x) + cell / 2;
      const py = cy(this.catDraw.y) + cell / 2;
      if (lit) {
        drawSpriteCentered(p, CAT, px, py, unit);
        if (!review && catSeesMouse(this.maze, this.cat, this.pos)) {
          const u = Math.max(2, Math.round(unit));
          const ax = Math.round(px - u);
          const ay = Math.round(py - cell * 0.45);
          p.rect(ax, ay - u * 3, u * 2, u * 2, 0xff5a5a);
          p.rect(ax, ay, u * 2, u, 0xff5a5a);
        }
      } else {
        drawSpriteCentered(p, CAT, px, py, unit, 0.9, CAT_EYES);
      }
    }

    // Mouse + carried lantern.
    const mousePx = cx(this.drawPos.x + this.bump.x) + cell / 2;
    const mousePy = cy(this.drawPos.y + this.bump.y) + cell / 2;
    if (!review) {
      drawLanternAndMotes(p, mousePx, mousePy, this.facing, cell, unit, now, true);
    }
    const sprite = (this.stepFrame ? MOUSE_STEP : MOUSE)[this.facing];
    drawSpriteCentered(p, sprite, mousePx, mousePy, unit);

    // The owl watches from the corner post.
    if (this.mode.owl) {
      const awake = review || this.owl.lit !== null || this.owl.warn !== null;
      drawSpriteCentered(
        p,
        awake ? OWL : OWL_RESTING,
        cx(-0.5),
        cy(-0.5),
        unit
      );
    }

    if (this.flash > 0)
      p.rect(0, 0, L.width, L.height, this.flashColor, this.flash * 0.35);
  }
}
