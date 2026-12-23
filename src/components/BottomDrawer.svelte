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
    if (open && filled && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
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
      {#if filled}
        <div class="sheet-body">
          {@render children()}
        </div>
      {/if}
    </bottom-sheet>
  </dialog>
</bottom-sheet-dialog-manager>
