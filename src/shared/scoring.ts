// The clock decides the stars. Tune the numbers here; client and server both read them.
export const THREE_STAR_MS = 60_000;
export const TWO_STAR_MS = 120_000;
/** Past this the sun has set and the run is over. */
export const NIGHTFALL_MS = 180_000;

export type Outcome = 'escaped' | 'night';

export const starsFor = (elapsedMs: number, outcome: Outcome): number => {
  if (outcome === 'night') return 0;
  if (elapsedMs < THREE_STAR_MS) return 3;
  if (elapsedMs < TWO_STAR_MS) return 2;
  return 1;
};

export const sunPhrase = (stars: number): string => {
  if (stars >= 3) return 'with the sun still above the mountain';
  if (stars === 2) return 'with the sun half set';
  if (stars === 1) return 'with the last light just over the ridge';
  return 'after the sun went down';
};

export const formatTime = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};

export const formatTimePrecise = (ms: number): string => {
  const tenths = Math.floor((Math.max(0, ms) % 1000) / 100);
  return `${formatTime(ms)}.${tenths}`;
};
