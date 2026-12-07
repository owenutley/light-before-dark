import type { Puzzle, RunResult } from '../../shared/api';
import type { Dir } from '../../shared/maze';
import { MODES } from '../../shared/modes';
import {
  THREE_STAR_MS,
  TWO_STAR_MS,
  NIGHTFALL_MS,
  formatTime,
  starsFor,
  sunPhrase,
} from '../../shared/scoring';
import { spriteSvg } from '../lib/paint';
import { ARROWS, STAR_OFF, STAR_ON } from '../lib/sprites';

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const starsHtml = (count: number, size: number): string => {
  let html = '';
  for (let i = 0; i < 3; i++)
    html += spriteSvg(i < count ? STAR_ON : STAR_OFF, size);
  return html;
};

// ---------------------------------------------------------------- HUD

export class Hud {
  readonly root = el('div', 'hud');
  private label = el('div', 'hud-label');
  private time = el('div', 'hud-time', '0:00');
  private stars = el('div', 'hud-stars');
  private shownStars = -1;
  private resultsButton = el('button', 'hud-button', 'Results');
  private baseLabel: string;

  constructor(puzzle: Puzzle, onResults: () => void) {
    const mode = MODES[puzzle.modeId];
    this.baseLabel = puzzle.isTest
      ? `Test: ${mode.name}`
      : `#${puzzle.number} ${mode.name}`;
    this.label.textContent = this.baseLabel;
    const right = el('div', 'hud-right');
    right.append(this.time, this.stars);
    this.resultsButton.hidden = true;
    this.resultsButton.addEventListener('click', onResults);
    this.root.append(this.label, this.resultsButton, right);
    this.setTime(0);
  }

  setTime(ms: number): void {
    this.time.textContent = formatTime(ms);
    const stars = ms >= NIGHTFALL_MS ? 0 : starsFor(ms, 'escaped');
    if (stars !== this.shownStars) {
      this.shownStars = stars;
      this.stars.innerHTML = starsHtml(stars, 18);
    }
  }

  showResultsButton(): void {
    this.resultsButton.hidden = false;
  }

  setPractice(on: boolean): void {
    this.label.textContent = on
      ? `${this.baseLabel} - practice`
      : this.baseLabel;
  }
}

// ---------------------------------------------------------------- Touch pad

export class Pad {
  readonly root = el('div', 'pad');
  private repeat: number | null = null;

  constructor(onMove: (dir: Dir) => void) {
    const dirs: Dir[] = ['U', 'L', 'R', 'D'];
    for (const dir of dirs) {
      const button = el('button', `pad-button pad-${dir}`);
      button.setAttribute(
        'aria-label',
        { U: 'Up', D: 'Down', L: 'Left', R: 'Right' }[dir]
      );
      button.innerHTML = spriteSvg(ARROWS[dir], 28);
      const stop = (): void => {
        if (this.repeat !== null) window.clearInterval(this.repeat);
        this.repeat = null;
      };
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        stop();
        onMove(dir);
        this.repeat = window.setInterval(() => onMove(dir), 150);
      });
      button.addEventListener('pointerup', stop);
      button.addEventListener('pointerleave', stop);
      button.addEventListener('pointercancel', stop);
      this.root.append(button);
    }
  }

  get height(): number {
    return this.root.hidden ? 0 : this.root.getBoundingClientRect().height + 16;
  }
}

// ---------------------------------------------------------------- Cards

const card = (): { overlay: HTMLDivElement; body: HTMLDivElement } => {
  const overlay = el('div', 'overlay');
  const body = el('div', 'card');
  overlay.append(body);
  return { overlay, body };
};

