import Phaser from 'phaser';
import { showShareSheet } from '@devvit/web/client';
import { inviteText, type InitResponse, type RunResult } from '../shared/api';
import { starsFor } from '../shared/scoring';
import { PlayScene, type RunEnd, type SceneHooks } from './game/scene';
import {
  Hud,
  Pad,
  showError,
  showIntro,
  showPracticeResult,
  showResult,
  toast,
} from './game/ui';
import { fetchInit, finishRun, postComment, startRun } from './lib/net';

const isTouch = (): boolean =>
  window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

const main = async (): Promise<void> => {
  let init: InitResponse;
  try {
    init = await fetchInit();
  } catch (error) {
    showError(
      error instanceof Error ? error.message : 'Could not load the maze.'
    );
    return;
  }
  const { puzzle } = init;
  const guest = init.status === 'guest';
  let result: RunResult | null = init.result;
  let overlay: HTMLDivElement | null = null;
  let scene: PlayScene | null = null;
  /** True while an unscored replay is running. Nothing is sent to the server. */
  let practice = false;
  let sceneCount = 0;

  const hud = new Hud(puzzle, () => openResults());
  const pad = new Pad((dir) => scene?.move(dir));
  pad.root.hidden = !isTouch();
  document.body.append(hud.root, pad.root);
  window.addEventListener('resize', () => scene?.refreshLayout());

  const closeOverlay = (): void => {
    overlay?.remove();
    overlay = null;
  };

  /** Shares a link to this post. With no `post` given, the sheet uses this one. */
  const invite = (): void => {
    const text = inviteText(puzzle);
    showShareSheet({ title: 'Light Before Dark', text }).catch(async () => {
      try {
        await navigator.clipboard.writeText(`${text}\n${init.postUrl}`);
        toast('Link copied');
      } catch {
        toast('Could not share right now');
      }
    });
  };

  /**
   * Runs only when the player presses "Comment my score". The server posts an
   * app-written score line from the player's account, as a reply to the
   * pinned score comment.
   */
  const commentScore = async (
    current: RunResult,
    button: HTMLButtonElement
  ): Promise<void> => {
    button.disabled = true;
    try {
      const posted = await postComment();
      current.commented = true;
      button.textContent = 'Score commented';
      toast(posted.message);
    } catch (error) {
      button.disabled = false;
      toast(
        error instanceof Error ? error.message : 'Could not post the comment'
      );
    }
  };

  const openResults = (): void => {
    if (!result) return;
    const current = result;
    closeOverlay();
    overlay = showResult(puzzle, current, {
      guest,
      canComment: !guest && init.offline !== true,
      actions: {
        onInvite: invite,
        onComment: (button) => {
          void commentScore(current, button);
        },
        onPractice: () => startPractice(),
        onClose: () => {
          closeOverlay();
          scene?.showReview(current.elapsedMs, current.outcome === 'escaped');
        },
      },
    });
  };

  const localResult = (end: RunEnd): RunResult => ({
    outcome: end.outcome,
    elapsedMs: end.elapsedMs,
    stars: starsFor(end.elapsedMs, end.outcome),
    steps: end.steps,
    shortest: puzzle.shortest,
    players: 0,
    escaped: 0,
    starCounts: [0, 0, 0, 0],
    top: [],
    streak: 0,
    commented: true,
  });

  const handleScoredEnd = async (end: RunEnd): Promise<void> => {
    if (guest) {
      result = localResult(end);
    } else {
      try {
        const response = await finishRun({
          moves: end.moves,
          clientElapsedMs: end.elapsedMs,
          outcome: end.outcome,
        });
        result = response.result;
      } catch (error) {
        toast(
          error instanceof Error ? error.message : 'Could not save your run'
        );
        result = localResult(end);
      }
    }
    hud.setTime(result.elapsedMs);
    hud.showResultsButton();
    window.setTimeout(openResults, end.outcome === 'escaped' ? 250 : 900);
  };

  const handlePracticeEnd = (end: RunEnd): void => {
    const escaped = end.outcome === 'escaped';
    window.setTimeout(
      () => {
        closeOverlay();
        overlay = showPracticeResult(
          puzzle,
          { escaped, elapsedMs: end.elapsedMs, steps: end.steps },
          result,
          {
            onAgain: () => startPractice(),
            onInvite: invite,
            onResults: result ? () => openResults() : null,
            onClose: () => {
              closeOverlay();
              scene?.showReview(end.elapsedMs, escaped);
            },
          }
        );
      },
      escaped ? 250 : 900
    );
  };

  const hooks: SceneHooks = {
    onTick: (ms) => hud.setTime(ms),
    onCaught: (by) =>
      toast(
        by === 'cat'
          ? 'The cat caught you. Back to the middle.'
          : 'The owl saw you move. Back to the middle.'
      ),
    onEnd: (end) => {
      if (practice) handlePracticeEnd(end);
      else void handleScoredEnd(end);
    },
    bottomReserve: () => pad.height,
    topReserve: () => 0,
  };

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    pixelArt: true,
    backgroundColor: '#05040a',
    banner: false,
    scale: {
      mode: Phaser.Scale.RESIZE,
      width: window.innerWidth,
      height: window.innerHeight,
    },
  });

  /** Starts a fresh copy of the maze scene, replacing any old one. */
  const mountScene = (onReady: (fresh: PlayScene) => void): void => {
    const oldKey = scene?.scene.key;
    scene = null;
    if (oldKey) game.scene.remove(oldKey);
    sceneCount += 1;
    const key = `play-${sceneCount}`;
    const fresh = new PlayScene(key);
    game.scene.add(key, fresh, true, {
      puzzle,
      hooks,
      onReady: () => {
        scene = fresh;
        fresh.refreshLayout();
        onReady(fresh);
      },
    });
  };

  /** A replay of the same maze, after the scored run. Never scored or saved. */
  const startPractice = (): void => {
    closeOverlay();
    practice = true;
    hud.setPractice(true);
    hud.setTime(0);
    mountScene((fresh) => {
      fresh.setReadyElapsed(0);
      overlay = showIntro(puzzle, {
        resumeMs: null,
        guest,
        practice: true,
        onStart: () => {
          closeOverlay();
          fresh.startRun(0);
        },
      });
    });
  };

  mountScene((fresh) => {
    if (init.status === 'done' && result) {
      fresh.showReview(result.elapsedMs, result.outcome === 'escaped');
      hud.setTime(result.elapsedMs);
      hud.showResultsButton();
      openResults();
      return;
    }

    const resumeMs = init.status === 'playing' ? init.elapsedMs : null;
    fresh.setReadyElapsed(resumeMs ?? 0);
    hud.setTime(resumeMs ?? 0);
    overlay = showIntro(puzzle, {
      resumeMs,
      guest,
      onStart: () => {
        const begin = (elapsedMs: number): void => {
          closeOverlay();
          fresh.startRun(elapsedMs);
        };
        if (guest) {
          begin(0);
          return;
        }
        startRun()
          .then((response) => begin(response.elapsedMs))
          .catch((error: unknown) => {
            toast(error instanceof Error ? error.message : 'Could not start');
            begin(resumeMs ?? 0);
          });
      },
    });
  });
};

void main();
