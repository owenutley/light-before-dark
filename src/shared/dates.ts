// Date keys are plain 'YYYY-MM-DD' strings for the US Eastern calendar day.

const DAY_MS = 86_400_000;

const keyToUtcNoon = (key: string): number => Date.parse(`${key}T12:00:00Z`);

export const addDays = (key: string, days: number): string =>
  new Date(keyToUtcNoon(key) + days * DAY_MS).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string): number =>
  Math.round((keyToUtcNoon(to) - keyToUtcNoon(from)) / DAY_MS);

/** 0 = Sunday. */
export const weekdayOf = (key: string): number =>
  new Date(keyToUtcNoon(key)).getUTCDay();

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const formatDateLabel = (key: string): string => {
  const d = new Date(keyToUtcNoon(key));
  return `${WEEKDAYS[d.getUTCDay()] ?? ''}, ${MONTHS[d.getUTCMonth()] ?? ''} ${d.getUTCDate()}`;
};

export const isDateKey = (key: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(key);

// US Eastern time without relying on the runtime's time zone data.
// DST runs from 2:00 on the second Sunday of March to 2:00 on the first Sunday of November.
const nthSunday = (year: number, month: number, n: number): number => {
  const firstDay = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((7 - firstDay) % 7) + (n - 1) * 7;
};

export const easternOffsetHours = (now: Date): number => {
  const year = now.getUTCFullYear();
  const dstStart = Date.UTC(year, 2, nthSunday(year, 2, 2), 7);
  const dstEnd = Date.UTC(year, 10, nthSunday(year, 10, 1), 6);
  const t = now.getTime();
  return t >= dstStart && t < dstEnd ? -4 : -5;
};

export const easternNow = (
  now: Date
): { key: string; hour: number; minute: number } => {
  const local = new Date(now.getTime() + easternOffsetHours(now) * 3_600_000);
  return {
    key: local.toISOString().slice(0, 10),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
  };
};
