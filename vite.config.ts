import { execSync } from 'node:child_process';

import { sentryVitePlugin } from '@sentry/vite-plugin';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

import pkg from './package.json' with { type: 'json' };

// Observability (docs/specs/2026-12-20-observability.md). Environment: Vercel's VERCEL_ENV, or
// APP_ENV for a Capacitor build made by hand; anything but `production` is `preview`.
const appEnv = (process.env.VERCEL_ENV ?? process.env.APP_ENV) === 'production' ? 'production' : 'preview';
function shortSha(): string {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'local';
  }
}
const release = `sonata-web@${pkg.version}+${shortSha()}`;
// Source maps are built only to upload them, then deleted: none is published.
const sentryToken = process.env.SENTRY_AUTH_TOKEN;

export default defineConfig({
  define: {
    __APP_ENV__: JSON.stringify(appEnv),
    __APP_RELEASE__: JSON.stringify(release),
  },
  plugins: [
    svelte(),
    sentryVitePlugin({
      org: 'lucasouza',
      project: 'sonata-web',
      authToken: sentryToken,
      disable: !sentryToken,
      telemetry: false,
      release: { name: release },
      sourcemaps: { filesToDeleteAfterUpload: ['dist/**/*.map'] },
    }),
  ],
  build: { target: 'es2020', outDir: 'dist', emptyOutDir: true, sourcemap: sentryToken ? 'hidden' : false },
});
