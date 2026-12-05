import { Hono } from 'hono';
import type { TriggerResponse } from '@devvit/web/shared';
import { postDailyPuzzle } from '../core/puzzles';

export const triggers = new Hono();

// Post today's maze right away on install so the subreddit is never empty.
triggers.post('/on-app-install', async (c) => {
  try {
    const result = await postDailyPuzzle({
      now: new Date(),
      respectHour: false,
    });
    return c.json<TriggerResponse>({
      status: 'success',
      message: `Daily puzzle: ${result.status}`,
    });
  } catch (error) {
    console.error('install post failed', error);
    return c.json<TriggerResponse>(
      { status: 'error', message: 'Failed to post the first puzzle' },
      400
    );
  }
});
