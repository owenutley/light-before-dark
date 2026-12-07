// Stands in for @devvit/web/client in the itch.io build, where there is no Reddit.

type ShareOpts = { title?: string; text?: string };

/** Native share where the browser has it; otherwise reject so the caller copies to the clipboard. */
export const showShareSheet = async (opts: ShareOpts): Promise<void> => {
  if (typeof navigator.share !== 'function') throw new Error('No share sheet');
  const data: ShareData = { url: document.referrer || window.location.href };
  if (opts.title) data.title = opts.title;
  if (opts.text) data.text = opts.text;
  await navigator.share(data);
};
