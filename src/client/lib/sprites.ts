import { mirrorSprite, rotateSprite, type PixelSprite } from './paint';
import type { Dir } from '../../shared/maze';

// The mouse, seen from above, facing right.
const MOUSE_RIGHT: PixelSprite = {
  palette: {
    g: 0x4a4458,
    B: 0xbdb7cc,
    p: 0x8c5a6b,
    P: 0xf2a7b8,
    k: 0x0d0b12,
    n: 0xf07f9c,
    t: 0xd98ea0,
  },
  rows: [
    '...........pp...',
    '..........pPPp..',
    '...gggggggpPpg..',
    '..gBBBBBBBBBkBg.',
    'ttgBBBBBBBBBBBBn',
    '.tgBBBBBBBBBBBBn',
    '..gBBBBBBBBBkBg.',
    '...gggggggpPpg..',
    '..........pPPp..',
    '...........pp...',
  ],
};

// Second frame: the tail flicks the other way.
const MOUSE_RIGHT_STEP: PixelSprite = {
  palette: MOUSE_RIGHT.palette,
  rows: MOUSE_RIGHT.rows.map((row, i) => {
    if (i === 4) return '.tgBBBBBBBBBBBBn';
    if (i === 5) return 'ttgBBBBBBBBBBBBn';
    return row;
  }),
};

const facings = (right: PixelSprite): Record<Dir, PixelSprite> => {
  const down = rotateSprite(right);
  const left = mirrorSprite(right);
  const up = rotateSprite(rotateSprite(down));
  return { R: right, D: down, L: left, U: up };
};

export const MOUSE: Record<Dir, PixelSprite> = facings(MOUSE_RIGHT);
export const MOUSE_STEP: Record<Dir, PixelSprite> = facings(MOUSE_RIGHT_STEP);

export const CAT: PixelSprite = {
  palette: {
    k: 0x141118,
    K: 0x2e2937,
    Y: 0xffd84a,
    y: 0x141118,
    n: 0xd0728a,
    w: 0x77708a,
  },
  rows: [
    'k............k',
    'kk..........kk',
    'kKk........kKk',
    'kKKkkkkkkkkKKk',
    'kKKKKKKKKKKKKk',
    'kKYYKKKKKKYYKk',
    'kKYyKKKKKKyYKk',
    'kKKKKKKKKKKKKk',
    'wKKKKKnnKKKKKw',
    'kwKKKKKKKKKKwk',
    '.kKKKKKKKKKKk.',
    '..kkkkkkkkkk..',
  ],
};

/** Only these pixels show when the cat is in the dark. */
export const CAT_EYES = 'Yy';

export const OWL: PixelSprite = {
  palette: {
    o: 0x3b2a1e,
    O: 0x8a6a4a,
    w: 0xd9c9a8,
    Y: 0xffcf3f,
    k: 0x111111,
    b: 0xe0a030,
    c: 0xb89a72,
    f: 0xe0a030,
  },
  rows: [
    '.o..........o.',
    '.oo........oo.',
    '.oOoooooooooOo',
    'oOOOOOOOOOOOOo',
    'oOwwwOOOOwwwOo',
    'owYYYwOOwYYYwo',
    'owYkYwOOwYkYwo',
    'owYYYwbbwYYYwo',
    'oOwwwOObOwwwOo',
    'oOOcOcOOcOcOOo',
    'oOcOcOcOOcOcOo',
    '.oOOOOOOOOOOo.',
    '..oOOOOOOOOo..',
    '...ff....ff...',
  ],
};

/** The owl with its eyes shut, between sweeps. */
export const OWL_RESTING: PixelSprite = {
  palette: OWL.palette,
  rows: OWL.rows.map((row, i) => {
    if (i === 5 || i === 7) return row.replace(/Y/g, 'O');
    if (i === 6) return row.replace(/[Yk]/g, 'o');
    return row;
  }),
};

export const PAW: PixelSprite = {
  palette: { p: 0xd8cfe8 },
  rows: ['p.p', '.p.', 'ppp'],
};

export const STAR_ON: PixelSprite = {
  palette: { o: 0x7a4a10, y: 0xffd24a, l: 0xfff0a8 },
  rows: [
    '....o....',
    '...oyo...',
    '...oyo...',
    'ooooylooo',
    'oyyyyyyyo',
    '.oyyyyyo.',
    '..oyyyo..',
    '.oyyoyyo.',
    'oyyo.oyyo',
    'ooo...ooo',
  ],
};

export const STAR_OFF: PixelSprite = {
  palette: { o: 0x3a3550, y: 0x24203a, l: 0x24203a },
  rows: STAR_ON.rows,
};

const arrow = (rows: string[]): PixelSprite => ({
  palette: { a: 0xf3ead8, s: 0x6b5a3a },
  rows,
});

const ARROW_UP = arrow([
  '....a....',
  '...aaa...',
  '..aaaaa..',
  '.aaaaaaa.',
  'aaaaaaaaa',
  '...aaa...',
  '...aaa...',
  '...aaa...',
  '...sss...',
]);

export const ARROWS: Record<Dir, PixelSprite> = {
  U: ARROW_UP,
  R: rotateSprite(ARROW_UP),
  D: rotateSprite(rotateSprite(ARROW_UP)),
  L: rotateSprite(rotateSprite(rotateSprite(ARROW_UP))),
};