export const showIntro = (
  puzzle: Puzzle,
  opts: {
    resumeMs: number | null;
    guest: boolean;
    practice?: boolean;
    onStart: () => void;
  }
): HTMLDivElement => {
  const mode = MODES[puzzle.modeId];
  const { overlay, body } = card();
  body.append(
    el(
      'div',
      'card-kicker',
      opts.practice
        ? 'Practice run'
        : puzzle.isTest
          ? 'Test maze'
          : `Day ${puzzle.number} - ${puzzle.dateLabel}`
    )
  );
  body.append(el('h1', 'card-title', mode.name));
  body.append(el('p', 'card-lead', mode.tagline));

  const rules = el('ul', 'card-rules');
  for (const rule of [
    'You are a mouse in the middle of a dark maze. Find the way out before the sun sets.',
    ...mode.rules,
  ]) {
    rules.append(el('li', undefined, rule));
  }
  body.append(rules);

  const stars = el('div', 'card-stars');
  stars.innerHTML = `
    <div>${starsHtml(3, 16)}<span>out before ${formatTime(THREE_STAR_MS)}</span></div>
    <div>${starsHtml(2, 16)}<span>out before ${formatTime(TWO_STAR_MS)}</span></div>
    <div>${starsHtml(1, 16)}<span>out before sunset at ${formatTime(NIGHTFALL_MS)}</span></div>`;
  body.append(stars);

  const note = opts.practice
    ? 'Same maze, just for fun. This run is not scored and will not change your time, place or streak.'
    : opts.guest
      ? 'You are not logged in, so this run will not be saved.'
      : opts.resumeMs !== null
        ? `You started already. The sun kept setting while you were away: ${formatTime(opts.resumeMs)} gone.`
        : 'One scored try a day. The clock starts when you press Start and keeps going if you leave. You can replay for fun afterwards.';
  body.append(el('p', 'card-note', note));
  body.append(
    el('p', 'card-controls', 'Arrow keys, WASD, swipe, tap, or the pad.')
  );

  const start = el(
    'button',
    'btn btn-primary',
    opts.practice
      ? 'Start practice'
      : opts.resumeMs !== null
        ? 'Keep going'
        : 'Start'
  );
  start.addEventListener('click', () => {
    start.disabled = true;
    opts.onStart();
  });
  body.append(start);
  document.body.append(overlay);
  start.focus();
  return overlay;
};

export type ResultActions = {
  onInvite: () => void;
  onComment: (button: HTMLButtonElement) => void;
  onPractice: () => void;
  onClose: () => void;
};

export const showResult = (
  puzzle: Puzzle,
  result: RunResult,
  opts: { guest: boolean; canComment: boolean; actions: ResultActions }
): HTMLDivElement => {
  const { overlay, body } = card();
  const escaped = result.outcome === 'escaped';
  body.append(
    el(
      'div',
      'card-kicker',
      puzzle.isTest
        ? 'Test maze'
        : `Day ${puzzle.number} - ${MODES[puzzle.modeId].name}`
    )
  );
  body.append(
    el('h1', 'card-title', escaped ? 'You made it out' : 'The sun has set')
  );
  body.append(
    el(
      'p',
      'card-lead',
      escaped
        ? `in ${formatTime(result.elapsedMs)} ${sunPhrase(result.stars)}.`
        : 'The way out stayed hidden in the dark. Try again tomorrow.'
    )
  );
  const big = el('div', 'result-stars');
  big.innerHTML = starsHtml(result.stars, 40);
  body.append(big);

  const facts = el('div', 'result-facts');
  const fact = (label: string, value: string): void => {
    const box = el('div', 'fact');
    box.append(el('div', 'fact-value', value), el('div', 'fact-label', label));
    facts.append(box);
  };
  if (escaped) {
    fact('steps', `${result.steps}`);
    fact('shortest', `${result.shortest}`);
  }
  if (result.rank) fact('place', `${result.rank} of ${result.escaped}`);
  if (!opts.guest) fact('day streak', `${result.streak}`);
  body.append(facts);

  if (result.players > 0) {
    const dist = el('div', 'result-dist');
    dist.append(
      el(
        'div',
        'section-title',
        `${result.players} ${result.players === 1 ? 'mouse' : 'mice'} tried today`
      )
    );
    const total = Math.max(1, ...result.starCounts);
    for (let stars = 3; stars >= 0; stars--) {
      const count = result.starCounts[stars] ?? 0;
      const row = el(
        'div',
        `dist-row${escaped && stars === result.stars ? ' dist-mine' : ''}`
      );
      const label = el(
        'div',
        'dist-label',
        stars === 0 ? 'sunset' : `${stars} star${stars === 1 ? '' : 's'}`
      );
      const barWrap = el('div', 'dist-bar-wrap');
      const bar = el('div', 'dist-bar');
      bar.style.width = `${Math.max(4, (count / total) * 100)}%`;
      barWrap.append(bar);
      row.append(label, barWrap, el('div', 'dist-count', `${count}`));
      dist.append(row);
    }
    body.append(dist);
  }

  if (result.top.length > 0) {
    const board = el('div', 'result-board');
    board.append(el('div', 'section-title', 'Fastest today'));
    result.top.forEach((entry, i) => {
      const row = el('div', 'board-row');
      row.append(
        el('span', 'board-rank', `${i + 1}`),
        el('span', 'board-name', `u/${entry.username}`),
        el('span', 'board-time', formatTime(entry.elapsedMs))
      );
      board.append(row);
    });
    body.append(board);
  }

  if (opts.guest)
    body.append(
      el(
        'p',
        'card-note',
        'Log in to Reddit to save your time and join the leaderboard.'
      )
    );

  // Each button does exactly one thing. Commenting is never bundled with
  // sharing, replaying or anything else.
  const buttons = el('div', 'card-buttons');
  if (opts.canComment) {
    const comment = el(
      'button',
      'btn btn-primary',
      result.commented ? 'Score commented' : 'Comment my score'
    );
    comment.disabled = result.commented;
    comment.addEventListener('click', () => opts.actions.onComment(comment));
    buttons.append(comment);
  }
  const invite = el('button', 'btn', 'Invite a friend');
  invite.addEventListener('click', opts.actions.onInvite);
  buttons.append(invite);
  body.append(buttons);

  const more = el('div', 'card-buttons');
  const practice = el('button', 'btn btn-quiet', 'Play again (not scored)');
  practice.addEventListener('click', opts.actions.onPractice);
  const close = el('button', 'btn btn-quiet', 'See the maze');
  close.addEventListener('click', opts.actions.onClose);
  more.append(practice, close);
  body.append(more);
  body.append(el('p', 'card-note', 'A new maze goes up every morning.'));

  document.body.append(overlay);
  return overlay;
};

