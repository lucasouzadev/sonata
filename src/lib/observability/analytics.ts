// PostHog, anonymous only: no identify, no autocapture, no recording, no surveys, no remote scripts.
// Pageviews are sent by hand with the screen path (`normalizePath`), never the raw URL.
import { POSTHOG_HOST, POSTHOG_KEY, APP_ENV, RELEASE } from './config.ts';
import { normalizePath, scrubPosthogEvent } from './privacy.ts';
import type { EventName, EventProps } from './events.ts';

type PostHogLike = {
  capture: (name: string, props?: Record<string, unknown>) => unknown;
  register: (props: Record<string, unknown>) => void;
};

let client: PostHogLike | null = null;
const queue: Array<[string, Record<string, unknown>]> = [];

export async function initAnalytics(): Promise<void> {
  if (!POSTHOG_KEY || client || typeof window === 'undefined') return;
  // The no-external build never loads a script from PostHog's CDN (CSP stays as it is).
  const { default: posthog } = await import('posthog-js/dist/module.no-external');
  posthog.init(POSTHOG_KEY, {
    api_host: POSTHOG_HOST,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_exceptions: false,
    capture_performance: false,
    rageclick: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_conversations: true,
    disable_web_experiments: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    save_referrer: false,
    person_profiles: 'identified_only',
    persistence: 'localStorage',
    before_send: (event) => scrubPosthogEvent(event)
  });
  posthog.register({ app: 'sonata', app_env: APP_ENV, release: RELEASE ?? 'dev' });
  client = posthog as unknown as PostHogLike;
  for (const [name, props] of queue.splice(0)) client.capture(name, props);
}

export function track<N extends EventName>(name: N, props: EventProps[N]): void {
  send(name, props as Record<string, unknown>);
}

/** `$pageview` with the screen path only. */
export function trackScreen(pathOrRoute: string): void {
  const path = normalizePath(pathOrRoute);
  send('$pageview', { $current_url: path, $pathname: path });
}

function send(name: string, props: Record<string, unknown>): void {
  if (!POSTHOG_KEY) return;
  if (client) client.capture(name, props);
  else if (queue.length < 20) queue.push([name, props]);
}
