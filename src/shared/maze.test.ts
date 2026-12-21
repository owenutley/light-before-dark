import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  distancesFrom,
  generateMaze,
  replayMoves,
  cellIndex,
  DIRS,
  DIR_LIST,
  hasWall,
  tryStep,
  type Dir,
} from './maze.ts';
import { MODES, MODE_IDS } from './modes.ts';
import { computeVision, allWallEdges, edgeOf, cellWallEdges } from './vision.ts';
import { owlAt, stepCat, type CatState } from './creatures.ts';
import { rngFromString } from './rng.ts';
import { starsFor, NIGHTFALL_MS } from './scoring.ts';
import { addDays, daysBetween, weekdayOf } from './dates.ts';

const seeds = Array.from({ length: 200 }, (_, i) => `seed-${i}`);

test('same seed gives the same maze', () => {
  const a = generateMaze({ seed: 'abc', size: 9, braid: 0.2 });
  const b = generateMaze({ seed: 'abc', size: 9, braid: 0.2 });
  assert.deepEqual(a, b);
});

test('every maze starts in the center, is fully connected, and has a border exit', () => {
  for (const id of MODE_IDS) {
    const mode = MODES[id];
    for (const seed of seeds) {
      const { maze, shortest, catHome } = generateMaze({
        seed,
        size: mode.size,
        braid: mode.braid,
      });
      assert.equal(maze.w % 2, 1);
      assert.deepEqual(maze.start, {
        x: (maze.w - 1) / 2,
        y: (maze.h - 1) / 2,
      });
      const dist = distancesFrom(maze, maze.start);
      assert.ok(
        dist.every((d) => d >= 0),
        'all cells reachable'
      );
      const { exit } = maze;
      const nx = exit.x + DIRS[exit.dir].dx;
      const ny = exit.y + DIRS[exit.dir].dy;
      assert.ok(
        nx < 0 || ny < 0 || nx >= maze.w || ny >= maze.h,
        'exit points outside'
      );
      assert.equal(tryStep(maze, exit, exit.dir).kind, 'escaped');
      assert.ok(
        shortest >= maze.w - 1,
        `exit is not trivially close (${shortest})`
      );
      const catDist = dist[cellIndex(maze, catHome.x, catHome.y)] ?? 0;
      assert.ok(catDist >= 4, 'cat starts away from the mouse');
    }
  }
});

const solve = (seed: string): { moves: string; size: number } => {
  const { maze } = generateMaze({ seed, size: 9, braid: 0.2 });
  // Walk the shortest path back from the exit using distances.
  const dist = distancesFrom(maze, maze.start);
  const path: Dir[] = [maze.exit.dir];
  let cur = { x: maze.exit.x, y: maze.exit.y };
  while (cur.x !== maze.start.x || cur.y !== maze.start.y) {
    const d = dist[cellIndex(maze, cur.x, cur.y)] ?? 0;
    const back = DIR_LIST.find((dir) => {
      const r = tryStep(maze, cur, dir);
      return (
        r.kind === 'moved' && dist[cellIndex(maze, r.to.x, r.to.y)] === d - 1
      );
    });
    if (!back) throw new Error('no way back');
    const r = tryStep(maze, cur, back);
    assert.equal(r.kind, 'moved');
    if (r.kind !== 'moved') break;
    path.unshift(DIRS[back].opposite);
    cur = r.to;
  }
  return { moves: path.join(''), size: maze.w };
};

test('replay accepts the shortest path and rejects cheats', () => {
  for (const seed of seeds.slice(0, 50)) {
    const { maze, shortest } = generateMaze({ seed, size: 9, braid: 0.2 });
    const { moves } = solve(seed);
    const ok = replayMoves(maze, moves);
    assert.deepEqual(ok, { valid: true, escaped: true, steps: shortest });
    assert.equal(replayMoves(maze, `X${moves}`).escaped, true);
    assert.equal(
      replayMoves(maze, `${moves}U`).valid,
      false,
      'nothing after escaping'
    );
    assert.equal(replayMoves(maze, moves.slice(0, -1)).escaped, false);
    assert.equal(replayMoves(maze, 'Q').valid, false);
  }
});

