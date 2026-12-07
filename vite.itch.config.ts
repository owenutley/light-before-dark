// Standalone build for itch.io: `npm run build:itch`, then upload itch.zip.
// Same game code; the Reddit server and Devvit client calls are swapped for
// browser-only versions in src/client/itch/.
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const here = (path: string): string =>
  fileURLToPath(new URL(path, import.meta.url));

const itchSwaps = (): Plugin => ({
  name: 'itch-swaps',
  enforce: 'pre',
  resolveId(source) {
    if (source === '@devvit/web/client')
      return here('./src/client/itch/devvit-stub.ts');
    if (source === './lib/net') return here('./src/client/itch/net-local.ts');
    return null;
  },
});

export default defineConfig({
  root: here('./src/client/itch'),
  base: './',
  plugins: [itchSwaps()],
  build: {
    outDir: here('./dist-itch'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
});
