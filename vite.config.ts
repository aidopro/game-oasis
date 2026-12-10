import { defineConfig } from 'vite';
import { readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Every top-level page + every games/<id>/index.html becomes a build entry.
// Adding a game = add a folder under games/ and an entry in src/shared/registry.ts.
const root = __dirname;
const input: Record<string, string> = {
  index: resolve(root, 'index.html'),
  leaderboard: resolve(root, 'leaderboard.html'),
  contact: resolve(root, 'contact.html'),
};
for (const id of readdirSync(resolve(root, 'games'))) {
  const html = resolve(root, 'games', id, 'index.html');
  if (existsSync(html)) input[`game-${id}`] = html;
}

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5199, strictPort: true },
  preview: { host: '127.0.0.1', port: 4199, strictPort: true },
  build: { sourcemap: false, chunkSizeWarningLimit: 900, rollupOptions: { input } },
});
