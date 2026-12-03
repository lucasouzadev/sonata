import { registerPlugin } from '@capacitor/core';

import type { SonataAudioPlugin } from './definitions';

const SonataAudio = registerPlugin<SonataAudioPlugin>('SonataAudio', {
  web: () => import('./web').then((m) => new m.SonataAudioWeb()),
});

export * from './definitions';
export { McLeodPitchDetector, noteFromHz, NOTE_NAMES } from './mpm';
export { SonataAudio };
