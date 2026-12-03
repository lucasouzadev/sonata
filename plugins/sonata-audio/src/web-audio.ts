/**
 * Um único AudioContext para a versão web, criado dentro do toque do usuário.
 * O Safari do iPhone só deixa o contexto tocar se ele nascer (ou for retomado)
 * no mesmo toque; depois de qualquer `await` o toque já não vale.
 */
let shared: AudioContext | null = null;

export function primeWebAudio(): AudioContext | null {
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
  if (!shared || shared.state === 'closed') shared = new AudioContext({ latencyHint: 'interactive' });
  if (shared.state !== 'running') shared.resume().catch(() => undefined);
  return shared;
}