test('vision never shows more than the real walls', () => {
  for (const id of MODE_IDS) {
    const mode = MODES[id];
    const { maze } = generateMaze({
      seed: id,
      size: mode.size,
      braid: mode.braid,
    });
    const real = allWallEdges(maze);
    const v = computeVision(maze, mode, maze.start, 'U');
    for (const e of v.edges) assert.ok(real.has(e));
    assert.equal(v.cells.get(cellIndex(maze, maze.start.x, maze.start.y)), 1);
  }
});

test('hall vision shows side walls along the hall up to the end wall', () => {
  const { maze } = generateMaze({ seed: 'hall-sides', size: 9, braid: 0.1 });
  const v = computeVision(maze, MODES.hall, maze.start, 'U');
  for (const dir of ['U', 'R', 'D', 'L'] as const) {
    const sides =
      dir === 'U' || dir === 'D' ? (['L', 'R'] as const) : (['U', 'D'] as const);
    let cur = maze.start;
    for (let step = 1; step < 64; step++) {
      const res = tryStep(maze, cur, dir);
      if (res.kind !== 'moved') break;
      cur = res.to;
      for (const side of sides) {
        if (hasWall(maze, cur.x, cur.y, side)) {
          assert.ok(v.edges.has(edgeOf(maze, cur.x, cur.y, side)));
        }
      }
    }
  }
});

test('xray vision sees all 8 surrounding cells and their walls regardless of walls', () => {
  const { maze } = generateMaze({ seed: 'xray-test', size: 9, braid: 0.1 });
  const v = computeVision(maze, MODES.xray, maze.start, 'U');
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = maze.start.x + dx;
      const ny = maze.start.y + dy;
      assert.ok((v.cells.get(cellIndex(maze, nx, ny)) ?? 0) > 0);
      for (const edge of cellWallEdges(maze, nx, ny)) {
        assert.ok(v.edges.has(edge));
      }
    }
  }
});

test('owl sweeps every line and rests between sweeps', () => {
  const seen = new Set<string>();
  let rested = false;
  for (let ms = 0; ms < 60_000; ms += 50) {
    const s = owlAt(ms, 9);
    if (s.lit) seen.add(`${s.lit.axis}${s.lit.index}`);
    else rested = true;
  }
  assert.equal(seen.size, 18);
  assert.ok(rested);
  assert.equal(
    owlAt(0, 9).lit,
    null,
    'the run never starts with the owl on you'
  );
});

test('cat stays inside the maze', () => {
  const { maze, catHome } = generateMaze({ seed: 'cat', size: 9, braid: 0.45 });
  const rng = rngFromString('cat');
  let cat: CatState = { ...catHome, dir: 'U' };
  for (let i = 0; i < 500; i++) {
    cat = stepCat(maze, cat, maze.start, rng);
    assert.ok(cat.x >= 0 && cat.y >= 0 && cat.x < maze.w && cat.y < maze.h);
  }
});

test('stars follow the clock', () => {
  assert.equal(starsFor(25_000, 'escaped'), 3);
  assert.equal(starsFor(59_999, 'escaped'), 3);
  assert.equal(starsFor(60_000, 'escaped'), 2);
  assert.equal(starsFor(119_999, 'escaped'), 2);
  assert.equal(starsFor(150_000, 'escaped'), 1);
  assert.equal(starsFor(NIGHTFALL_MS, 'night'), 0);
});

test('date helpers', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(daysBetween('2026-12-05', '2026-12-12'), 7);
  assert.equal(weekdayOf('2026-12-06'), 0);
});

test('eastern time handles daylight saving', async () => {
  const { easternNow } = await import('./dates.ts');
  // 12:30 UTC in December is 7:30 EST.
  assert.deepEqual(easternNow(new Date('2026-12-07T12:30:00Z')), {
    key: '2026-12-07',
    hour: 7,
    minute: 30,
  });
  // 11:30 UTC in July is 7:30 EDT.
  assert.deepEqual(easternNow(new Date('2026-07-07T11:30:00Z')), {
    key: '2026-07-07',
    hour: 7,
    minute: 30,
  });
  // 03:00 UTC is still the previous evening in New York.
  assert.equal(easternNow(new Date('2026-12-08T03:00:00Z')).key, '2026-12-07');
});
