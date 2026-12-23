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

  // Teclado abre e o conteúdo não cabe: a folha ficaria rolada até o fim, com o título
  // atrás do puxador. Volta ao começo e só então mostra o campo em foco.
  $effect(() => {
    const vv = window.visualViewport;
    if (!open || !vv) return;
    let later: ReturnType<typeof setTimeout>;
    const reveal = () => {
      clearTimeout(later);
      later = setTimeout(() => {
        const field = document.activeElement;
        const host = dlg.querySelector('bottom-sheet');
        const body = dlg.querySelector('.sheet-body');
        if (!(field instanceof HTMLInputElement) || !host || !body || !dlg.contains(field)) return;
        const hidden = host.getBoundingClientRect().top + HANDLE - body.getBoundingClientRect().top;
        if (hidden > 0) host.scrollTop -= hidden;
        field.scrollIntoView({ block: 'nearest' });
      }, 150);
    };
    vv.addEventListener('resize', reveal);
    return () => {
      clearTimeout(later);
      vv.removeEventListener('resize', reveal);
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
