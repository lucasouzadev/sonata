<script lang="ts" module>
  import { registerSheetElements } from 'pure-web-bottom-sheet';

  if (typeof customElements !== 'undefined' && !customElements.get('bottom-sheet')) registerSheetElements();
</script>

<script lang="ts">
  /**
   * Folha do celular. O arrasto e o encaixe são a rolagem do próprio navegador
   * (pure-web-bottom-sheet): a folha acompanha o dedo, com a inércia do aparelho.
   * Fecha arrastando até embaixo, tocando fora, com Esc ou com o voltar.
   */
  import type { Snippet } from 'svelte';

  let {
    open,
    onclose,
    label,
    id,
    onkeydown,
    children,
  }: {
    open: boolean;
    onclose: () => void;
    label: string;
    id?: string;
    onkeydown?: (e: KeyboardEvent) => void;
    children: Snippet;
  } = $props();

  /** Altura do puxador da biblioteca (margem + barra, ver style.css). */
  const HANDLE = 16;

  let dlg: HTMLDialogElement;
  // O conteúdo fica até a folha terminar de descer.
  let filled = $state(false);

  $effect(() => {
    if (open) {
      filled = true;
      return;
    }
    const later = setTimeout(() => (filled = false), 500);
    return () => clearTimeout(later);
  });

  $effect(() => {
    if (open && !dlg.open) {
      dlg.showModal();
      // O showModal dá o foco à folha; o campo marcado precisa dele para o teclado abrir.
      dlg.querySelector<HTMLElement>('[autofocus]')?.focus({ preventScroll: true });
    } else if (!open && dlg.open) dlg.close();
  });

  // Teclado aberto: a folha continua presa ao rodapé e o teclado passa por cima. Ela só
  // cresce o bastante para o campo em foco aparecer; o que vem abaixo pode ficar coberto.
  $effect(() => {
    const vv = window.visualViewport;
    if (!open || !vv) return;
    let later: ReturnType<typeof setTimeout>;
    const reveal = () => {
      clearTimeout(later);
      later = setTimeout(() => {
        const field = document.activeElement;
        const host = dlg.querySelector('bottom-sheet');
        const body = dlg.querySelector<HTMLElement>('.sheet-body');
        if (!host || !body) return;
        if (!(field instanceof HTMLInputElement) || !dlg.contains(field)) return;
        const kb = parseFloat(document.documentElement.style.getPropertyValue('--kb')) || 0;
        const lift = parseFloat(body.style.getPropertyValue('--lift')) || 0;
        const below = body.getBoundingClientRect().bottom - field.getBoundingClientRect().bottom - lift;
        body.style.setProperty('--lift', `${kb ? Math.max(0, Math.ceil(kb + 12 - below)) : 0}px`);
        // Se o conteúdo não cabe, a folha rola: o título não pode ficar atrás do puxador.
        const hidden = host.getBoundingClientRect().top + HANDLE - body.getBoundingClientRect().top;
        if (hidden > 0) host.scrollTop -= hidden;
        field.scrollIntoView({ block: 'nearest' });
        // A folha já na altura máxima rola o resto: o fim visível é o topo do teclado.
        const over = field.getBoundingClientRect().bottom - (window.innerHeight - kb - 12);
        if (kb && over > 0) host.scrollTop += over;
      }, 150);
    };
    vv.addEventListener('resize', reveal);
    dlg.addEventListener('focusin', reveal);
    return () => {
      clearTimeout(later);
      vv.removeEventListener('resize', reveal);
      dlg.removeEventListener('focusin', reveal);
    };
  });
</script>

<bottom-sheet-dialog-manager>
  <dialog
    bind:this={dlg}
    {id}
    class="sheet drawer"
    aria-label={label}
    {onkeydown}
    oncancel={(e) => {
      e.preventDefault();
      onclose();
    }}
    onclose={() => {
      // Arrasto até embaixo e toque fora fecham o <dialog> sozinhos: avisa quem abriu.
      if (open) onclose();
    }}
  >
    <bottom-sheet swipe-to-dismiss content-height>
      {#if open || filled}
        <div class="sheet-body">
          {@render children()}
        </div>
      {/if}
    </bottom-sheet>
  </dialog>
</bottom-sheet-dialog-manager>
