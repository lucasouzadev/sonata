// Build-time settings for Sentry and PostHog. Values come only from environment variables
// (Vercel, or the shell for a Capacitor build): nothing is written in the code. Without a DSN/key the SDK never starts.
import { appEnvFrom, type AppEnv } from './privacy.ts';

declare const __APP_ENV__: string | undefined;
declare const __APP_RELEASE__: string | undefined;

export const SENTRY_DSN: string = import.meta.env?.VITE_SENTRY_DSN ?? '';
export const POSTHOG_KEY: string = import.meta.env?.VITE_POSTHOG_KEY ?? '';
export const POSTHOG_HOST: string = import.meta.env?.VITE_POSTHOG_HOST || 'https://us.i.posthog.com';
export const APP_ENV: AppEnv = appEnvFrom(typeof __APP_ENV__ === 'string' ? __APP_ENV__ : undefined);
export const RELEASE: string | undefined = typeof __APP_RELEASE__ === 'string' && __APP_RELEASE__ ? __APP_RELEASE__ : undefined;
/** Tracing sample: every trace in preview, one in five in production. */
export const TRACES_SAMPLE_RATE = APP_ENV === 'production' ? 0.2 : 1;
