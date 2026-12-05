import Phaser from 'phaser';
import { showShareSheet } from '@devvit/web/client';
import { shareText, type InitResponse, type RunResult } from '../shared/api';
import { starsFor } from '../shared/scoring';
import { PlayScene, type RunEnd, type SceneHooks } from './game/scene';
import { Hud, Pad, showError, showIntro, showResult, toast } from './game/ui';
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
  let resultOverlay: HTMLDivElement | null = null;
  let scene: PlayScene | null = null;

  const hud = new Hud(puzzle, () => openResults());
  const pad = new Pad((dir) => scene?.move(dir));
  pad.root.hidden = !isTouch();
  document.body.append(hud.root, pad.root);

  const openResults = (): void => {
    if (!result) return;
    const current = result;
    resultOverlay?.remove();
    resultOverlay = showResult(puzzle, current, {
      guest,
      actions: {
        onShare: () => {
          const text = shareText(puzzle, current);
          showShareSheet({ title: 'Light Before Dark', text }).catch(
            async () => {
              try {
                await navigator.clipboard.writeText(text);
                toast('Result copied');
              } catch {
                toast('Could not share right now');
              }
            }
          );
        },
        onComment: (button) => {
          button.disabled = true;
          postComment()
            .then((response) => {
              current.commented = true;
              button.textContent = 'Posted to comments';
              toast(response.message);
            })
            .catch((error: unknown) => {
              button.disabled = false;
              toast(
                error instanceof Error
                  ? error.message
                  : 'Could not post the comment'
              );
            });
        },
        onClose: () => {
          resultOverlay?.remove();
          resultOverlay = null;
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

  const handleEnd = async (end: RunEnd): Promise<void> => {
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

  const hooks: SceneHooks = {
    onTick: (ms) => hud.setTime(ms),
    onCaught: (by) =>
      toast(
        by === 'cat'
          ? 'The cat caught you. Back to the middle.'
          : 'The owl saw you move. Back to the middle.'
      ),
    onEnd: (end) => {
      void handleEnd(end);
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
  // Hand Phaser our own instance so we can talk to it once it has been created.
  const added = new PlayScene();
  const onReady = (): void => {
    scene = added;
    added.refreshLayout();
    window.addEventListener('resize', () => added.refreshLayout());

    if (init.status === 'done' && result) {
      added.showReview(result.elapsedMs, result.outcome === 'escaped');
      hud.setTime(result.elapsedMs);
      hud.showResultsButton();
      openResults();
      return;
    }

    const resumeMs = init.status === 'playing' ? init.elapsedMs : null;
    added.setReadyElapsed(resumeMs ?? 0);
    hud.setTime(resumeMs ?? 0);
    const intro = showIntro(puzzle, {
      resumeMs,
      guest,
      onStart: () => {
        const begin = (elapsedMs: number): void => {
          intro.remove();
          added.startRun(elapsedMs);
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
  };
  game.scene.add('play', added, true, { puzzle, hooks, onReady });
};

void main();
