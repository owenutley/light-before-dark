import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { MODES, MODE_IDS } from '../../shared/modes';
import { postDailyPuzzle } from '../core/puzzles';

export const menu = new Hono();

const postUrl = (postId: string): string =>
  `https://reddit.com/r/${context.subredditName}/comments/${postId}`;

menu.post('/post-daily', async (c) => {
  try {
    const result = await postDailyPuzzle({
      now: new Date(),
      respectHour: false,
    });
    if (result.status === 'posted' || result.status === 'exists') {
      return c.json<UiResponse>({ navigateTo: postUrl(result.postId) });
    }
    return c.json<UiResponse>({
      showToast: 'Another post is already being made. Try again in a minute.',
    });
  } catch (error) {
    console.error('post-daily failed', error);
    return c.json<UiResponse>(
      { showToast: 'Failed to post the daily puzzle' },
      400
    );
  }
});

menu.post('/post-test', async (c) => {
  return c.json<UiResponse>({
    showForm: {
      name: 'testPuzzleForm',
      form: {
        title: 'Post a test maze',
        description:
          'Makes a separate post with its own leaderboard. It does not count toward streaks.',
        acceptLabel: 'Post',
        fields: [
          {
            name: 'mode',
            label: 'Puzzle type',
            type: 'select',
            required: true,
            defaultValue: ['glow'],
            options: MODE_IDS.map((id) => ({
              label: MODES[id].name,
              value: id,
            })),
          },
        ],
      },
    },
  });
});
