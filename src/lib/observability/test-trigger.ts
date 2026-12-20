// `?obs-test=1` outside production: one error to Sentry and one event to PostHog, to prove both
// pipes end to end after a deploy. Production builds ignore the parameter.
import { APP_ENV } from './config.ts';

export class ObservabilityTestError extends Error {
  constructor() {
    super('observability test (preview only)');
    this.name = 'ObservabilityTestError';
  }
}

export function shouldFireTest(search: string, env: string = APP_ENV): boolean {
  return env !== 'production' && new URLSearchParams(search).get('obs-test') === '1';
}
