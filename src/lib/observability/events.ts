// The closed list of product events (docs/analytics.md). Properties are enums, numbers or booleans:
// never audio, a take or project name, a note or anything the person typed.

/** Where a project was started. Every Sonata project is built around a reference. */
export type ProjectSource = 'loose_recording' | 'reference_sheet' | 'record_now' | 'example';

export type ScreenName = 'library' | 'recorder' | 'recording' | 'project';

export interface EventProps {
  app_opened: { standalone: boolean; native: boolean };
  tuner_started: { target: 'quick' | 'take' | 'reference' };
  take_recorded: { seconds: number; role: 'loose' | 'take' | 'reference' };
  project_created: { source: ProjectSource };
  observability_test: Record<string, never>;
}

export type EventName = keyof EventProps;

/** Whole seconds, capped at one hour: enough for a histogram, useless for identifying a take. */
export function roundSeconds(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.min(3600, Math.round(ms / 1000));
}
