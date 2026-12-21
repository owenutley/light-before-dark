import { Hono } from 'hono';
import { context, reddit } from '@devvit/web/server';
import {
  commentText,
  type CommentResponse,
  type ErrorResponse,
  type FinishRequest,
  type FinishResponse,
  type InitResponse,
  type Puzzle,
  type StartResponse,
} from '../../shared/api';
import {
  clearCommented,
  finishPlay,
  getPlayState,
  getStats,
  markCommented,
  startPlay,
} from '../core/play';
import {
  ensureScoreThread,
  loadPuzzle,
  puzzleKeyForPost,
} from '../core/puzzles';

export const api = new Hono();

type Session = {
  puzzle: Puzzle;
  postId: NonNullable<typeof context.postId>;
  userId: string | null;
  username: string | null;
};

const loadSession = async (): Promise<Session | string> => {
  const { postId, userId, postData } = context;
  if (!postId) return 'This only works inside a Light Before Dark post.';
  const puzzleKey = await puzzleKeyForPost(postId, postData);
  if (!puzzleKey) return 'No puzzle is attached to this post.';
  const puzzle = await loadPuzzle(puzzleKey);
  if (!puzzle) return 'Could not load this puzzle.';
  const username = userId
    ? ((await reddit.getCurrentUsername()) ?? null)
    : null;
  return { puzzle, postId, userId: userId ?? null, username };
};

const postUrl = (postId: string): string => {
  const sub = context.subredditName;
  const id = postId.replace(/^t3_/, '');
  return sub
    ? `https://www.reddit.com/r/${sub}/comments/${id}/`
    : `https://www.reddit.com/comments/${id}/`;
};

const fail = (message: string): ErrorResponse => ({ status: 'error', message });

api.get('/init', async (c) => {
  try {
    const session = await loadSession();
    if (typeof session === 'string') return c.json(fail(session), 400);
    const { puzzle, userId, username } = session;
    const stats = await getStats(puzzle.key);
    const base: InitResponse = {
      type: 'init',
      puzzle,
      username,
      status: 'guest',
      elapsedMs: 0,
      result: null,
      players: stats.players,
      escaped: stats.escaped,
      fastestMs: stats.fastestMs,
      postUrl: postUrl(session.postId),
    };
    if (!userId || !username) return c.json(base);
    const state = await getPlayState(puzzle, userId, username);
    if (state.status === 'playing')
      return c.json<InitResponse>({
        ...base,
        status: 'playing',
        elapsedMs: state.elapsedMs,
      });
    if (state.status === 'done')
      return c.json<InitResponse>({
        ...base,
        status: 'done',
        result: state.result,
      });
    return c.json<InitResponse>({ ...base, status: 'new' });
  } catch (error) {
    console.error('init failed', error);
    return c.json(fail('Something went wrong loading the maze.'), 500);
  }
});

api.post('/start', async (c) => {
  try {
    const session = await loadSession();
    if (typeof session === 'string') return c.json(fail(session), 400);
    if (!session.userId)
      return c.json(fail('Log in to play for the leaderboard.'), 401);
    const elapsedMs = await startPlay(session.puzzle.key, session.userId);
    return c.json<StartResponse>({ type: 'start', elapsedMs });
  } catch (error) {
    console.error('start failed', error);
    return c.json(fail('Could not start the run.'), 500);
  }
});

api.post('/finish', async (c) => {
  try {
    const session = await loadSession();
    if (typeof session === 'string') return c.json(fail(session), 400);
    if (!session.userId || !session.username)
      return c.json(fail('Log in to save your time.'), 401);
    const body = await c.req.json<FinishRequest>();
    const result = await finishPlay(
      session.puzzle,
      session.userId,
      session.username,
      body
    );
    if ('error' in result) return c.json(fail(result.error), 400);
    return c.json<FinishResponse>({ type: 'finish', result });
  } catch (error) {
    console.error('finish failed', error);
    return c.json(fail('Could not save your run.'), 500);
  }
});

/**
 * Posts the player's score only after they press "Comment my score".
 * The text is app-written, so it always goes in as a reply to the one pinned
 * score comment, and it is submitted as the player, never the app.
 */
api.post('/comment', async (c) => {
  const session = await loadSession();
  if (typeof session === 'string') return c.json(fail(session), 400);
  if (!session.userId || !session.username)
    return c.json(fail('Log in to comment.'), 401);

  const state = await getPlayState(
    session.puzzle,
    session.userId,
    session.username
  );
  if (state.status !== 'done')
    return c.json(fail('Finish the maze first.'), 400);

  const threadId = await ensureScoreThread(session.postId);
  if (!threadId)
    return c.json(fail('Setting up the score thread. Try again.'), 503);
  if (!(await markCommented(session.puzzle.key, session.userId))) {
    return c.json<CommentResponse>({
      type: 'comment',
      message: 'You already posted your score.',
    });
  }
  try {
    await reddit.submitComment({
      id: threadId,
      text: commentText(session.puzzle, state.result),
      runAs: 'USER',
    });
    return c.json<CommentResponse>({
      type: 'comment',
      message: 'Your score is posted under the pinned comment.',
    });
  } catch (error) {
    console.error('comment failed', error);
    await clearCommented(session.puzzle.key, session.userId);
    return c.json(fail('Could not post the comment.'), 500);
  }
});
