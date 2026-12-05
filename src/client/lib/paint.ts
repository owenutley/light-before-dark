// Everything in the game is drawn as solid rectangles on a pixel grid, so the
// same art code runs on a plain canvas (splash) and on Phaser Graphics (game).

export type Painter = {
  rect: (
    x: number,
    y: number,
    w: number,
    h: number,
    color: number,
    alpha?: number
  ) => void;
};

export const hex = (color: number): string =>
  `#${color.toString(16).padStart(6, '0')}`;

export const canvasPainter = (ctx: CanvasRenderingContext2D): Painter => ({
  rect: (x, y, w, h, color, alpha = 1) => {
    if (alpha <= 0) return;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.fillStyle = hex(color);
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    ctx.globalAlpha = 1;
  },
});

export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;

export const clamp01 = (t: number): number => Math.max(0, Math.min(1, t));

export const lerpColor = (a: number, b: number, t: number): number => {
  const k = clamp01(t);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, k));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, k));
  const bl = Math.round(lerp(a & 255, b & 255, k));
  return (r << 16) | (g << 8) | bl;
};

/** Piecewise linear lookup over sorted [at, value] stops. */
export const piecewise = (
  stops: readonly (readonly [number, number])[],
  at: number
): number => {
  const first = stops[0];
  if (!first) return 0;
  if (at <= first[0]) return first[1];
  for (let i = 1; i < stops.length; i++) {
    const prev = stops[i - 1];
    const next = stops[i];
    if (!prev || !next) continue;
    if (at <= next[0])
      return lerp(prev[1], next[1], (at - prev[0]) / (next[0] - prev[0]));
  }
  return stops[stops.length - 1]?.[1] ?? first[1];
};

export type PixelSprite = { rows: string[]; palette: Record<string, number> };

export const spriteSize = (sprite: PixelSprite): { w: number; h: number } => ({
  w: sprite.rows[0]?.length ?? 0,
  h: sprite.rows.length,
});

export const drawSprite = (
  p: Painter,
  sprite: PixelSprite,
  x: number,
  y: number,
  unit: number,
  alpha = 1,
  only?: string
): void => {
  sprite.rows.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      const ch = row.charAt(rx);
      if (ch === '.' || (only && !only.includes(ch))) continue;
      const color = sprite.palette[ch];
      if (color === undefined) continue;
      p.rect(x + rx * unit, y + ry * unit, unit, unit, color, alpha);
    }
  });
};

/** Draw with the sprite centered on (cx, cy). */
export const drawSpriteCentered = (
  p: Painter,
  sprite: PixelSprite,
  cx: number,
  cy: number,
  unit: number,
  alpha = 1,
  only?: string
): void => {
  const { w, h } = spriteSize(sprite);
  drawSprite(
    p,
    sprite,
    Math.round(cx - (w * unit) / 2),
    Math.round(cy - (h * unit) / 2),
    unit,
    alpha,
    only
  );
};

export const mirrorSprite = (sprite: PixelSprite): PixelSprite => ({
  palette: sprite.palette,
  rows: sprite.rows.map((row) => row.split('').reverse().join('')),
});

/** Rotate a quarter turn clockwise. */
export const rotateSprite = (sprite: PixelSprite): PixelSprite => {
  const { w, h } = spriteSize(sprite);
  const rows: string[] = [];
  for (let x = 0; x < w; x++) {
    let row = '';
    for (let y = h - 1; y >= 0; y--) row += sprite.rows[y]?.charAt(x) ?? '.';
    rows.push(row);
  }
  return { palette: sprite.palette, rows };
};

/** Crisp SVG markup for UI icons. */
export const spriteSvg = (
  sprite: PixelSprite,
  size: number,
  label = ''
): string => {
  const { w, h } = spriteSize(sprite);
  let rects = '';
  sprite.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = sprite.palette[row.charAt(x)];
      if (color === undefined) continue;
      rects += `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${hex(color)}"/>`;
    }
  });
  const a11y = label
    ? `role="img" aria-label="${label}"`
    : 'aria-hidden="true"';
  return `<svg ${a11y} viewBox="0 0 ${w} ${h}" width="${size}" height="${Math.round((size * h) / w)}" shape-rendering="crispEdges">${rects}</svg>`;
};
