import { requestExpandedMode } from '@devvit/web/client';
import type { InitResponse } from '../shared/api';
import { generateMaze } from '../shared/maze';
import { MODES } from '../shared/modes';
import { formatTime, sunPhrase } from '../shared/scoring';
import { computeVision, edgeLine, allWallEdges } from '../shared/vision';
import { drawTextCentered, textWidth } from './lib/font';
import {
  canvasPainter,
  drawSpriteCentered,
  lerpColor,
  spriteSvg,
  type Painter,
} from './lib/paint';
import { daylight, drawSky } from './lib/sky';
import { MOUSE, STAR_OFF, STAR_ON } from './lib/sprites';

const canvas = document.querySelector<HTMLCanvasElement>('#scene');
const kicker = document.querySelector<HTMLElement>('#kicker');
const modeName = document.querySelector<HTMLElement>('#mode');
const tagline = document.querySelector<HTMLElement>('#tagline');
const status = document.querySelector<HTMLElement>('#status');
const button = document.querySelector<HTMLButtonElement>('#play');

// A decorative maze (not today's) for the landscape.
const decor = generateMaze({ seed: 'splash-decor', size: 7, braid: 0.1 });
const decorVision = computeVision(
  decor.maze,
  MODES.glow,
  decor.maze.start,
  'R'
);
const decorEdges = allWallEdges(decor.maze);

let skyMs = 40_000;

const drawDecorMaze = (
  p: Painter,
  x: number,
  y: number,
  size: number,
  unit: number,
  light: number
): void => {
  const { maze } = decor;
  const cell = Math.floor(size / maze.w);
  p.rect(x, y, cell * maze.w, cell * maze.h, 0x07060c);
  decorVision.cells.forEach((level, i) => {
    const cx = i % maze.w;
    const cy = Math.floor(i / maze.w);
    p.rect(x + cx * cell, y + cy * cell, cell, cell, 0x3d3556, level);
  });
  const t = Math.max(2, unit);
  for (const edge of decorEdges) {
    const line = edgeLine(maze, edge);
    const outer =
      line.x1 === 0 && line.x2 === 0
        ? true
        : line.y1 === 0 && line.y2 === 0
          ? true
          : line.x1 === maze.w || line.y1 === maze.h;
    const visible = outer || decorVision.edges.has(edge);
    if (!visible) continue;
    p.rect(
      x + line.x1 * cell - t / 2,
      y + line.y1 * cell - t / 2,
      (line.x2 - line.x1) * cell + t,
      (line.y2 - line.y1) * cell + t,
      outer ? lerpColor(0x3a3446, 0xb3a487, light) : 0xd0cae2
    );
  }
  const start = maze.start;
  drawSpriteCentered(
    p,
    MOUSE.R,
    x + (start.x + 0.5) * cell,
    y + (start.y + 0.5) * cell,
    cell / 18
  );
};

const draw = (): void => {
  if (!canvas) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const p = canvasPainter(ctx);
  const unit = Math.max(2, Math.round(Math.min(w, h * 1.6) / 180));
  const skyH = Math.round(h * 0.5);
  const light = daylight(skyMs);

  p.rect(0, skyH, w, h - skyH, lerpColor(0x0d1016, 0x5f8c43, light));
  for (let i = 0; i < 160; i++) {
    const sx =
      Math.floor(((((i * 7919) % 1009) / 1009) * w) / unit / 2) * unit * 2;
    const sy =
      skyH +
      Math.floor(((((i * 104729) % 1013) / 1013) * (h - skyH)) / unit / 2) *
        unit *
        2;
    p.rect(
      sx,
      sy,
      unit * 2,
      unit * 2,
      lerpColor(0x090b10, i % 2 ? 0x86b45c : 0x4f7a35, light)
    );
  }
  drawSky(p, 0, 0, w, skyH, skyMs, unit);

  // Title, sized to fit.
  const title = 'LIGHT BEFORE DARK';
  let titleUnit = Math.max(2, Math.floor((w * 0.86) / textWidth(title, 1)));
  titleUnit = Math.min(titleUnit, Math.max(2, Math.floor(skyH / 18)));
  drawTextCentered(
    p,
    title,
    w / 2,
    Math.round(skyH * 0.16),
    titleUnit,
    0xfff4d6,
    0x2a1830
  );

  if (w >= 520) {
    const size = Math.min(Math.round(h * 0.4), Math.round(w * 0.28));
    drawDecorMaze(
      p,
      Math.round(w * 0.06),
      skyH - Math.round(size * 0.35),
      size,
      unit,
      light
    );
  }
};

const starRow = (count: number): string => {
  let html = '';
  for (let i = 0; i < 3; i++)
    html += spriteSvg(i < count ? STAR_ON : STAR_OFF, 22);
  return `<span class="stars">${html}</span>`;
};

const render = (init: InitResponse): void => {
  const { puzzle } = init;
  const mode = MODES[puzzle.modeId];
  if (kicker)
    kicker.textContent = puzzle.isTest
      ? 'Test maze'
      : `Day ${puzzle.number} - ${puzzle.dateLabel}`;
  if (modeName) modeName.textContent = mode.name;
  if (tagline) tagline.textContent = mode.tagline;

  let label = 'Enter the maze';
  if (init.status === 'done' && init.result) {
    const r = init.result;
    skyMs = r.elapsedMs;
    label = 'See results';
    if (status) {
      status.innerHTML =
        r.outcome === 'escaped'
          ? `${starRow(r.stars)}<span>You made it out in ${formatTime(r.elapsedMs)} ${sunPhrase(r.stars)}.</span>`
          : '<span>The sun set on you today. A new maze goes up tomorrow morning.</span>';
    }
  } else if (init.status === 'playing') {
    skyMs = init.elapsedMs;
    label = 'Keep going';
    if (status)
      status.textContent =
        'You are still in there, and the sun is still setting.';
  } else if (status) {
    status.textContent =
      init.players > 0
        ? `${init.escaped} of ${init.players} ${init.players === 1 ? 'mouse' : 'mice'} made it out today.`
        : 'Be the first one out today.';
  }
  if (button) {
    button.textContent = label;
    button.disabled = false;
  }
  draw();
};

button?.addEventListener('click', (event) =>
  requestExpandedMode(event, 'game')
);
window.addEventListener('resize', draw);
draw();

fetch('/api/init')
  .then(async (response) => {
    const data: InitResponse = await response.json();
    if (!response.ok || data.type !== 'init') throw new Error('bad init');
    render(data);
  })
  .catch(() => {
    if (status) status.textContent = 'A new maze goes up every morning.';
    if (button) button.disabled = false;
  });
