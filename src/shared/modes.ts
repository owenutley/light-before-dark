export type ModeId =
  'glow' | 'hall' | 'cross' | 'xray' | 'cat' | 'owl' | 'night';

export type VisionKind = 'glow' | 'hall' | 'cross' | 'xray';

export type Mode = {
  id: ModeId;
  name: string;
  /** One line used in post titles and on the splash screen. */
  tagline: string;
  /** Short rules shown before the run starts. */
  rules: string[];
  /** Odd number so the mouse starts in the true center. */
  size: number;
  vision: VisionKind;
  /** Only used by the glow vision. */
  glowRadius: number;
  /** Whether walls stay drawn after you look away. */
  remember: boolean;
  cat: boolean;
  owl: boolean;
  /** 0..1, how many dead ends become loops. Higher on chase days so you can escape. */
  braid: number;
};

export const MODES: Record<ModeId, Mode> = {
  glow: {
    id: 'glow',
    name: 'Lantern Glow',
    tagline: 'A little light goes a long way.',
    rules: ['Your lantern lights the passages two steps around you.'],
    size: 9,
    vision: 'glow',
    glowRadius: 2,
    remember: false,
    cat: false,
    owl: false,
    braid: 0.15,
  },
  hall: {
    id: 'hall',
    name: 'Long Hall',
    tagline: 'You can see down the hall, not around the corner.',
    rules: [
      'You see straight down every hall to the wall at the end.',
      'Side passages stay hidden until you stand in them.',
    ],
    size: 9,
    vision: 'hall',
    glowRadius: 0,
    remember: false,
    cat: false,
    owl: false,
    braid: 0.1,
  },
  cross: {
    id: 'cross',
    name: 'Crosswise',
    tagline: 'Look up for one half of the maze, sideways for the other.',
    rules: [
      'Facing up or down shows every wall that runs across.',
      'Facing left or right shows every wall that runs up and down.',
      'Push into a wall to turn without moving.',
    ],
    size: 9,
    vision: 'cross',
    glowRadius: 0,
    remember: false,
    cat: false,
    owl: false,
    braid: 0.1,
  },
  xray: {
    id: 'xray',
    name: 'X-Ray',
    tagline: 'See right through the walls.',
    rules: [
      'You see one step in every direction, including corners, right through walls.',
    ],
    size: 9,
    vision: 'xray',
    glowRadius: 0,
    remember: false,
    cat: false,
    owl: false,
    braid: 0.1,
  },
  cat: {
    id: 'cat',
    name: 'The Cat',
    tagline: 'Something is prowling the halls.',
    rules: [
      'You see straight down every hall.',
      'The cat wanders until it sees you, then it gives chase.',
      'If it catches you, you are back in the middle and the sun keeps setting.',
    ],
    size: 9,
    vision: 'hall',
    glowRadius: 0,
    remember: false,
    cat: true,
    owl: false,
    braid: 0.45,
  },
  owl: {
    id: 'owl',
    name: 'The Owl',
    tagline: 'Its gaze lights the way, if you dare move in it.',
    rules: [
      'The owl sweeps its gaze across the maze, one line at a time.',
      'Its gaze shows every wall it passes over.',
      'Move while it is on you and you are back in the middle.',
    ],
    size: 9,
    vision: 'glow',
    glowRadius: 0,
    remember: false,
    cat: false,
    owl: true,
    braid: 0.2,
  },
  night: {
    id: 'night',
    name: 'Long Night',
    tagline: 'A bigger maze, a cat, and an owl.',
    rules: [
      'Your lantern lights one step around you.',
      'The cat is hunting and the owl is watching.',
      'Move while the owl is on you, or get caught by the cat, and you are back in the middle.',
    ],
    size: 11,
    vision: 'glow',
    glowRadius: 1,
    remember: false,
    cat: true,
    owl: true,
    braid: 0.45,
  },
};

/** Index 0 is Sunday, matching Date.getUTCDay(). */
export const WEEKDAY_MODES: readonly ModeId[] = [
  'night',
  'glow',
  'hall',
  'cross',
  'xray',
  'cat',
  'owl',
];

export const MODE_IDS: readonly ModeId[] = [
  'glow',
  'hall',
  'cross',
  'xray',
  'cat',
  'owl',
  'night',
];

export const isModeId = (value: unknown): value is ModeId =>
  typeof value === 'string' && MODE_IDS.some((id) => id === value);
