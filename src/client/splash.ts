import { requestExpandedMode } from '@devvit/web/client';
import type { InitResponse } from '../shared/api';
import { MODES, type ModeId } from '../shared/modes';
import { formatTime, sunPhrase } from '../shared/scoring';
import { drawTextCentered, textWidth } from './lib/font';
import { canvasPainter, lerpColor, spriteSvg } from './lib/paint';
import { ModePreview } from './lib/preview';
import { daylight, drawSky } from './lib/sky';
import { STAR_OFF, STAR_ON } from './lib/sprites';

const canvas = document.querySelector<HTMLCanvasElement>('#scene');
const content = document.querySelector<HTMLElement>('.content');
const kicker = document.querySelector<HTMLElement>('#kicker');
const modeName = document.querySelector<HTMLElement>('#mode');
const status = document.querySelector<HTMLElement>('#status');
const button = document.querySelector<HTMLButtonElement>('#play');

let preview: ModePreview | null = null;
let skyMs = 16_000;
let rafId: number | null = null;
let lastFrame = 0;
let isIntersecting = true;
let isDocVisible = !document.hidden;

const reducedMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const shouldAnimate = (): boolean =>
  !reducedMotion() && isIntersecting && isDocVisible;

const setPreviewMode = (modeId: ModeId): void => {
  if (preview?.mode.id === modeId) return;
  preview = new ModePreview(modeId);
};

const draw = (now = 0): void => {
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
  drawSky(p, 0, 0, w, skyH, skyMs, unit, now);

  // Title, sized to fit.
  const title = 'LIGHT BEFORE DARK';
  let titleUnit = Math.max(2, Math.floor((w * 0.86) / textWidth(title, 1)));
  titleUnit = Math.min(titleUnit, Math.max(2, Math.floor(skyH / 18)));
  const titleY = Math.round(w < 520 ? Math.min(skyH * 0.1, 18) : skyH * 0.16);
  drawTextCentered(
    p,
    title,
    w / 2,
    titleY,
    titleUnit,
    0xfff4d6,
    0x2a1830
  );

  if (preview) {
    if (w >= 520) {
      const bandTop = Math.max(titleY + titleUnit * 8 + 10, Math.round(h * 0.42));
      const size = Math.min(Math.round(h * 0.48), Math.round(w * 0.34), h - bandTop - 16);
      const drawn = Math.floor(size / 7) * 7;
      const py = Math.round(bandTop + (h - bandTop - drawn) / 2);
      preview.draw(p, Math.round(w * 0.93 - drawn), py, size, unit, light);
    } else {
      const titleBottom = titleY + titleUnit * 8;
      const contentH = content?.getBoundingClientRect().height ?? 130;
      const top = titleBottom + 8;
      const bottom = h - contentH - 8;
      const availH = Math.max(0, bottom - top);
      const availW = Math.round(w * 0.72);
      const size = Math.min(availH, availW, 224);
      const cell = Math.floor(size / 7);
      if (cell >= 7) {
        const drawn = cell * 7;
        preview.draw(
          p,
          Math.round((w - drawn) / 2),
          Math.round(top + (availH - drawn) / 2),
          size,
          unit,
          light
        );
      }
    }
  }
};

const stopLoop = (): void => {
  if (rafId === null) return;
  window.cancelAnimationFrame(rafId);
  rafId = null;
};

const tick = (now: number): void => {
  if (!shouldAnimate()) {
    rafId = null;
    return;
  }
  const delta = lastFrame ? now - lastFrame : 0;
  lastFrame = now;
  if (preview && delta > 0) preview.update(delta);
  draw(now);
  rafId = window.requestAnimationFrame(tick);
};

const startLoop = (): void => {
  if (rafId !== null) return;
  lastFrame = performance.now();
  draw(lastFrame);
  if (shouldAnimate()) {
    rafId = window.requestAnimationFrame(tick);
  }
};

const syncPlayback = (): void => {
  if (!preview) return;
  if (shouldAnimate()) startLoop();
  else stopLoop();
};

document.addEventListener('visibilitychange', () => {
  isDocVisible = !document.hidden;
  syncPlayback();
});

if ('IntersectionObserver' in window && canvas) {
  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];
      if (!entry) return;
      isIntersecting = entry.isIntersecting;
      syncPlayback();
    },
    { threshold: 0.01 }
  );
  observer.observe(canvas);
}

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
    const parts: string[] = [mode.tagline];
    if (init.players > 0) {
      const counts = `${init.escaped} of ${init.players} ${init.players === 1 ? 'mouse' : 'mice'} escaped`;
      const fastest =
        typeof init.fastestMs === 'number'
          ? `Fastest: ${formatTime(init.fastestMs)}`
          : null;
      parts.push(fastest ? `${counts} · ${fastest}` : `${counts}.`);
    }
    status.textContent = parts.join(' ');
  }
  if (button) {
    button.textContent = label;
    button.disabled = false;
  }
  setPreviewMode(puzzle.modeId);
  startLoop();
};

button?.addEventListener('click', (event) =>
  requestExpandedMode(event, 'game')
);
window.addEventListener('resize', () => draw(performance.now()));
draw();

fetch('/api/init')
  .then(async (response) => {
    const data: InitResponse = await response.json();
    if (!response.ok || data.type !== 'init') throw new Error('bad init');
    render(data);
  })
  .catch(() => {
    if (status) status.textContent = '';
    if (button) button.disabled = false;
    setPreviewMode('glow');
    startLoop();
  });
