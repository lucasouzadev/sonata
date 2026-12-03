import { Capacitor, registerPlugin } from '@capacitor/core';

import type { SonataAudioPlugin } from './definitions';
import { primeWebAudio } from './web-audio';

// Uma instância só. O Capacitor chama esta função de novo a cada chamada feita antes da
// primeira terminar; sem o cache, cada addListener ganhava uma instância própria e os
// eventos de nota iam para uma instância que ninguém escutava.
let webImpl: Promise<SonataAudioPlugin> | undefined;
const SonataAudio = registerPlugin<SonataAudioPlugin>('SonataAudio', {
  web: () => (webImpl ??= import('./web').then((m) => new m.SonataAudioWeb())),
});

export * from './definitions';
export { McLeodPitchDetector, noteFromHz, NOTE_NAMES } from './mpm';
export { SonataAudio };

/**
 * Na web, chame isto direto no toque (antes de qualquer await) para destravar o áudio
 * no Safari do iPhone. Em iOS e Android nativos não faz nada.
 */
export function unlockWebAudio(): void {
  if (Capacitor.getPlatform() === 'web') primeWebAudio();
}
