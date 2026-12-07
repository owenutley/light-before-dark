import { Hono } from 'hono';
import type {
  OnCommentDeleteRequest,
  OnPostDeleteRequest,
  TriggerResponse,
} from '@devvit/web/shared';
import {
  cleanupDeletedComment,
  cleanupDeletedPost,
  postDailyPuzzle,
} from '../core/puzzles';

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

triggers.post('/on-post-delete', async (c) => {
  try {
    const body = await c.req.json<OnPostDeleteRequest>();
    if (body.postId) await cleanupDeletedPost(body.postId);
    return c.json<TriggerResponse>({ status: 'ok' });
  } catch (error) {
    console.error('on-post-delete failed', error);
    return c.json<TriggerResponse>({ status: 'error' }, 500);
  }
});

triggers.post('/on-comment-delete', async (c) => {
  try {
    const body = await c.req.json<OnCommentDeleteRequest>();
    if (body.postId && body.commentId) {
      await cleanupDeletedComment(body.postId, body.commentId);
    }
    return c.json<TriggerResponse>({ status: 'ok' });
  } catch (error) {
    console.error('on-comment-delete failed', error);
    return c.json<TriggerResponse>({ status: 'error' }, 500);
  }
});