export type PracticeActions = {
  onAgain: () => void;
  onInvite: () => void;
  onResults: (() => void) | null;
  onClose: () => void;
};

/** Result card for an unscored replay. Nothing here is saved or posted. */
export const showPracticeResult = (
  puzzle: Puzzle,
  run: { escaped: boolean; elapsedMs: number; steps: number },
  scored: RunResult | null,
  actions: PracticeActions
): HTMLDivElement => {
  const { overlay, body } = card();
  body.append(el('div', 'card-kicker', 'Practice run - not scored'));
  body.append(
    el('h1', 'card-title', run.escaped ? 'Out again' : 'The sun set this time')
  );
  const stars = starsFor(run.elapsedMs, run.escaped ? 'escaped' : 'night');
  body.append(
    el(
      'p',
      'card-lead',
      run.escaped
        ? `in ${formatTime(run.elapsedMs)} ${sunPhrase(stars)}, ${run.steps} steps (shortest ${puzzle.shortest}).`
        : 'Practice as much as you like. Tomorrow brings a new maze.'
    )
  );
  const big = el('div', 'result-stars');
  big.innerHTML = starsHtml(stars, 32);
  body.append(big);
  if (scored) {
    body.append(
      el(
        'p',
        'card-note',
        scored.outcome === 'escaped'
          ? `Your scored run today stays at ${formatTime(scored.elapsedMs)}.`
          : 'Your scored run today stays as a sunset.'
      )
    );
  }

  const buttons = el('div', 'card-buttons');
  const again = el('button', 'btn btn-primary', 'Play again (not scored)');
  again.addEventListener('click', actions.onAgain);
  buttons.append(again);
  const invite = el('button', 'btn', 'Invite a friend');
  invite.addEventListener('click', actions.onInvite);
  buttons.append(invite);
  if (actions.onResults) {
    const results = el('button', 'btn', 'My scored result');
    results.addEventListener('click', actions.onResults);
    buttons.append(results);
  }
  const close = el('button', 'btn btn-quiet', 'See the maze');
  close.addEventListener('click', actions.onClose);
  buttons.append(close);
  body.append(buttons);

  document.body.append(overlay);
  return overlay;
};

let toastTimer: number | null = null;

export const toast = (message: string): void => {
  let node = document.querySelector<HTMLDivElement>('.toast');
  if (!node) {
    node = el('div', 'toast');
    document.body.append(node);
  }
  node.textContent = message;
  node.classList.add('toast-show');
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => node?.classList.remove('toast-show'),
    2200
  );
};

export const showError = (message: string): void => {
  const { overlay, body } = card();
  body.append(el('h1', 'card-title', 'Lost in the dark'));
  body.append(el('p', 'card-lead', message));
  document.body.append(overlay);
};
