/**
 * Teclado do celular: no navegador ele cobre o rodapé da página sem encolhê-la, e as
 * folhas ficam presas lá embaixo. `--kb` é a altura coberta; o CSS sobe a folha por ela.
 * Onde o sistema já encolhe a janela, a conta dá zero.
 */
export function initKeyboard(): () => void {
  const vv = typeof window === 'undefined' ? null : window.visualViewport;
  if (!vv) return () => undefined;
  const update = () => {
    // Zoom com os dedos também encolhe a área visível: não é o teclado.
    const covered = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    document.documentElement.style.setProperty('--kb', `${covered}px`);
    const el = document.activeElement;
    if (covered && el instanceof HTMLInputElement && el.closest('dialog')) el.scrollIntoView({ block: 'nearest' });
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  return () => {
    vv.removeEventListener('resize', update);
    vv.removeEventListener('scroll', update);
  };
}
