import { NIGHTFALL_MS, THREE_STAR_MS, TWO_STAR_MS } from '../../shared/scoring';
import { clamp01, lerpColor, piecewise, type Painter } from './paint';

// The sky is the timer. The sun sits on the ridge at the end of the 3-star
// window, is half set during the 2-star window, and is gone by the 1-star
// window, leaving only a glow over the mountain until nightfall.

type SkyStop = readonly [number, number, number, number];
// [ms, top color, horizon color, mountain light]
const SKY: readonly SkyStop[] = [
  [0, 0x4f9be0, 0xbfe6f7, 1],
  [THREE_STAR_MS * 0.7, 0x5d8fdb, 0xf3d79a, 0.95],
  [THREE_STAR_MS, 0x6a7fd0, 0xf6b26b, 0.85],
  [(THREE_STAR_MS + TWO_STAR_MS) / 2, 0x51509f, 0xef8a5b, 0.7],
  [TWO_STAR_MS, 0x34337a, 0xd8645a, 0.55],
  [(TWO_STAR_MS + NIGHTFALL_MS) / 2, 0x1e1c52, 0x7d3d6c, 0.35],
  [NIGHTFALL_MS, 0x090a1e, 0x17143a, 0.15],
];

const colorAt = (ms: number, index: 1 | 2): number => {
  for (let i = 1; i < SKY.length; i++) {
    const prev = SKY[i - 1];
    const next = SKY[i];
    if (!prev || !next) continue;
    if (ms <= next[0])
      return lerpColor(
        prev[index],
        next[index],
        (ms - prev[0]) / (next[0] - prev[0])
      );
  }
  return SKY[SKY.length - 1]?.[index] ?? 0;
};

/** 0..1 overall daylight, for dimming the ground around the maze. */
export const daylight = (ms: number): number =>
  piecewise(
    SKY.map((s): readonly [number, number] => [s[0], s[3]]),
    ms
  );

const ridge = (t: number): number => {
  // 0..1 height of the far ridge across the width; the big peak sits under the sun.
  const peak = Math.max(0, 1 - Math.abs(t - 0.68) * 3.2);
  return (
    0.34 + 0.42 * peak + 0.08 * Math.sin(t * 17) + 0.05 * Math.sin(t * 41 + 1)
  );
};

const nearRidge = (t: number): number =>
  0.2 + 0.1 * Math.sin(t * 9 + 2) + 0.05 * Math.sin(t * 23);

const STARS = Array.from({ length: 40 }, (_, i) => ({
  x: ((i * 7919) % 997) / 997,
  y: ((i * 104729) % 991) / 991,
  twinkle: i % 5,
}));

export const drawSky = (
  p: Painter,
  x: number,
  y: number,
  w: number,
  h: number,
  ms: number,
  unit: number,
  timeMs = 0
): void => {
  const top = colorAt(ms, 1);
  const horizon = colorAt(ms, 2);

  // Banded gradient.
  const band = unit * 3;
  for (let by = 0; by < h; by += band) {
    p.rect(
      x,
      y + by,
      w,
      Math.min(band, h - by),
      lerpColor(top, horizon, by / h)
    );
  }

  // Stars come out as the light goes.
  const starAlpha = clamp01((ms - TWO_STAR_MS) / (NIGHTFALL_MS - TWO_STAR_MS));
  if (starAlpha > 0) {
    for (const s of STARS) {
      const blink = Math.floor(timeMs / 400 + s.twinkle) % 7 === 0 ? 0.4 : 1;
      p.rect(
        x + Math.floor((s.x * w) / unit) * unit,
        y + Math.floor((s.y * h * 0.6) / unit) * unit,
        unit,
        unit,
        0xfff6d8,
        starAlpha * blink
      );
    }
  }

  // Sun position: high, then resting on the ridge, then gone behind it.
  const sunX = x + w * 0.68;
  const r = Math.max(unit * 3, Math.round((h * 0.14) / unit) * unit);
  const ridgeTop = y + h - ridge(0.68) * h;
  const sunY = piecewise(
    [
      [0, y + h * 0.22],
      [THREE_STAR_MS, ridgeTop - r],
      [TWO_STAR_MS, ridgeTop + r + unit],
      [NIGHTFALL_MS, ridgeTop + r * 3],
    ],
    ms
  );
  const sunColor = lerpColor(0xfff0a0, 0xff8a3c, clamp01(ms / TWO_STAR_MS));
  const glowAlpha =
    0.18 * (1 - clamp01((ms - TWO_STAR_MS) / (NIGHTFALL_MS - TWO_STAR_MS)));
  drawDisc(p, sunX, sunY, r * 2, unit, sunColor, glowAlpha);
  drawDisc(p, sunX, sunY, r, unit, sunColor, 1);

  // Mountains.
  const light = daylight(ms);
  const far = lerpColor(0x1d1630, 0x6a6aa8, light);
  const near = lerpColor(0x0f0c1c, 0x3e5a52, light);
  for (let cx = 0; cx < w; cx += unit) {
    const t = cx / w;
    const farH = Math.round((ridge(t) * h) / unit) * unit;
    p.rect(x + cx, y + h - farH, unit, farH, far);
    const nearH = Math.round((nearRidge(t) * h) / unit) * unit;
    p.rect(x + cx, y + h - nearH, unit, nearH, near);
  }
  // A thin rim of light along the ridge while the sun is just behind it.
  const rim =
    clamp01((ms - THREE_STAR_MS) / (TWO_STAR_MS - THREE_STAR_MS)) *
    (1 - clamp01((ms - TWO_STAR_MS) / (NIGHTFALL_MS - TWO_STAR_MS)));
  if (rim > 0) {
    for (let cx = 0; cx < w; cx += unit) {
      const t = cx / w;
      const near =
        Math.abs(t - 0.68) < 0.18 ? 1 - Math.abs(t - 0.68) / 0.18 : 0;
      if (near <= 0) continue;
      const farH = Math.round((ridge(t) * h) / unit) * unit;
      p.rect(x + cx, y + h - farH, unit, unit, 0xffb26b, rim * near);
    }
  }
};

const drawDisc = (
  p: Painter,
  cx: number,
  cy: number,
  r: number,
  unit: number,
  color: number,
  alpha: number
): void => {
  if (alpha <= 0) return;
  for (let dy = -r; dy < r; dy += unit) {
    const mid = dy + unit / 2;
    const half =
      Math.floor(Math.sqrt(Math.max(0, r * r - mid * mid)) / unit) * unit;
    if (half <= 0) continue;
    p.rect(
      Math.round((cx - half) / unit) * unit,
      Math.round((cy + dy) / unit) * unit,
      half * 2,
      unit,
      color,
      alpha
    );
  }
};
