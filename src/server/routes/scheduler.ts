import { Hono } from 'hono';
import { postDailyPuzzle } from '../core/puzzles';

export const scheduler = new Hono();

// devvit.json runs this at 11:30 and 12:30 UTC. One of those is 7:30 AM US
// Eastern depending on daylight saving, and only that run posts.
scheduler.post('/daily-post', async (c) => {
  try {
    const result = await postDailyPuzzle({
      now: new Date(),
      respectHour: true,
    });
    console.log(`daily-post: ${result.status}`);
    return c.json({ status: 'ok', result: result.status });
  } catch (error) {
    console.error('daily-post failed', error);
    return c.json({ status: 'error' }, 500);
  }
});
