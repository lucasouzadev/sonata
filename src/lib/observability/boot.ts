// Starts Sentry and PostHog before the app mounts, sends `app_opened` and, outside production,
// the `?obs-test=1` check. Nothing starts without the env vars (forks and CI send nothing).
import { Capacitor } from '@capacitor/core';
import * as Sentry from '@sentry/svelte';
import { initAnalytics, track } from './analytics';
import { initSentry } from './sentry';
import { ObservabilityTestError, shouldFireTest } from './test-trigger';

export function bootObservability(): void {
  initSentry();
  void initAnalytics();
  track('app_opened', {
    standalone: typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches,
    native: Capacitor.isNativePlatform(),
  });
  if (shouldFireTest(location.search)) {
    track('observability_test', {});
    Sentry.captureException(new ObservabilityTestError());
  }
}
