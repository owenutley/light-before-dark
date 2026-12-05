import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { isModeId } from '../../shared/modes';
import { postTestPuzzle } from '../core/puzzles';

type TestPuzzleValues = { mode?: string[] | string };

export const forms = new Hono();

forms.post('/test-puzzle', async (c) => {
  const values = await c.req.json<TestPuzzleValues>();
  const picked = Array.isArray(values.mode) ? values.mode[0] : values.mode;
  if (!isModeId(picked))
    return c.json<UiResponse>({ showToast: 'Pick a puzzle type' }, 400);
  try {
    const postId = await postTestPuzzle(picked);
    return c.json<UiResponse>({
      navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${postId}`,
    });
  } catch (error) {
    console.error('test post failed', error);
    return c.json<UiResponse>(
      { showToast: 'Failed to post the test maze' },
      400
    );
  }
});
